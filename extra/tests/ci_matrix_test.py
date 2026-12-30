"""Exercise both CLI formats, release layouts, aliases and workflow wiring offline."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'extra'))
import ci_matrix as ci


class Matrix(unittest.TestCase):
    def test_profiles(self):
        result = ci.matrices()
        self.assertEqual(set(result['compatibility']['env']), {'esp32S3', 'huidu_hdwf2', 'esp32_lite'})
        rows = result['build']['include']
        self.assertEqual(len(rows), 2)
        self.assertEqual({r['env'] for r in rows}, {ci.PRO, 'esp32'})
        for row in rows:
            chip, mb, offset, layout = ci.TARGETS[row['env']]
            self.assertEqual(row['chip'], {0: 'esp32', 9: 'esp32s3'}[chip])
            self.assertEqual(row['flash'], mb)
            self.assertEqual(row['boot_offset'], hex(offset))
            self.assertEqual(row['partitions'], f'extra/{layout}.csv')
            baseline = ROOT/'profiles'/'baseline'/(row['env']+'.json')
            self.assertEqual(json.loads(baseline.read_text())['env'], row['env'])

    def test_all_profiles(self):
        result = ci.matrices(all_profiles=True)
        self.assertEqual(result['build'], ci.matrices()['build'])
        self.assertEqual(set(result['compatibility']['env']), {
            'esp32debug', 'esp32S3', 'huidu_hdwf2', 'esp32_lite',
            'esp32_4M', 'esp32_16M', 'esp32S3_4M', 'esp32S3_16M', 'hdwf2',
        })

    def test_invalid_layout(self):
        for params in [(9, 16, 0, 'esp32_4MiB'), (9, 16, 0x9000, 'default_16MB'),
                       (0, 16, 0, 'default_16MB'), (9, 16, 0, '../unsafe')]:
            with self.subTest(params=params), self.assertRaises(ValueError):
                ci.matrices(targets={**ci.TARGETS, ci.PRO: params})
        with self.assertRaises(ValueError):
            ci.matrices(targets={**ci.TARGETS, 'legacy; exit': ci.TARGETS[ci.PRO]})

    def test_workflow(self):
        cmd = [sys.executable, '-B', str(ROOT/'extra'/'ci_matrix.py')]
        expected = json.loads(subprocess.check_output(cmd))
        lines = subprocess.check_output(cmd + ['--github-output'], text=True).splitlines()
        values = dict(line.split('=', 1) for line in lines)
        self.assertEqual(values.pop('pro'), ci.PRO)
        self.assertEqual(expected, {k: json.loads(v) for k, v in values.items()})
        jobs = yaml.safe_load((ROOT/'.github'/'workflows'/'build.yml').read_text())['jobs']
        for key in values:
            self.assertEqual(jobs['host']['outputs'][key], '${{ steps.profiles.outputs.' + key + ' }}')
            self.assertEqual(jobs[key]['strategy']['matrix'], '${{ fromJSON(needs.host.outputs.' + key + ') }}')
        step, = [s for s in jobs['build']['steps'] if 'compare_builds.py' in s.get('run','')]
        self.assertEqual(step['if'], "github.event_name == 'pull_request'")
        self.assertIn('GITHUB_STEP_SUMMARY', step['run'])


if __name__ == '__main__':
    unittest.main()
