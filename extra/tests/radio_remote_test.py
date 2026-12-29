"""Radio control against the Pro HTTP contract. No sockets, real clock or live station."""
from contextlib import redirect_stdout, redirect_stderr
from copy import deepcopy
from datetime import datetime
from io import BytesIO, StringIO
import json
from pathlib import Path
import re
import shlex
import sqlite3
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import radio_remote as rr

UUID = '76b78e63-ba31-4391-aa47-e5ea062e1467'
MON = '2026-12-28T03:00:25+00:00'
CONFIG = {
    'host': '192.168.1.42', 'timezone': 'Asia/Yekaterinburg',
    'stations': {'news': 'News', 'talk': 'Talk', 'mix': 'uuid:' + UUID},
    'remotes': {'desk': ['news', 'mix'], 'bed': ['news', 'talk', 'mix']},
    'shows': [{'days': [1, 5], 'time': '08:00', 'station': 'mix'}]
}


class FakePro:
    def __init__(self):
        self.rows = [dict(name=name, url='https://example.invalid/' + name)
                     for name in ['News', 'Talk', 'Mix']]
        self.rows[2]['uuid'] = UUID
        self.index = 0
        self.commands = []
        self.reads = 0
        self.state = 'stopped'

    def __call__(self, body=None):
        if body is None:
            self.reads += 1
            return dict(index=self.index, state=self.state, stations=deepcopy(self.rows))
        assert set(body) == {'op', 'index'} and body['op'] == 'play'
        assert type(body['index']) is int and 0 <= body['index'] < len(self.rows)
        self.commands.append(body)
        self.index = body['index']
        self.state = 'playing'
        return {'ok': True}


