"""Run IrBench synthetic signal, serial protocol and malformed-report tests offline."""
from copy import deepcopy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

root = Path(__file__).resolve().parents[1]/'IrBench'
sys.path.insert(0,str(root))
import compare


class SerialFixture:
    def __init__(self, data, valid=True):
        self.writes = []
        identity = b'{"irBench":1,"ready":true,"psramBytes":8388608}\n' if valid else b'{"ready":true}\n'
        self.reads = [identity, data[:123], data[123:]]

    def write(self, payload):
        self.writes.append(payload)

    def read_until(self, end, size):
        assert end == b'\n'
        data = self.reads.pop(0)
        assert len(data) <= size
        return data


class IrTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as tmp:
            exe = str(Path(tmp)/'irtest')
            subprocess.run(['g++','-std=c++17','-O1','-Wall','-Wextra','-Werror',
                            '-fsanitize=address,undefined','-fno-sanitize-recover=all',
                            '-fno-omit-frame-pointer','-no-pie','simulate.cpp','-o',exe],
                           check=True,cwd=root)
            cls.data = subprocess.check_output([exe],cwd=root,timeout=25)
            cls.report = compare.parse(cls.data)

    def test_output(self):
        report = compare.summarize(self.report)
        self.assertEqual(report['gpio']['lost'], 6)
        self.assertEqual(report['rmt']['lost'], 4)
        self.assertEqual(report['gpio']['sent'], 200)
        self.assertEqual(report['gpio']['overflow'], 2)
        self.assertEqual(report['gpio']['malformed'], 2)
        self.assertEqual(report['rmt']['wrongCommand'], 2)
        self.assertEqual(report['rmtMinusGpioPoints'], -1)
        self.assertEqual(report['radioOnlyPct'], 10)
        self.assertEqual(report['gpio']['overRadioPoints'], 2)
        self.assertEqual(report['pairs'][0]['bothLost'], [1])
        self.assertEqual(report['pairs'][1]['onlyRmtLost'], [4])
        self.assertEqual(report['pairs'][0]['onlyGpioLost'], [2,3])
        self.assertFalse(report['warnings'])
        output = subprocess.check_output([sys.executable,'-B','compare.py','read','/dev/stdin'],
                                         input=self.data,cwd=root)
        self.assertEqual(json.loads(output),report)

    def test_group(self):
        other=deepcopy(self.report)
        other['runs'][2]['idle']=[9790000,4895000]
        other['runs'][2]['loadPct']=11
        summary=compare.group([self.report,other])
        self.assertEqual(summary['gpio']['sent'],400)
        self.assertEqual(summary['gpio']['lost'],12)
        self.assertEqual(summary['rmtMinusGpioPoints']['median'],-.75)
        self.assertTrue(summary['loadDirectionConsistent'])
        self.assertIn('2',summary['warningsByRun'])
        other['volume']=8
        with self.assertRaises(ValueError):
            compare.group([self.report,other])
        with self.assertRaises(ValueError):
            compare.group([self.report])

    def test_invalid(self):
        for index, key, value in ((0,'idle',[0,1]),(2,'trace','0'*100),(4,'sent',99),
                                  (4,'method','gpio'),(1,'fedBytes',0),(3,'ok',True),
                                  (3,'loadPct',float('nan')),(2,'loadPct',0.0),
                                  (4,'lost',200),(7,'elapsedUs',2000)):
            sample=deepcopy(self.report)
            sample['runs'][index][key]=value
            with self.assertRaises(ValueError):
                compare.summarize(sample)
        for data in (b'{"a":1,"a":2}', self.data[:300], b' '*8193):
            with self.assertRaises(ValueError):
                compare.parse(data)
        sample=deepcopy(self.report)
        sample['runs'][3]['fedBytes']=1
        self.assertTrue(compare.summarize(sample)['warnings'])

    def test_serial(self):
        device=SerialFixture(self.data)
        raw,result=compare.capture(device,100,False)
        self.assertEqual(raw,self.data)
        self.assertEqual(device.writes,[b'?\n', b'TEST 100\n'])
        self.assertEqual(result['volume'],0)
        wrong=SerialFixture(self.data,False)
        with self.assertRaises(ValueError):
            compare.capture(wrong,100,False)
        self.assertEqual(wrong.writes,[b'?\n'])
        mismatch=SerialFixture(self.data)
        with self.assertRaises(ValueError):
            compare.capture(mismatch,20,True)
        self.assertEqual(mismatch.writes,[b'?\n',b'PLAY 20\n',b'!\n'])

    @unittest.skipUnless(shutil.which('ffmpeg'),'FFmpeg optional')
    def test_mp3_loop(self):
        payload=(root/'tone.mp3').read_bytes()*3
        pcm=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-xerror','-f','mp3',
                                      '-i','pipe:0','-f','s16le','pipe:1'],input=payload,timeout=20)
        self.assertGreater(len(pcm), 1152*2*30)
        self.assertTrue(any(pcm))


if __name__=='__main__':
    unittest.main()
