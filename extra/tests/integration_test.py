"""Run fully offline. MQTT, UDP and lamp state use local test doubles."""
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'extra'))
import integration as app
import integration_compare as reference
import integration_home as ha
import integration_video as video


class Lamp:
    def __init__(self):
        self.state=dict(profile='FireLamp Pro',fw='4.3.0',width=16,height=16,pwr=True,
                        bright=10,brtscale=100,effect=7,demo=False,stream=False,
                        drawing=False,playlist=0,rising=False,sleep=0,mic=True,bands=list(range(16)))
        self.writes=[]
        self.skip=False

    def __call__(self,host,path,*args):
        if path=='/catalog':
            return b'[{"id":7},{"id":3}]'
        if path.startswith('/cmd?'):
            self.writes.append(path)
            if not self.skip:
                for k,v in parse_qs(urlsplit(path).query).items():
                    if k in ('effect','bright','sleep'):
                        self.state[k]=int(v[0])
                    if k=='on':
                        self.state['pwr']=v[0]=='1'
        if path=='/studio':
            self.writes.append(json.loads(args[0]))
        return json.dumps(self.state).encode()


class Integration(unittest.TestCase):
    def setUp(self):
        self.lamp=Lamp()
        self.host='192.168.1.20'
        self.log=[]
        self.cfg=dict(lamp=self.host,id='test',scenes={'Evening':dict(effect=7,brtpct=15)})
        self.bridge=ha.Home(self.cfg,lambda *args:self.log.append(args),self.lamp)

    def test_shared_revision_and_ramp(self):
        with tempfile.TemporaryDirectory() as t:
            db=sqlite3.connect(Path(t)/'states')
            peer=sqlite3.connect(Path(t)/'states')
            try:
                payload=dict(bri=153,transition=5)
                plan=app.adjust(db,self.host,payload,None,False,self.lamp)
                self.assertEqual(self.lamp.writes,[])
                app.adjust(db,self.host,payload,plan['revision'],True,self.lamp,lambda _:None)
                self.assertEqual(self.lamp.writes,['/cmd?bright='+str(i) for i in (20,30,40,50,60)])
                with self.assertRaises(ValueError):
                    app.adjust(peer,self.host,payload,plan['revision'],True,self.lamp,lambda _:None)
            finally:
                db.close()
                peer.close()

    def test_zone_mapping(self):
        payload={'seg':[dict(id=0,col=[[1,2,3]]),dict(id=1,col=[[255,0,8]],fx=2,sx=255)]}
        path,body=app.convert(payload,self.lamp.state)[0]
        self.assertEqual(path,'/studio')
        self.assertEqual(json.loads(body)['zones'][1],dict(mode=2,speed=8,rgb='ff0008'))
        payload['seg'][1]['id']=0
        with self.assertRaises(ValueError):
            app.convert(payload,self.lamp.state)

    def test_restore_and_confirmation(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'saved'
            rows=[dict(host=self.host)]
            app.save_group(rows,path,self.lamp)
            file=json.loads(path.read_text())
            self.lamp.state['bright']=50
            self.assertEqual(len(app.compare_group(rows,file,False,self.lamp)),1)
            self.assertEqual(self.lamp.writes,[])
            self.lamp.skip=True
            with self.assertRaises(TimeoutError):
                app.compare_group(rows,file,True,self.lamp,lambda _:None)
            self.lamp.skip=False
            app.compare_group(rows,file,True,self.lamp,lambda _:None)
            self.assertEqual(app.compare_group(rows,file,False,self.lamp),[])

    def test_control_changes(self):
        state=dict(pwr=True,bright=20,secret='never',bands=[1]*16)
        self.bridge.changes(state)
        self.bridge.changes(dict(state,secret="ignore"))
        self.assertEqual(len(self.log),1)
        self.assertEqual(json.loads(self.log[0][1]),dict(initial=True,fields=dict(pwr=True,bright=20)))
        self.bridge.changes(dict(pwr=False))
        topic,raw,retained=self.log[-1]
        self.assertFalse(retained)
        self.assertEqual(topic,self.bridge.base+'changes')
        self.assertEqual(json.loads(raw),dict(initial=False,fields=dict(pwr=False,bright=None)))
        self.bridge.announce()
        self.bridge.changes(dict(pwr=False))
        self.assertTrue(json.loads(self.log[-1][1])['initial'])

    def test_restart_discovery(self):
        self.bridge.announce()
        before=list(self.log)
        self.log.clear()
        self.bridge.accept('homeassistant/status',b'online')
        self.assertEqual(before,self.log)
        config=[json.loads(payload) for topic,payload,retain in before if topic.endswith('/config') and retain]
        self.assertEqual(len(config),3)
        self.assertEqual(config[0]['options'],['Evening'])
        self.assertIn('event_types',config[2])

    def test_ha_switch_sensors_events(self):
        base=self.bridge.base
        data=b'{"temperature":-1.2,"humidity":62,"other":"not-shared"}'
        self.bridge.accept(base+'input/weather',data)
        self.assertFalse(self.lamp.writes)
        self.bridge.accept(base+'set/quiet',b'OFF')
        self.bridge.accept(base+'input/weather',data,now=0)
        self.bridge.accept(base+'input/weather',data,now=2)
        self.assertEqual(len(self.lamp.writes),1)
        self.assertNotIn('not-shared',self.lamp.writes[0])
        self.bridge.accept(base+'input/button',b'hold')
        self.assertEqual(self.log[-1][0],base+'button')
        self.assertFalse(self.log[-1][-1])
        self.bridge.accept(base+'set/scene',b'Evening',retained=True)
        self.assertEqual(len(self.lamp.writes),1)
        self.bridge.accept(base+'set/scene',b'Evening')
        self.assertEqual(self.log[-1],(base+'scene','Evening',True))
        self.bridge.spectrum()
        self.assertEqual(json.loads(self.log[-1][1]),list(range(16)))
        self.lamp.state['bands'] += [1]
        with self.assertRaises(ValueError):
            self.bridge.spectrum()

    @staticmethod
    def packet(index,seq,color):
        p=bytearray(636)
        p[4:16]=b'ASC-E1.17\x00\x00\x00'
        p[111],p[114]=seq,index
        p[123:125]=(511).to_bytes(2,'big')
        p[126:]=bytes([color])*510
        return bytes(p)

    def test_multicast_loss_rate_and_fade(self):
        rx=video.Universes(171,1)
        self.assertEqual(rx.multicast(),['239.255.0.1','239.255.0.2'])
        self.assertIsNone(rx.add(self.packet(1,0,23),0))
        self.assertIsNone(rx.add(self.packet(2,1,31),.05))
        frame=rx.add(self.packet(1,1,45),.06)
        self.assertEqual(frame,bytes([45])*510+bytes([31])*3)
        self.assertIsNone(rx.add(self.packet(1,2,9),.07))
        self.assertIsNone(rx.add(self.packet(2,2,9),.08))
        self.assertIsNone(rx.add(self.packet(2,1,77),.09))
        blend=list(video.fade(frame,bytes(513),6))
        self.assertEqual(blend[-1],bytes(513))
        self.assertEqual(len(blend),6)
        self.assertTrue(video.marker(b'\x0f\x00\x00'*12,0))
        self.assertIsNone(video.preview(b'\x03\x03\x01'))

    def test_compare(self):
        cases=[dict(post=cmd,state=dict(on=True,bri=9,seg=[dict(fx=1,pal=1)],nl=dict(on=False)))
               for cmd,_ in reference.CASES]
        copy=json.loads(json.dumps(cases))
        copy[3]['state']['bri']=1
        self.assertEqual(sum(not row['same'] for row in reference.compare(cases,copy)),1)
        with self.assertRaises(ValueError):
            reference.compare(cases, copy[:-1])


if __name__=='__main__':
    unittest.main()