class Tests(unittest.TestCase):
    def setUp(self):
        guard = patch('socket.socket', side_effect=AssertionError('Unexpected socket'))
        guard.start()
        self.addCleanup(guard.stop)
        self.lamp = FakePro()
        self.profile = rr.Profile(deepcopy(CONFIG))
        self.journal = sqlite3.connect(':memory:')
        self.journal.execute('CREATE TABLE sent(slot TEXT PRIMARY KEY)')
        self.addCleanup(self.journal.close)

    def tick(self, when, send=None):
        return rr.run(self.profile, 'tick', None, self.lamp,
                      clock=lambda: datetime.fromisoformat(when),
                      send=self.lamp if send is None else send, journal=self.journal)

    def key(self, remote, action='next'):
        return rr.run(self.profile, action, remote, self.lamp, send=self.lamp)

    def test_schedule_zone_days_reorder_and_replay(self):
        for when in ('2026-12-28T02:59:59+00:00', '2026-12-29T03:00:11+00:00'):
            self.assertEqual(self.tick(when)['result'], 'idle')
        self.assertEqual(self.lamp.reads, 0)
        self.assertEqual(self.tick(MON), dict(result='playing', station='mix', index=2))
        self.assertEqual(self.tick('2026-12-28T03:00:59+00:00')['result'], 'duplicate')
        self.assertEqual(self.lamp.reads, 2)
        self.lamp.rows.reverse()
        self.lamp.rows[0]['name'] = 'New title'
        self.assertEqual(self.tick('2027-01-01T03:00:00+00:00')['index'], 0)
        self.assertEqual(self.lamp.commands, [{'op': 'play', 'index': 2}, {'op': 'play', 'index': 0}])

    def test_dst_overlap_and_gap(self):
        self.profile = rr.Profile(dict(CONFIG, timezone='Europe/Berlin',
                                       shows=[dict(days=[7], time='02:30', station='news')]))
        for at in ['2026-03-29T00:30:00+00:00', '2026-03-29T01:30:00+00:00']:
            self.assertEqual(self.tick(at)['result'], 'idle')
        self.assertEqual(self.tick('2026-10-25T00:30:00+00:00')['result'], 'playing')
        self.assertEqual(self.tick('2026-10-25T01:30:00+00:00')['result'], 'duplicate')
        self.assertEqual(len(self.lamp.commands), 1)

    def test_slow_status_and_uncertain_delivery(self):
        t = iter([datetime.fromisoformat(MON), datetime.fromisoformat('2026-12-28T03:01:00+00:00')])
        with self.assertRaisesRegex(ValueError, 'Окно'):
            rr.run(self.profile, 'tick', None, self.lamp, clock=lambda: next(t),
                   send=self.lamp, journal=self.journal)
        self.assertFalse(self.lamp.commands)

        def lost(command):
            self.lamp(command)
            raise TimeoutError()

        with self.assertRaises(TimeoutError):
            self.tick(MON, lost)
        self.assertEqual(self.tick(MON)['result'], 'duplicate')
        self.assertEqual(len(self.lamp.commands), 1)

    def test_persistent_journal_across_invocations(self):
        with TemporaryDirectory() as store, patch.object(rr, 'datetime') as date:
            date.now.return_value = datetime.fromisoformat(MON)
            for expected in ('playing', 'duplicate'):
                answer = rr.dispatch(self.profile, 'tick', None, self.lamp, Path(store), 0)
                self.assertEqual(answer['result'], expected)
        self.assertEqual(len(self.lamp.commands), 1)

    def test_different_buttons_cycle_and_excluded(self):
        self.assertEqual(self.key('desk')['station'], 'mix')
        self.assertEqual(self.key('desk')['station'], 'news')
        self.assertEqual(self.key('bed')['station'], 'talk')
        self.assertEqual(self.key('desk')['station'], 'news')
        self.assertEqual(self.key('desk', 'prev')['station'], 'mix')
        self.lamp.index = -1
        self.assertEqual(self.key('desk', 'prev')['station'], 'mix')
        self.assertEqual(self.key('bed', 'prev')['station'], 'talk')
        self.assertEqual([x['index'] for x in self.lamp.commands], [2, 0, 1, 0, 2, 2, 1])

    def test_no_guessing(self):
        with self.assertRaises(ValueError):
            self.key('unknown')
        self.lamp.rows[1]['name'] = 'News'
        with self.assertRaises(ValueError):
            self.key('desk')
        self.lamp.rows[1]['uuid'] = UUID
        with self.assertRaises(ValueError):
            self.tick(MON)
        self.lamp.rows.pop()
        self.lamp.rows.pop()
        with self.assertRaises(ValueError):
            self.tick(MON)
        self.assertFalse(self.lamp.commands)

    def test_invalid_config(self):
        cases = [
            dict(host='1.1.1.1'), dict(host='example.org'), dict(host='127.0.0.1'),
            dict(remotes={'x': []}), dict(remotes={'x': ['news', 'news']}),
            dict(remotes={'x': ['absent']}), dict(shows=CONFIG['shows']*2),
            dict(shows=[dict(days=[True], time='14:00', station='mix')]),
            dict(shows=[dict(days=[4], time='24:00', station='news')]),
            dict(stations={'mix': 'uuid:bad'}), dict(password='forbidden')
        ]
        for fields in cases:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                rr.Profile(dict(CONFIG, **fields))
        with self.assertRaises(ValueError):
            rr.document(b'{"host":1,"host":2}')
        with self.assertRaises(ValueError):
            self.tick('2026-12-28T08:00:01')

    def test_readback_and_connecting(self):
        def switch(command):
            reply = self.lamp(command)
            self.lamp.rows[2]['url'] += '-changed'
            return reply

        with self.assertRaisesRegex(ValueError, 'Станция'):
            self.tick(MON, switch)
        for state in ['connecting', 'error']:
            def result(cmd):
                reply = self.lamp(cmd)
                self.lamp.state = state
                return reply
            if state == 'connecting':
                answer = rr.run(self.profile, 'next', 'desk', self.lamp, send=result)
                self.assertEqual(answer['result'], 'connecting')
            else:
                with self.assertRaisesRegex(ValueError, 'воспроизведения'):
                    rr.run(self.profile, 'next', 'desk', self.lamp, send=result)

    def test_cli_snapshot_does_not_initialize_transport(self):
        def load(path):
            return CONFIG if str(path) == 'profile' else self.lamp()
        with patch.object(rr, 'load', side_effect=load), patch.object(rr, 'Lamp', side_effect=AssertionError):
            for args, expected in [
                (['check'], dict(result='checked', indexes={'news': 0, 'talk': 1, 'mix': 2})),
                (['tick', '--at', MON], dict(result='preview', station='mix', index=2)),
                (['next', '--remote', 'bed'], dict(result='preview', station='talk', index=1))
            ]:
                with redirect_stdout(StringIO()) as out:
                    self.assertEqual(rr.main(['profile', '--snapshot', 'state', *args]), 0)
                self.assertEqual(json.loads(out.getvalue()), expected)
            with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
                rr.main(['profile', 'tick', '--at', MON, '--apply'])
        self.assertFalse(self.lamp.commands)

    def test_guide_snapshots(self):
        guide = Path(__file__).resolve().parents[2] / 'doc/RADIO-REMOTE.md'
        text = guide.read_text(encoding='utf-8')
        docs = [rr.document(x) for x in re.findall(r'```json\n(.*?)\n```', text, re.S)]
        commands = [shlex.split(x)[2:] for x in text.splitlines()
                    if x.startswith('python3 extra/radio_remote.py') and '--snapshot' in x]
        self.assertEqual(len(docs), 2)
        self.assertEqual(len(commands), 4)
        files = {'radio.json': docs[0], 'status.json': docs[1]}
        with patch.object(rr, 'load', side_effect=lambda path: files[str(path)]):
            for command, target in zip(commands, [None, 'mix', 'mix', 'talk']):
                with redirect_stdout(StringIO()) as out:
                    self.assertEqual(rr.main(command), 0)
                self.assertEqual(json.loads(out.getvalue()).get('station'), target)
                self.assertNotIn('https://', out.getvalue())

    def test_wait_for_playing_only_polls_status(self):
        def connecting(command):
            reply = self.lamp(command)
            self.lamp.state = 'connecting'
            return reply
        with patch.object(rr.time, 'sleep', side_effect=lambda _: setattr(self.lamp, 'state', 'playing')):
            result = rr.run(self.profile, 'next', 'desk', self.lamp, send=connecting, wait=5)
        self.assertEqual(result['result'], 'playing')
        self.assertEqual(len(self.lamp.commands), 1)
        self.assertEqual(self.lamp.reads, 3)

    def test_same_station_aliases_and_invalid_status(self):
        data = deepcopy(CONFIG)
        data['stations']['same'] = 'Mix'
        data['remotes']['bed'].append('same')
        self.profile = rr.Profile(data)
        with self.assertRaisesRegex(ValueError, 'совпадают'):
            self.key('bed')
        self.lamp.index = True
        with self.assertRaisesRegex(ValueError, 'формат'):
            self.key('desk')
        self.assertFalse(self.lamp.commands)

    def test_network_preview_no_write(self):
        with patch.object(rr, 'load', return_value=CONFIG), patch.object(rr, 'Lamp') as factory:
            factory.return_value.call.side_effect = self.lamp
            with redirect_stdout(StringIO()) as out:
                self.assertEqual(rr.main(['profile', 'next', '--remote', 'desk', '--read']), 0)
            self.assertEqual(json.loads(out.getvalue())['result'], 'preview')
        self.assertEqual(self.lamp.reads, 1)
        self.assertFalse(self.lamp.commands)

    def test_http_contract_without_socket(self):
        calls = []
        def handle(request, timeout):
            calls.append((request.get_method(), request.full_url, request.get_header('Content-type')))
            response = self.lamp(json.loads(request.data) if request.data else None)
            data = BytesIO(json.dumps(response).encode())
            data.status = 200
            return data
        transport = rr.Lamp(self.profile.host)
        with patch.object(transport.client, 'open', side_effect=handle):
            result = rr.run(self.profile, 'next', 'desk', transport.call, send=transport.call)
        self.assertEqual(result['result'], 'playing')
        base = 'http://' + CONFIG['host']
        self.assertEqual(calls, [('GET', base+'/radio/status', None),
                                 ('POST', base+'/radio', 'application/json'),
                                 ('GET', base+'/radio/status', None)])
        with patch.object(transport.client, 'open', side_effect=HTTPError(base, 423, 'Locked', {}, None)):
            with self.assertRaisesRegex(ValueError, '423'):
                transport.call()
        with self.assertRaises(ValueError):
            rr.NoRedirect().redirect_request()


if __name__ == '__main__':
    unittest.main()
