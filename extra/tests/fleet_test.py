"""Check ordering, interruption, and preflight without opening sockets."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, call
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fleet
from release_check import verify_revisions

class Fleet(unittest.TestCase):
    def test_revisions(self):
        for git, lib in [('TM1637','TM1637 Driver'), ('LedFB','LedFB'), ('ArduinoStreamUtils','StreamUtils')]:
            lock={'https://github.com/team/'+git: '3'*40}
            verify_revisions({lib:'3'*40},lock)
            for deps in ({},{lib:'4'*40}):
                with self.assertRaises(ValueError):
                    verify_revisions(deps,lock)

    def test_checkpoint(self):
        import tempfile, isolate
        raw=b'{"format":2,"scope":"full","files":{},"nvs":{"private":"fixture"}}'
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)
            with patch.object(fleet,'request',return_value=raw):
                saved=fleet.save_backup('192.168.1.12',path,b'test checkpoint')
                self.assertEqual(saved.stat().st_mode & 0o077,0)
                self.assertNotIn(b'private',saved.read_bytes())
                self.assertEqual(isolate.unseal(saved.read_bytes(),b'test checkpoint'),raw)
            with patch.object(fleet,'request',return_value=raw.replace(b'"full"',b'"presets"')):
                with self.assertRaises(ValueError):fleet.save_backup('192.168.1.12',path,b'x')

    def test_order(self):
        old={'elf':'old'}
        new={'elf':'new','uptime_s':65}
        hosts=['a','b','a','c']
        with patch.object(fleet,'state',side_effect=[old,old,new,old,old,new,old,new]) as state, \
             patch.object(fleet,'upload') as send,patch.object(fleet.time,'sleep'):
            fleet.deploy(hosts,b'img','new',True)
            self.assertEqual(send.call_args_list,[call('a',b'img'),call('b',b'img')])
            self.assertEqual(state.call_args_list,[call(x) for x in 'abcaaabb'])

    def test_stop(self):
        old={'elf':'old'}
        for issue in [{'uiMatch':False},{'recovering':True},{'updatePowerOK':False}]:
            with patch.object(fleet,'state',side_effect=[old,old,old,dict(elf='new',uptime_s=65,**issue)]), \
                 patch.object(fleet,'upload') as send,patch.object(fleet.time,'sleep'):
                with self.assertRaises(RuntimeError):fleet.deploy(['a','b'],b'img','new',True)
                send.assert_called_once_with('a',b'img')
        for issue in [{'stream':True},{'demo':True},{'updatePowerOK':False}]:
            with patch.object(fleet,'state',side_effect=[old,dict(elf='old',**issue)]),patch.object(fleet,'upload') as send:
                with self.assertRaises(RuntimeError):fleet.deploy(['a','b'],b'img','new',True)
                send.assert_not_called()

if __name__=='__main__':
    unittest.main()
