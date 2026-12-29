"""Reject stale diagrams and exercise reserved pins and signal conflicts."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'extra'))
from wiring_pins import validate


class Wiring(unittest.TestCase):
    def test_generator(self):
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run([sys.executable,root/'extra/wiring.py','--output',tmp],check=True)
            published=root/'doc/wiring'
            expected={f.name for f in Path(tmp).glob('*.svg')}
            self.assertEqual(len(expected),46)
            self.assertEqual(expected,{f.name for f in published.glob('*.svg')})
            for name in expected|{'README.md','atlas.html'}:
                self.assertEqual((Path(tmp)/name).read_bytes(),(published/name).read_bytes(),name)

    def test_bad_assignments(self):
        for board,nums in [('s3',[19,20,22,26,35,36,37,38,46]),('classic',[6,11,20,28,34,35,37,39])]:
            for n in nums:
                with self.subTest(board=board,pin=n), self.assertRaisesRegex(ValueError,'GPIO'):
                    validate(board,'bad',[('GPIO '+str(n),'CLK')])
            with self.assertRaisesRegex(ValueError,'дважды'):
                validate(board,'mixed',[('GPIO 18','DIN'),('GPIO 18','S / OUT')])
        validate('classic','mic',[('GPIO 34','SD / DOUT')])


if __name__=='__main__':
    unittest.main()
