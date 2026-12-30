from pathlib import Path
import unittest
from unittest.mock import patch
import yaml
from verified_kits import validate
from optional_report import report
from remote_upgrade import REVISIONS, instrument

class Verification(unittest.TestCase):
    def test_workflow(self):
        root=Path(__file__).resolve().parents[2]
        jobs=yaml.safe_load((root/'.github/workflows/build.yml').read_text())['jobs']
        self.assertIn('remote_upgrade',jobs['summary']['needs'])
        self.assertIn('workflow_dispatch',jobs['remote_upgrade']['if'])
        self.assertEqual(jobs['remote_upgrade']['permissions'],{'contents':'read'})
        self.assertIn('[test-remote-upgrade]',jobs['remote_upgrade']['if'])
        self.assertEqual(REVISIONS[-1],'HEAD')
        self.assertEqual(len(REVISIONS),5)
        self.assertEqual(len(set(REVISIONS)),len(REVISIONS))
        for rev in REVISIONS[:-1]:
            self.assertRegex(rev,'^[a-f0-9]{40}$')

    @patch.dict('os.environ',{'GITHUB_ACTIONS':'false'})
    @patch('remote_upgrade.adb')
    def test_instrumentation_verdict(self,adb):
        passed='INSTRUMENTATION_RESULT: firelamp=passed'
        for reply in ('', 'INSTRUMENTATION_CODE: -1',passed+'\nINSTRUMENTATION_CODE: 0',
                      'INSTRUMENTATION_RESULT: firelamp=failed at settings\nINSTRUMENTATION_CODE: -1'):
            adb.return_value=reply
            with self.assertRaises(RuntimeError):
                instrument('check')
        adb.return_value=passed+'\nINSTRUMENTATION_CODE: -1'
        with patch('builtins.print'):
            instrument('check')

    def test_omissions(self):
        results={name:{'result':'skipped'} for name in ['release','build','remote_upgrade','compatibility']}
        report1='\n'.join(report(results,'push','refs/heads/main',False))
        report2='\n'.join(report(results,'push','refs/tags/v1',True))
        self.assertIn('Нет тега',report1)
        self.assertNotIn('Нет тега',report2)
        self.assertIn('зависимости',report2)
        self.assertIn('Не выбрано',report1)
        self.assertNotIn('Не выбрано',report2)

    def test_physical_data(self):
        row='2025-01-01,SIM,S3,WS2812B,HX1838,1.0,8,5,0.5,8,10'.split(',')
        self.assertIn('SIM',next(validate([row])))
        for bad in [[row,row],[row[:-1]], [row[:-1]+['2']], [row[:8]+['NaN']+row[9:]]]:
            with self.assertRaises(ValueError):
                list(validate(bad))

if __name__=='__main__':
    unittest.main()
