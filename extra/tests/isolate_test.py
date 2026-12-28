"""Exercise local data only. Never talks to a lamp or external service."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
from datetime import datetime, timezone

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import isolate as iso
import update


class Isolate(unittest.TestCase):
    def setUp(self):
        self.sensitive='not_for_a_report'
        files={
            '/config.json':json.dumps({'mqtt_ena':True,'mqtt_pass':self.sensitive}),
            '/telegram.json':json.dumps({'token':self.sensitive}),
            '/eff/../private.json':self.sensitive,
            '/eff/controls.json':self.sensitive,
            '/eff/'+self.sensitive+'.json':'{}',
            '/eff/fireveil.json':json.dumps({
                'last_profile':5, 'profiles':[{'label':self.sensitive,
                    'ctrls':{'speed':3,'color':2147483647,'shift':-8,'amp':self.sensitive,
                             self.sensitive:5,'effect':True} } ]})
        }
        self.doc=dict(format=2,scope='full',host=self.sensitive,nvs={'module':{
            'weather':{'t':4,'v':1},'telegram':{'t':4,'v':0}}},
            files=files,skipped=[self.sensitive])

    def test_handoff(self):
        clean=iso.handoff(self.doc)
        self.assertEqual(set(clean),{'scope','format','files'})
        self.assertEqual(clean['scope'],'presets')
        self.assertEqual(set(clean['files']),{'/eff/fireveil.json'})
        row=iso.parse(clean['files']['/eff/fireveil.json'])
        self.assertEqual(row['profiles'],[{'ctrls':{'speed':3,'shift':-8},'label':'Preset 1'}])
        self.assertNotIn(self.sensitive,iso.encode(clean).decode())
        self.assertIn(self.sensitive,iso.encode(self.doc).decode())

    def test_report_and_modules(self):
        audit=iso.report(self.doc)
        self.assertNotIn(self.sensitive,iso.encode(audit).decode())
        states={s['service']:s['state'] for s in audit['services']}
        self.assertEqual(states['weather'],'включён')
        self.assertEqual(states['telegram'],'выключен')
        self.assertEqual(states['ghupdate'],'нет данных')
        self.assertEqual(states['MQTT'],'включён')
        for strict in [False,True]:
            doc=iso.profile(strict)
            self.assertFalse(doc['files'])
            self.assertEqual(set(doc['nvs']),{'module'})
            mods=doc['nvs']['module']
            self.assertEqual('realtime' in mods,strict)
            for key in iso.WAN:
                self.assertEqual(mods[key],{'t':4,'v':0})

    def test_history(self):
        events=[['2026-01-19T13:00:00+00:00',self.sensitive,'4.3.0','check'],
                ['2026-01-11T12:50:00+00:00',self.sensitive,'4.3.0','failed'],
                ['2026-01-18T12:50:00+00:00',self.sensitive,'4.3.0',self.sensitive]]
        log=dict(format='firelamp-review-1',history=events)
        now=datetime(2026,1,20,tzinfo=timezone.utc)
        filtered=iso.safehistory(log,3,now)
        self.assertEqual(len(filtered['events']),1)
        self.assertNotIn(self.sensitive,iso.encode(filtered).decode())
        self.assertEqual(iso.safehistory(log,0,now)['events'],[])

    def test_mdns(self):
        for host in ['Lamp.local.','lamp','123.local','a.abc','x y','.local','-x','x-','z'*64]:
            with self.subTest(host=host),self.assertRaises(iso.Unsafe):
                iso.name_available(host,['LAMP','123.local'])
        self.assertTrue(iso.name_available('kitchen-2.local',['Lamp']))

    def test_mdns_live_mode_with_resolver_double(self):
        timeout=subprocess.CompletedProcess([],1,'','Failed to resolve host name: Timeout reached')
        resolve=Mock(return_value=timeout)
        self.assertEqual(iso.mdns_lookup('Kitchen-2.local.',resolve),'kitchen-2.local')
        self.assertEqual([call.args[0] for call in resolve.call_args_list],[
            ['avahi-resolve-host-name','-4','kitchen-2.local'],
            ['avahi-resolve-host-name','-6','kitchen-2.local']])
        for reason in (OSError(),subprocess.TimeoutExpired([],8),subprocess.CompletedProcess([],1,'','No daemon'),
                       subprocess.CompletedProcess([],0,'lamp.local 192.168.0.1','')):
            with self.subTest(reason=reason),self.assertRaises(iso.Unsafe):
                iso.mdns_lookup('lamp',Mock(side_effect=[timeout,reason]))
        with self.assertRaises(iso.Unsafe):
            iso.mdns_lookup('foo.local;echo',Mock(side_effect=AssertionError('unexpected lookup')))

    def test_retention(self):
        now=datetime(2026,1,20,tzinfo=timezone.utc)
        oldest=['2026-01-17T00:00:00+00:00',self.sensitive,'4.3.0','check']
        recent=['2026-01-18T10:50:00+03:00',self.sensitive,'4.3.0','failed']
        log={'format':'firelamp-review-1','history':[oldest,recent],'failures':{'device':{'attempts':2}}}
        clean=iso.retention(log,3,now)
        self.assertEqual(clean['history'],[recent])
        self.assertEqual(len(log['history']),2)
        self.assertEqual(clean['failures'],log['failures'])
        self.assertEqual(iso.retention(log,0,now)['history'],[])
        for days in (-1,366,True,'1'):
            with self.assertRaises(iso.Unsafe):
                iso.retention(log,days,now)
        for value in ('not-a-time','2026-01-19T14:00:00','2027-01-19T14:00:00+00:00'):
            with self.assertRaises(iso.Unsafe):
                iso.retention({**log,'history':[[value,'x','4.3.0','failed']]},3,now)
        with tempfile.TemporaryDirectory() as tmp:
            source=Path(tmp)/'input.json'
            target=Path(tmp)/'managed.json'
            log['history']=[[datetime.now(timezone.utc).isoformat(),'fixture','4.3.0','check']]
            raw=iso.encode(log)
            source.write_bytes(raw)
            subprocess.run([sys.executable,'-B',iso.__file__,'retention',source,target,'--days','0'],
                           capture_output=True,check=True)
            self.assertEqual(source.read_bytes(),raw)
            managed=iso.parse(target.read_bytes())
            self.assertEqual(managed['history'],[])
            managed['history']=log['history']
            update.save(target,managed)
            saved=iso.parse(target.read_bytes())
            self.assertEqual(saved['history'],[])
            self.assertEqual(saved['failures'],log['failures'])
            self.assertEqual(saved['retention_days'],0)

    def test_handoff_wizard(self):
        replies=Mock(return_value='да')
        messages=[]
        clean=iso.handoff_wizard(self.doc,replies,messages.append)
        self.assertEqual(replies.call_count,6)
        self.assertEqual(clean,iso.handoff(self.doc))
        self.assertNotIn(self.sensitive,str(messages)+str(replies.call_args_list)+str(clean))
        with self.assertRaises(iso.Unsafe):
            iso.handoff_wizard(self.doc,Mock(side_effect=['да','нет']),messages.append)

    def test_network_profile(self):
        doc={**self.doc,'skipped':[]}
        deny=Mock(side_effect=AssertionError('Unexpected lookup or password prompt'))
        with self.assertRaises(iso.Unsafe):
            iso.network_profile(doc,lookup=deny,ask=deny)
        with self.assertRaises(iso.Unsafe):
            iso.network_profile(doc,hostname='lamp',inventory=['lamp.local'],lookup=deny,ask=deny)
        strict=iso.network_profile(doc,strict=True,lookup=deny,ask=deny)
        self.assertEqual(set(strict['files']),{'/config.json'})
        self.assertEqual(strict['nvs'],iso.profile(True)['nvs'])
        cfg=iso.parse(strict['files']['/config.json'])
        self.assertNotIn('mqtt_ena',cfg)
        self.assertEqual(cfg['mqtt_pass'],self.sensitive)
        resolver=Mock()
        renamed=iso.network_profile(doc,hostname='Desk.local',inventory=[],lookup=resolver,ask=deny)
        resolver.assert_called_once_with('desk')
        cfg=iso.parse(renamed['files']['/config.json'])
        self.assertEqual(cfg['hostname'],'desk')
        self.assertTrue(cfg['mqtt_ena'])
        self.assertNotIn('APpwd',cfg)
        with patch.object(sys.stdin,'isatty',return_value=True):
            ask=Mock(side_effect=['local test phrase','local test phrase'])
            changed=iso.network_profile(doc,replace_ap=True,lookup=deny,ask=ask)
            self.assertEqual(iso.parse(changed['files']['/config.json'])['APpwd'],'local test phrase')
            with self.assertRaises(iso.Unsafe):
                iso.network_profile(doc,replace_ap=True,lookup=deny,ask=Mock(return_value='short'))
        self.assertNotIn('APpwd',iso.parse(doc['files']['/config.json']))

    def test_embedded_certificates(self):
        data=iso.read(iso.ROOT/'src/https_client.cpp')
        for year,expected in [(1970,'clock_invalid'),(2026,'ok'),(2040,'expired')]:
            result=iso.certs(data,datetime(year,1,1,tzinfo=timezone.utc),90)
            self.assertGreaterEqual(len(result),3)
            self.assertTrue(all(entry['status']==expected for entry in result))
        with self.assertRaises(iso.Unsafe):
            iso.certs(b'missing PEM',datetime.now(timezone.utc),10)

    def test_archive(self):
        data=iso.encode(self.doc)
        secret=os.urandom(20)
        encrypted=iso.seal(data,secret)
        self.assertNotIn(self.sensitive.encode(),encrypted)
        self.assertEqual(iso.unseal(encrypted,secret),data)
        with self.assertRaises(iso.Unsafe):
            iso.unseal(encrypted,os.urandom(20))
        with self.assertRaises(iso.Unsafe):
            iso.unseal(encrypted+b'0',secret)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            src=Path(tmp)/'input.json'
            src.write_bytes(iso.encode(self.doc))
            dst=Path(tmp)/'safe.json'
            cmd=[sys.executable,'-B',iso.__file__]
            audit=subprocess.run(cmd+['audit',src],capture_output=True,check=True)
            self.assertNotIn(self.sensitive.encode(),audit.stdout+audit.stderr)
            subprocess.run(cmd+['handoff',src,dst],capture_output=True,check=True)
            self.assertEqual(dst.stat().st_mode&0o777,0o600)
            before=dst.read_bytes()
            error=subprocess.run(cmd+['handoff',src,dst],capture_output=True)
            self.assertNotEqual(error.returncode,0)
            self.assertEqual(before,dst.read_bytes())
            src.write_bytes(b'{"files":1,"files":2}')
            error=subprocess.run(cmd+['audit',src],capture_output=True)
            self.assertNotEqual(error.returncode,0)


if __name__=='__main__':
    unittest.main()
