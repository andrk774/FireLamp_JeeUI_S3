"""All tests use an in-memory lamp, serial frames and virtual time."""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import automation_bridge as bridge


def sample(pwr=False, at=0, **more):
    return dict(profile='FireLamp Pro',elf='fake',uptime_s=at+1000,pwr=pwr,source='effect',
                clock_s=1720000000+at) | more


@patch.object(bridge.http.client, 'HTTPConnection', side_effect=AssertionError('Unexpected connection'))
class TestController(unittest.TestCase):
    def setUp(self):
        self.events = []
        self.control = bridge.Controller({'psuSources':['main','spare']},self.events.append,power=True,thermal=True)
        self.control.observe(sample(),0)

    def commands(self):
        return [e['cmd'] for e in self.events if 'cmd' in e]

    def press(self, action, now):
        self.control.event({'event':'button','action':action},now)

    def test_motion_and_door(self, _):
        c=self.control
        c.event({'event':'motion','active':True},1)
        c.observe(sample(True,2),2)
        c.event({'event':'door','active':True},32)
        c.observe(sample(True,33),33)
        c.tick(100)
        self.assertEqual(self.commands(),['brtpct=5&on&sleep=2','sleep=2','sleep=2'])
        c.tick(122)
        self.assertEqual(self.commands()[-1],'off')
        c.tick(123)
        self.assertEqual(len(self.commands()),4)

    def test_only_owned_lamp(self, _):
        self.control.observe(sample(True),0)
        self.control.event({'event':'door','active':True},1)
        self.control.tick(100)
        self.assertEqual(self.commands(),[])
        dry=bridge.Controller({},self.events.append)
        dry.observe(sample(False),0)
        dry.event({'event':'motion','active':True},1)
        self.assertEqual(self.commands(),[])

    def test_nec_rc5_learning_and_toggles(self, _):
        nec=dict(event='ir',protocol='NEC',remote='a',code=0xba45ff00)
        rc5=dict(event='ir',protocol='RC5',remote='b',code=0x3000+(3<<6)+9)
        cfg=bridge.learned({},nec,'tap')
        cfg=bridge.learned(cfg,rc5,'1')
        self.assertEqual(cfg['remotes']['b'],{'RC5:3:9':'1'})
        self.assertEqual(bridge.ir_key(rc5|{'code':0x2005}),('b','RC5:0:69',0))
        with self.assertRaises(ValueError):
            bridge.learned(cfg,nec,'hold')
        with self.assertRaises(ValueError):
            bridge.ir_key(nec|{'code':0x12345678})
        cfg['favorites']={'1':{'name':'fire','percent':8,'id':4}}
        c=bridge.Controller(cfg,self.events.append,power=True)
        c.catalog={4:'fire'}
        c.observe(sample(),0)
        c.event(nec,1)
        c.event(nec|{'repeat':True},1.1)
        c.event(rc5,1.5)
        c.event(rc5,1.6)
        c.event(rc5|{'code':rc5['code']^2048},1.7)
        self.assertEqual(self.commands(),['brtpct=5&on&sleep=2','brtpct=8&effect=4','brtpct=8&effect=4'])
        c.catalog={4:'other'}
        c.event(rc5,2.5)
        self.assertEqual(len(self.commands()),3)

    def test_lock(self, _):
        self.press('hold',0)
        self.press('tap',1)
        self.press('tap',1.5)
        self.press('hold',6)
        self.assertTrue(self.control.locked)
        self.control.event(dict(event='encoder',id=1,delta=4),7)
        self.assertEqual(self.control.speed,1)
        self.press('tap',8)
        self.press('tap',9)
        self.press('hold',10)
        self.assertFalse(self.control.locked)
        self.assertEqual(self.commands(),[])
        self.press('tap',11)
        self.press('tap',11.1)
        self.press('tap',12)
        self.assertEqual(self.commands(),['brtpct=5&on&sleep=2','off'])

    def test_sensor(self, _):
        c=self.control
        c.observe(sample(True),0)
        c.event(dict(event='psu',source='main',celsius=50),1)
        c.event(dict(event='psu',source='spare',celsius=60),20)
        self.assertEqual(c.sensor, ('main',50))
        c.tick(32)
        self.assertEqual(c.sensor, ('spare',60))
        c.event(dict(event='psu',source='spare',celsius=70),33)
        self.assertEqual(self.commands(),['off'])
        c.event(dict(event='psu',source='main',celsius=63),34)
        self.assertTrue(c.hot)
        c.event(dict(event='psu',source='main',celsius=58),35)
        self.assertFalse(c.hot)
        c.tick(72)
        self.assertIsNone(c.sensor)
        self.assertEqual(self.commands(),['off'])

    def test_timer_after_reboot(self, _):
        c=self.control
        self.press('night',0)
        c.observe(sample(True,1),1)
        c.observe(sample(True,41,uptime_s=1),41)
        self.assertEqual(self.commands()[-1],'sleep=1')
        c.observe(sample(True,91,uptime_s=2),91)
        c.tick(91)
        self.assertEqual(self.commands()[-1],'off')

    def test_external_timer(self, _):
        c=self.control
        c.observe(sample(True),0)
        c.event(dict(event='timer',minutes=5),0)
        c.event(dict(event='motion',active=True),40)
        c.observe(sample(True,125,uptime_s=3),125)
        self.assertEqual(self.commands(),['sleep=5','sleep=3'])
        c.event(dict(event='timer',minutes=0),145)
        c.tick(360)
        self.assertEqual(self.commands()[-1],'sleep=0')
        c.event(dict(event='timer',minutes=2),370)
        c.observe(sample(True,380,uptime_s=1,clock_s=0),380)
        c.tick(600)
        self.assertIsNone(c.sleep_clock)
        self.assertEqual(self.commands()[-1],'sleep=2')

    def test_ownership_and_validation(self, _):
        c=self.control
        c.observe(sample(True,source='playlist'),0)
        c.event(dict(event='rain',minutes=[50]*60),1)
        c.event(dict(event='button',action='sound'),2)
        self.assertFalse(c.sound)
        self.assertFalse(any('studio' in e for e in self.events))
        with self.assertRaises(ValueError):
            c.event(dict(event='sample',state={'pwr':True}),3)
        with self.assertRaises(ValueError):
            bridge.parse_config(dict(night=100))
        with self.assertRaises(ValueError):
            bridge.parse_config(dict(remotes={'a':{'NEC:0':'on&bright=255'}}))

    def test_snooze(self, _):
        c=self.control
        c.observe(sample(True,0,rising=True),0)
        c.event(dict(event='encoder',gesture='hold'),1)
        c.observe(sample(False,3),3)
        c.tick(300)
        self.assertEqual(self.commands(),['off'])
        c.tick(301)
        self.assertEqual(self.commands()[-1],'brtpct=5&on&sleep=2')

    def test_rain_and_sound(self, _):
        c=self.control
        c.observe(sample(True),0)
        c.event(dict(event='rain',minutes=list(range(60))),1)
        self.assertEqual(len(self.events[-1]['studio']['rgb']),12*8*6)
        with self.assertRaises(ValueError):
            c.event(dict(event='rain',minutes=[10]),1.5)
        c.event(dict(event='audio',pcm=None),1.9)
        self.press('sound',2)
        c.event(dict(event='encoder',id=1,delta=3),3)
        c.event(dict(event='encoder',id=2,delta=-2),4)
        self.assertEqual((c.speed,c.scale),(4,4))
        c.event(dict(event='audio',pcm=[1000]*8),5)
        small=bytes.fromhex(self.events[-1]['studio']['rgb'])
        c.event(dict(event='audio',pcm=[16000]*8),6)
        large=bytes.fromhex(self.events[-1]['studio']['rgb'])
        self.assertGreater(large.count(32),small.count(32))
        self.assertEqual(max(large),32)
        c.tick(12)
        self.assertFalse(c.sound)
        self.assertEqual([e['studio']['op'] for e in self.events if 'studio' in e][-1],'release')

    def test_trace(self, _):
        lines=[{'at':0,'event':'sample','state':sample()},{'at':1,'event':'motion','active':True},
               {'at':93,'event':'tick'}]
        bridge.trace(self.control,map(json.dumps,lines))
        self.assertEqual(self.commands(),['brtpct=5&on&sleep=2','off'])
        with self.assertRaises(ValueError):
            bridge.trace(self.control,map(json.dumps,reversed(lines)))
        with self.assertRaises(ValueError):
            bridge.Lamp('127.0.0.1')

    def test_queued_command_ack(self, _):
        lamp=bridge.Lamp('192.168.4.1')
        lamp.get=Mock(side_effect=[sample(False),sample(False),sample(True,sleep=2)])
        lamp.send({'cmd':'brtpct=5&on&sleep=2'})
        lamp.get.assert_called_once_with('/cmd?brtpct=5&on&sleep=2')
        lamp.state()
        self.assertEqual(set(lamp.pending),{'pwr','sleep'})
        with patch('builtins.print') as report:
            lamp.state()
            self.assertEqual(report.call_count,2)
        self.assertFalse(lamp.pending)

    def test_inspection(self, _):
        lamp=Mock()
        lamp.state.return_value=sample(True,0,mic=True)
        lamp.get.side_effect=[{'encoderMs':2,'clickMs':2}, bytes([1,1,0,0,0]), {'encoderMs':3,'clickMs':2}]
        clock=Mock()
        clock.monotonic.side_effect=[0,0,1]
        out=bridge.check(lamp,duration=.5,clock=clock)
        self.assertTrue(out['mic'] and out['preview'] and out['encoder'] and not out['button'])
        lamp.send.assert_not_called()


if __name__ == '__main__':
    unittest.main()
