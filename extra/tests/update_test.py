"""Offline fixtures with ephemeral signing keys. No network or hardware required."""
import json
import struct
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import update
import update_manifest


class Update(unittest.TestCase):
    def setUp(self):
        self.private=Ed25519PrivateKey.generate()
        self.public=self.private.public_key().public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo)
        self.ui=bytes(0xd0000)
        self.parts=b''.join(
            struct.pack('<HBBII16sI',0x50aa,kind,sub,at,n,label,0)
            for label,kind,sub,at,n in [
                (b'nvs',1,2,0x9000,0x5000),(b'otadata',1,0,0xe000,0x2000),
                (b'app0',0,16,0x10000,0x190000),(b'app1',0,17,0x1a0000,0x190000),
                (b'spiffs',1,130,0x330000,0xd0000)])
        data=bytearray(4096)
        data[:4]=bytes.fromhex('e9060220')
        data[32:36]=bytes.fromhex('3254cdab')
        data[176:208]=b'a'*32
        self.image=bytes(data)
        self.meta=dict(schema=1,env='esp32_lite',channel='stable',version='4.3.0',
                       ui_version='4.3.0',flash=4194304,application=len(data),
                       app_sha256=update.digest(self.image),ui_sha256=update.digest(self.ui),
                       layout_sha256=update.digest(self.parts),changes=['Demo'])
        self.now=datetime(2026,1,1,19,30,tzinfo=timezone.utc)
        self.device=dict(name='First',fw='4.2.9',profile='FireLamp Lite',chip='ESP32',flash_bytes=4194304,
                         layout_sha256=self.meta['layout_sha256'],active_slot='ota_0',ota_offset=0x1a0000,
                         ota_bytes=0x190000,backup_confirmed=True,stream=False,demo=False,drawing=False,
                         rising=False,playlist=0,volts=[5.0,5.01,5.0,5.02,5.0])
        self.policy=dict(timezone='Asia/Yekaterinburg',window=['23:30','02:00'])

    def package(self, **kwargs):
        raw=json.dumps(self.meta).encode()
        args=dict(manifest=raw, signature=self.private.sign(raw),key=self.public,
                  image=self.image,ui=self.ui,partitions=self.parts)
        args.update(kwargs)
        return update.package(**args)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            raw=json.dumps(self.meta).encode()
            files=[raw,self.private.sign(raw),self.public,self.image,self.ui,self.parts,
                   json.dumps(dict(policy=dict(self.policy,window=['00:00','23:59']),
                                   devices=[self.device])).encode()]
            paths=[root/f'{i}.dat' for i in range(len(files))]
            for name,value in zip(paths,files):
                name.write_bytes(value)
            # Deterministic policy even if the local clock is 23:59.
            local=datetime.now(timezone.utc)
            zone='UTC' if local.hour!=23 else 'Asia/Yekaterinburg'
            paths[-1].write_text(json.dumps(dict(
                policy=dict(self.policy,timezone=zone,window=['00:00','23:59']), devices=[self.device])))
            cmd=[sys.executable,'-B',update.__file__,*paths,'--journal',root/'journal.json']
            result=subprocess.run(cmd,check=True,capture_output=True)
            plan=json.loads(result.stdout)['plans'][0]
            self.assertEqual(plan['space_after'],0x190000-len(self.image))
            self.assertTrue(json.loads((root/'journal.json').read_text())['last_ok']['First'])
            paths[4].write_bytes(b'wrong')
            self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,2)

    def test_manifest_build(self):
        meta=update_manifest.build(self.meta,self.ui,self.image,self.parts,
                                   '4.3.0','4.3.0','stable',['Demo'],False)
        self.assertEqual(meta,dict(self.meta,secure_boot_v2=False))
        for key in ('app_sha256','layout_sha256','application'):
            with self.subTest(key=key), self.assertRaises(update.Refused):
                update_manifest.build(dict(self.meta,**{key:None}),self.ui,self.image,self.parts,
                                      '4.3.0','4.3.0','stable',['Demo'],False)

    def test_integrity(self):
        for changes in [dict(signature=bytes(64)),dict(image=b'wrong'),dict(ui=b'wrong'),
                        dict(partitions=b'wrong')]:
            with self.subTest(changes=list(changes)), self.assertRaises(update.Refused):
                self.package(**changes)
        self.meta['ui_version']='4.2.1'
        with self.assertRaises(update.Refused):
            self.package()

    def test_layout(self):
        self.parts=self.parts.replace(b'app1',b'app9')
        self.meta['layout_sha256']=update.digest(self.parts)
        with self.assertRaises(ValueError):
            self.package()

    def test_guards(self):
        rel=self.package()
        for change in [dict(chip='ESP32-S3'),dict(stream=True),dict(playlist=4),dict(backup_confirmed=False),
                       dict(ota_offset=1),dict(volts=[5,5,5,5,4.78]),dict(volts=None),dict(fw='4.3.0')]:
            with self.subTest(change=change),self.assertRaises(update.Refused):
                update.eligible(rel,dict(self.device,**change),self.policy,self.now)
        for change in [dict(skip=['v4.3.0']),dict(channel='test'),dict(window=['11:00','13:00'])]:
            with self.subTest(change=change),self.assertRaises(update.Refused):
                update.eligible(rel,self.device,dict(self.policy,**change),self.now)

    def test_rehearsal(self):
        rel=self.package()
        inventory=dict(devices=[self.device,dict(self.device,name='Second')],policy=self.policy)
        journal={}
        after=dict(elf=rel['elf'],fw=rel['version'],ui_version=rel['ui_version'],uptime_s=71,
                   selftest=True,active_slot='ota_1')
        with self.assertRaises(update.Refused):
            update.rehearsal(rel,inventory,self.now,journal,{})
        self.assertNotIn('Second',journal['last_ok'])
        with self.assertRaises(update.Refused):
            update.rehearsal(rel,inventory,self.now+timedelta(seconds=3),journal,{})
        with self.assertRaises(update.Refused):
            update.rehearsal(rel,inventory,self.now+timedelta(seconds=33),journal,{})
        self.assertEqual(journal['failures']['First']['attempts'],2)
        self.assertEqual(journal['failures']['First']['retry'],(self.now+timedelta(seconds=93)).isoformat())
        for _ in range(20):
            results=update.rehearsal(rel,inventory,self.now+timedelta(minutes=3),journal,
                                     dict(First=after,Second=after))
        self.assertEqual(len(journal['history']),32)
        self.assertEqual(journal['failures'],{})
        self.assertEqual(len(results),2)

    def test_espsecure_refusal(self):
        mock=Mock(return_value=subprocess.CompletedProcess([],1))
        with self.assertRaises(update.Refused):
            update.secure_boot_check(self.image,self.public,mock)
        self.assertEqual(mock.call_args.args[0][:4],['espsecure','verify-signature','--version','2'])


if __name__=='__main__':
    unittest.main()
