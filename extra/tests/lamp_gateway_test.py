"""No broker, lamp or network is required."""
import json
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs

EXTRA = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(EXTRA))
import lamp_gateway as gateway

FILES = EXTRA/'gateway'
sys.path.insert(0, str(FILES))
import mqttx_read
CFG = json.loads((FILES/'example.json').read_text(encoding='utf8'))
T = 1800000000


class Lamp:
    def __init__(self):
        self.state = dict(on=True, bri=153, seg=[dict(fx=1)])
        self.status = dict(studio=1, mic=False, stream=False, show12=0)
        self.posts = []
        self.notes = []
        self.stale = False

    def __call__(self, host, path, body=None, headers=None):
        assert host == CFG['lamp']
        if path == '/state':
            return json.dumps(self.status)
        if path == '/bridge/info':
            return json.dumps(dict(writes=['on', 'bri', 'seg.fx'], text=True))
        if path == '/json/eff':
            return '["A","B","C"]'
        if path.startswith('/cmd?'):
            self.notes.append(parse_qs(path.split('?')[1])['msg'][0])
            return '{}'
        if body:
            assert headers['Content-Type'] == 'application/json'
            data = json.loads(body)
            self.posts.append(data)
            if path == '/studio':
                assert self.state['on']
                assert data['mode'] == 7
                self.status.update(show12=7, drawing=True, showRGB=int(data['color'], 16))
                return '{}'
            assert data.pop('v') is False
            if not self.stale:
                self.state.update(data)
                if 'on' in data or 'seg' in data:
                    self.status.update(show12=0, drawing=False)
        assert path == '/json/state'
        return json.dumps(self.state)


class GatewayTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.file = Path(temp.name)/'cache.db'
        self.events = []
        self.lamp = Lamp()
        self.seq = 0
        self.restart()

    def restart(self):
        db = sqlite3.connect(self.file)
        self.addCleanup(db.close)
        self.g = gateway.Gateway(CFG, db, lambda *a: self.events.append(a), self.lamp)

    def send(self, kind, data, at=0, retained=False, **fields):
        self.seq += 1
        event = dict(data=data, ts=T+at, client='ha', id=str(self.seq))
        event.update(fields)
        return self.g.accept(kind, json.dumps(event), retained, T+at)

    def get(self, suffix):
        return [json.loads(value) for k, value, _ in self.events if k == self.g.base+suffix]

    def test_protection(self):
        for why, fields in [('retained', dict(retained=True)), ('expired', dict(ts=T-86400)),
                            ('expired', dict(ts=T+1)), ('loop', dict(via=['desk'])),
                            ('invalid', dict(ttl=301))]:
            ack = self.send('scene', {'on': True}, **fields)
            self.assertEqual(why, ack['result'])
            if fields.get('ts') == T-86400:
                self.assertEqual((86400, 'system'), (ack['age'], ack['clock']))
        self.assertEqual('invalid', self.send('scene', {'on': True}, at=-T)['clock'])
        self.assertFalse(self.lamp.posts)
        self.assertEqual(len(self.get('errors')), 6)

    def test_idempotence_survives_restart(self):
        data = dict(next=True)
        self.assertEqual(self.send('scene', data, id='x')['result'], 'confirmed')
        self.restart()
        self.assertTrue(self.send('scene', data, id='x')['duplicate'])
        self.assertEqual(2, self.lamp.state['seg'][0]['fx'])
        self.send('scene', data, id='x', client='knob')
        self.assertEqual(0, self.lamp.state['seg'][0]['fx'])
        self.assertEqual(len(self.get('ack/ha')), 2)
        self.assertEqual(len(self.get('ack/knob')), 1)

    def test_single_scene(self):
        desired = dict(on=True, bri=60, fx=0)
        self.send('scene', desired, source='ir', via=['hall'])
        self.assertEqual(self.get('channel'), ['ir'])
        self.assertEqual(len(self.lamp.posts), 1)
        states = self.get('state')
        self.assertEqual(len(states), 1)
        self.assertEqual(states[0]['data'], desired)
        self.assertEqual(states[0]['via'], ['hall', 'desk'])
        self.send('scene', desired, source='knob')
        self.assertEqual(self.get('channel')[-1], 'knob')

    @patch.object(gateway.time, 'sleep')
    def test_async_confirmation(self, _):
        self.lamp.stale = True
        ack = self.send('scene', dict(next=True), id='lost')
        self.assertEqual('uncertain', ack['result'])
        self.lamp.stale = False
        self.assertTrue(self.send('scene', dict(next=True), id='lost')['duplicate'])
        self.assertFalse(self.get('state'))
        self.assertEqual(len(self.lamp.posts), 1)

    def test_bad_input(self):
        for data in ({}, {'on': 1}, {'bri': -1}, {'next': 1}, {'fx': 3},
                     {'fx': 1, 'next': True}, {'url': 'bad'}, {'on': False, 'unexpected': 1}):
            self.assertEqual(self.send('scene', data)['result'], 'invalid')
        for raw in (b'\xff', b'[]', b'{}', b'n'*4097):
            self.assertEqual(self.g.accept('scene', raw)['result'], 'invalid')
        self.lamp.status['stream'] = True
        self.assertEqual('invalid', self.send('scene', {'on': False})['result'])
        self.assertFalse(self.lamp.posts)

    def test_ha_discovery(self):
        self.g.announce()
        self.assertTrue(all(retain and data for _, data, retain in self.events))
        self.g.groups.remove('energy')
        self.g.announce()
        energy = [data for k, data, _ in self.events if k.endswith('_energy/config')]
        self.assertEqual(json.loads(energy[0])['state_class'], 'total_increasing')
        self.assertEqual(energy[1], '')

    def test_energy_reset(self):
        for i, wh in enumerate((244, 245, 245, 0, 1)):
            self.restart()
            self.send('energy', dict(wh=wh), i)
        self.assertEqual(self.get('energy'), [244, 245, 245, 245, 246])
        self.assertEqual('invalid', self.send('energy', dict(wh=244), 0)['result'])

    def test_hold_timeout(self):
        self.send('hold', dict(key='up'))
        self.send('hold', dict(key='up'), 1)
        self.g.tick(T+2)
        self.assertEqual(len(self.get('hold')), 1)
        self.g.tick(T+3)
        self.g.tick(T+4)
        self.assertEqual(self.get('hold'), [dict(event_type=t, key='up') for t in ('start', 'end')])

    def test_media(self):
        for state in ('playing', 'playing', 'paused'):
            self.send('media', dict(state=state))
        self.assertEqual([p['bri'] for p in self.lamp.posts], [45, 153])
        self.send('media', dict(state='playing'))
        self.lamp.state['bri'] = 72
        self.send('media', dict(state='idle'))
        self.assertEqual(self.lamp.state['bri'], 72)

    def test_washer(self):
        for t, watts in [(0, 50), (30, 30), (60, 0), (100, 40), (120, 0), (180, 2), (240, 0)]:
            self.send('washer', dict(watts=watts), t)
        self.assertFalse(self.lamp.notes)
        self.send('washer', dict(watts=0), 300)
        self.send('washer', dict(watts=0), 320)
        self.assertEqual(self.lamp.notes, ['Стирка завершена'])

    def test_grid(self):
        for watts in [-150, 200]:
            self.send('grid', dict(watts=watts))
        self.assertEqual([d['color'] for d in self.lamp.posts], ['00bb66', 'ff9900'])
        self.assertEqual(self.get('grid'), [-150, 200])

    def test_grid_does_not_block_display_or_repeat_color(self):
        self.send('grid', dict(watts=-50))
        self.send('grid', dict(watts=-110))
        self.send('tasks', dict(count=7))
        self.assertEqual(len(self.lamp.posts), 1)
        self.assertEqual(self.get('grid'), [-50, -110])
        self.assertEqual(self.lamp.notes, ['Задач 7'])

    def test_counters(self):
        for kind in ('queue', 'tasks'):
            for n in (3, 2, 2):
                self.send(kind, dict(count=n))
            self.assertEqual(self.get(kind), [3, 2])
        self.assertEqual(self.lamp.notes, ['Зарядка 3', 'Зарядка 2', 'Задач 3', 'Задач 2'])

    def test_zigbee(self):
        self.send('zigbee', dict(device='wall', action='single'))
        self.assertEqual(self.lamp.state['seg'][0]['fx'], 2)
        self.send('zigbee', dict(device='wall', action='double'))
        self.assertFalse(self.lamp.state['on'])

    def test_external_color_light_adapter(self):
        self.send('matter', dict(on=True, level=254, rgb=[10, 255, 1]))
        self.assertEqual(self.lamp.status['showRGB'], 0x0aff01)
        self.assertEqual(self.get('state')[-1]['data']['bri'], 255)
        self.send('matter', dict(on=False))
        self.assertFalse(self.lamp.state['on'])

    def test_print(self):
        for event in ('PrintPaused', 'PrintCancelled', 'PrintDone'):
            self.send('print', dict(event=event))
        self.assertEqual(self.lamp.notes, ['Пауза', 'Отмена', 'Готово'])

    def test_obs(self):
        for output, active in (('stream', True), ('record', True), ('record', False)):
            self.send('obs', dict(output=output, active=active))
        self.assertEqual(self.lamp.notes[-1].strip(), '> LIVE')
        self.assertIn('REC', self.lamp.notes[1])

    def test_ntfy(self):
        self.send('ntfy', dict(topic='mail', message='private-body'))
        self.assertEqual(['@'], self.lamp.notes)
        self.assertNotIn('private-body', str(self.events))

    def test_blynk(self):
        for v in range(101):
            d = dict(V0=v % 2, V1=v)
            self.assertEqual(d, gateway.pins(gateway.pins(d), True))
        self.send('blynk', dict(V0=1, V1=100))
        self.assertEqual(self.get('state')[0]['pins'], dict(V0=1, V1=100))

    def test_read_only_samples(self):
        profile = json.loads((FILES/'mqttx.json').read_text())
        self.assertEqual([p['topic'] for p in profile], ['flgw/desk/state', 'flgw/desk/errors'])
        commands = mqttx_read.commands('127.0.0.1', profile)
        self.assertTrue(all(command[:2] == ['mqttx', 'sub'] for command in commands))
        self.assertTrue(all(command[command.index('-V')+1] == '3.1.1' for command in commands))
        with self.assertRaises(ValueError):
            mqttx_read.commands('127.0.0.1', [dict(topic='flgw/desk/in/scene', qos=1)])
        nodes = json.loads((FILES/'node-red.json').read_text())
        self.assertEqual({n['type'] for n in nodes}, {'tab', 'inject', 'function', 'debug'})
        self.assertEqual([json.loads(n['payload'])['data']['on']
                          for n in nodes if n['type'] == 'inject'], [True, False])

    def test_metrics(self):
        self.assertEqual(gateway.metrics(dict(on=True, scene='private'), 'desk'),
                         'firelamp_on{lamp="desk"} 1\n')

    def test_preflight(self):
        rules = dict(CFG['rules'], audio=['mic'], missing=['unknown'])
        self.assertEqual(self.g.preflight(rules), ['audio', 'missing'])
        self.assertEqual(self.lamp.posts, [])


if __name__ == '__main__':
    unittest.main()
