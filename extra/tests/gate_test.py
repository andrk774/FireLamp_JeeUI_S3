"""Local role and consent checks. Neither HTTP connections nor USB actions."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import gate


class Clock:
    def __init__(self):
        self.now=0.
    def monotonic(self):
        return self.now
    def sleep(self,delay):
        self.now+=delay


@unittest.skipUnless(os.name=='posix','POSIX profile permissions')
class Gate(unittest.TestCase):
    host='192.168.4.1'
    first='preflight alpha example'
    next='different profile example'

    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base=Path(folder.name)
        self.profile=self.base/'profile.json'
        self.clock=Clock()
        self.password=Mock(return_value=self.first)
        self.state=Mock(return_value={'profile':'FireLamp Pro','chip':'ESP32-S3','flash_bytes':16*1024*1024,
                                      'pwr':True,'width':16,'height':32,'ssid':'secret','key':'private'})
        self.request=Mock()
        for key,replacement in [('state',self.state),('request',self.request)]:
            m=patch.object(gate.fleet,key,replacement)
            m.start()
            self.addCleanup(m.stop)
        m=patch.object(gate.http.client,'HTTPConnection',side_effect=AssertionError('unexpected HTTP'))
        m.start()
        self.addCleanup(m.stop)
        self.ui=gate.Console(self.host,self.profile,self.clock,self.password,lambda *_:None)

    def consent(self):
        self.request.side_effect=[b'{"uptime":10000,"clickMs":100}',b'{"uptime":10450,"clickMs":10230}']

    def claim(self):
        self.consent()
        self.ui.execute('claim Alex')
        self.assertFalse(self.ui.active())
        self.assertEqual(self.profile.stat().st_mode&0o777,0o600)
        self.assertNotIn(self.first,self.profile.read_text())
        self.ui.execute('login')

    def test_guest(self):
        for key in gate.OWNER:
            with self.assertRaises(gate.Denied):
                self.ui.execute(key)
        self.assertFalse(self.request.called or self.state.called)
        self.assertEqual(json.loads(self.ui.execute('status')),{'width':16,'height':32,'pwr':True})
        self.assertNotIn('secret',self.ui.execute('status'))

    def test_access(self):
        self.claim()
        with self.assertRaises(gate.Denied):
            self.ui.execute('claim someone')
        self.request.side_effect=None
        self.request.return_value=b'{"night":20,"owner":"hidden"}'
        self.assertEqual(json.loads(self.ui.execute('settings')),{'night':20})
        self.ui.execute('level 10')
        self.request.assert_called_with(self.host,'/cmd?brtpct=10')
        for arg in ('0','200','1&on','10&effect=7'):
            with self.assertRaises(gate.Denied):
                self.ui.execute('level '+arg)
        self.clock.sleep(119)
        self.ui.execute('status')
        self.clock.sleep(1)
        self.assertFalse(self.ui.active())
        with self.assertRaises(gate.Denied):
            self.ui.execute('settings')

    def test_transfer(self):
        self.claim()
        before=self.profile.read_bytes()
        self.request.side_effect=None
        self.request.return_value=b'{"uptime":16000,"clickMs":15999}'
        self.password.side_effect=[self.first,self.next,self.next]
        with self.assertRaises(gate.Denied):
            self.ui.execute('transfer Boris')
        self.assertEqual(self.profile.read_bytes(),before)
        self.consent()
        self.password.side_effect=[self.first,self.next,self.next]
        self.ui.execute('transfer Boris')
        self.assertFalse(self.ui.active())
        self.password.side_effect=None
        with self.assertRaises(gate.Denied):
            self.ui.execute('login')
        self.password.return_value=self.next
        self.ui.execute('login')
        self.assertTrue(self.ui.active())
        self.ui.execute('logout')
        self.assertFalse(self.ui.active())

    def test_password_policy(self):
        self.claim()
        self.request.reset_mock()
        with self.assertRaises(gate.Denied):
            self.ui.execute('transfer Boris')
        self.request.assert_not_called()
        self.password.return_value=self.next
        for _ in range(3):
            with self.assertRaises(gate.Denied):
                self.ui.execute('login')
        self.password.return_value=self.first
        with self.assertRaises(gate.Denied):
            self.ui.execute('login')
        self.clock.sleep(30)
        self.ui.execute('login')
        self.assertTrue(self.ui.active())

    def test_clock_reset(self):
        self.request.side_effect=[b'{"uptime":10000,"clickMs":50}',b'{"uptime":700,"clickMs":600}']
        with self.assertRaises(gate.Denied):
            self.ui.execute('claim developer')
        self.assertFalse(self.profile.exists())

    def test_archive(self):
        self.claim()
        path=self.base/'archive.json'
        cmd='backup '+str(path)
        pack={'scope':'presets','files':{'/eff/magma.json':'{"profiles":[]}'},'format':2}
        with patch.object(gate,'presets',return_value=json.dumps(pack).encode()):
            self.ui.execute(cmd)
            self.assertEqual(json.loads(path.read_text()),pack)
            self.assertEqual(path.stat().st_mode&0o777,0o600)
            with self.assertRaises(FileExistsError):
                self.ui.execute(cmd)
        for p in [pack|{'scope':'full'},pack|{'nvs':{}},pack|{'files':{'/config.json':'{}'}}]:
            with patch.object(gate,'presets',return_value=json.dumps(p).encode()):
                with self.assertRaises(gate.Denied):
                    self.ui.execute(cmd+'2')
        self.assertFalse((self.base/'archive.json2').exists())

    def test_update_policy(self):
        self.claim()
        image=self.base/'firmware.bin'
        signature=self.base/'image.sig'
        image.write_bytes(b'mock')
        signature.write_bytes(bytes(64))
        cmd=f'ota {image} {signature}'
        with patch.object(gate.fleet,'verify',return_value='abc') as verify,patch.object(gate.fleet,'deploy') as deploy:
            with self.assertRaises(gate.Denied):
                self.ui.execute(cmd)
            verify.assert_not_called()
            self.ui.record['public_key']='fixture'
            self.consent()
            with self.assertRaises(gate.Denied):
                self.ui.execute(cmd)
            deploy.assert_not_called()
            self.state.return_value['pwr']=False
            self.consent()
            self.ui.execute(cmd)
            deploy.assert_called_once_with([self.host],b'mock','abc',apply=True)
            self.assertFalse(self.ui.active())

    def test_private(self):
        with gate.exclusive(self.base/'profiles',self.host) as path:
            self.assertEqual(path.name,self.host+'.json')
            with self.assertRaises(BlockingIOError):
                with gate.exclusive(self.base/'profiles',self.host):
                    self.fail('Duplicate administrator console')
        self.profile.symlink_to(self.base/'unknown')
        with self.assertRaises(gate.Denied):
            gate.Console(self.host,self.profile)


if __name__=='__main__':
    unittest.main()
