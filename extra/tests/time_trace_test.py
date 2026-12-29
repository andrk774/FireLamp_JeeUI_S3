"""Exercise virtual monotonic deadlines and replay. No real clock or device."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import time_trace as trace


def row(at, event='tick', **fields):
    return dict(at=at, event=event, **fields)


def config(mode='macro', duration=10, after=3):
    a = dict(clock=mode, effect=15, level=25, then='b', after=after)
    if mode != 'event':
        a['duration'] = duration
    return dict(scenes=dict(a=a, b=dict(clock='event', off=True)),
                sensors=dict(motion='a'))


def commands(result):
    return [(event['at'], event['cmd']) for event in result['events'] if event['event'] == 'command']


def simulate(mode, rows, **options):
    return trace.replay(config(mode, **options), [row(0, 'start', scene='a'), *rows])


class Tests(unittest.TestCase):
    def setUp(self):
        guard = patch.object(trace.timeplan.fleet, 'request', side_effect=AssertionError('Network access'))
        guard.start()
        self.addCleanup(guard.stop)

    def test_actual_end_moves_chain(self):
        regular = simulate('macro', [row(100)])
        delayed = simulate('macro', [row(4, 'pause'), row(12, 'resume'), row(100)])
        self.assertEqual(commands(regular)[-1], (13, 'off'))
        self.assertEqual(commands(delayed)[-1], (21, 'off'))
        self.assertEqual(delayed['events'][1]['at'], 18)

    def test_event_only_and_stale_signal(self):
        result = simulate('event', [row(4, 'finish', scene='b'), row(42, 'finish', scene='a'), row(43)])
        self.assertEqual(result['state']['pending'], dict(at=45, scene='b'))
        self.assertEqual(len(commands(result)), 1)
        early = simulate('macro', [row(1, 'finish', scene='a'), row(10)])
        self.assertEqual(commands(early)[-1], (4, 'off'))

    def test_long_darkness(self):
        rows = [row(0, 'sample', state=dict(pwr=True, bright=30)),
                row(2, 'sample', state=dict(bright=0)),
                row(3602, 'sample', state=dict(bright=40)),
                row(3604, 'sample', state=dict(pwr=False)),
                row(7204)]
        result = simulate('lit', rows)
        self.assertEqual(result['state']['remaining'], 6)
        rows += [row(7204, 'sample', state=dict(pwr=True)), row(7250)]
        self.assertEqual(commands(simulate('lit', rows))[-1], (7213, 'off'))

    def test_light_waits_for_confirmation(self):
        self.assertEqual(simulate('lit', [row(100)])['state']['remaining'], 10)
        self.assertEqual(simulate('lit', [row(10, 'sample', state={'pwr': True}), row(90)])
                         ['state']['remaining'], 10)

    def test_leave_return(self):
        rows = [row(2, 'presence', active=True), row(8, 'presence', active=False), row(125)]
        self.assertEqual(simulate('present', rows)['state']['remaining'], 4)
        rows.extend([row(130, 'presence', active=True), row(160)])
        self.assertEqual(commands(simulate('present', rows))[-1], (137, 'off'))

    def test_presence_and_pause_are_independent(self):
        result = simulate('present', [row(0, 'presence', active=True), row(3, 'pause'),
                                      row(4, 'presence', active=False), row(5, 'resume'), row(90)])
        self.assertEqual(result['state']['remaining'], 7)

    def test_wall_clock_jumps(self):
        log = [row(0, clock_s=1800000000), row(4, clock_s=1600000000),
               row(6, clock_s=1900000000), row(100)]
        result = simulate('macro', log)
        self.assertEqual(commands(result), commands(simulate('macro', [row(100)])))
        self.assertEqual(result['events'][-1]['clock_s'], 1900000007)

    def test_subsecond_deadlines(self):
        result = simulate('macro', [row(.123, 'pause'), row(.300, 'resume'), row(2)],
                          duration=.4, after=.001)
        self.assertEqual(commands(result)[-1], (.578, 'off'))

    def test_stop_prevents_restart_until_new_period(self):
        active = dict(name='motion', active=True)
        rows = [row(0, 'period', id='day'), row(1, 'sensor', **active), row(2, 'manualOff'),
                row(3, 'sensor', **active), row(5, 'period', id='day'),
                row(6, 'sensor', **active), row(100, 'period', id='night'),
                row(101, 'sensor', **active)]
        result = trace.replay(config(), rows)
        self.assertEqual([t for t, cmd in commands(result)], [1, 2, 101])
        self.assertEqual(sum(e['event'] == 'blocked' for e in result['events']), 2)

    def test_stop_wins_on_boundary_in_both_orders(self):
        automatic = row(13, 'sensor', name='motion', active=True)
        stop = row(13, 'manualOff')
        for events in ([automatic, stop], [stop, automatic]):
            result = simulate('macro', [*events, row(99)])
            self.assertEqual([e['origin'] for e in result['events'] if e['event'] == 'command'],
                             ['start', 'manualOff'])
            self.assertTrue(result['state']['locked'])
            self.assertIsNone(result['state']['pending'])

    def test_cancel_and_manual_restart_does_not_clear_guard(self):
        rows = [row(0, 'start', scene='a'), row(11, 'manualOff'),
                row(12, 'start', scene='a'), row(99)]
        cfg = config()
        self.assertEqual(commands(trace.replay(cfg, rows))[-1], (25, 'off'))
        cfg['scenes']['b'] = dict(effect=1, level=10, clock='event')
        result = trace.replay(cfg, rows)
        self.assertEqual(result['events'][-1]['event'], 'blocked')
        self.assertIsNone(result['state']['pending'])

    def test_replacement_cancels_pending_scene(self):
        result = simulate('macro', [row(12, 'start', scene='a'), row(26)])
        self.assertEqual([t for t, cmd in commands(result)], [0, 12, 25])

    def test_replay_with_edited_rules(self):
        rows = [row(1, 'sensor', active=True, name='motion'), row(60)]
        original = deepcopy(rows)
        a = trace.replay(config(), rows)
        b = trace.replay(config(after=6), rows)
        diff = trace.changes(a, b)
        self.assertEqual(diff['removed'][0]['at'], 14)
        self.assertEqual(diff['added'][0]['at'], 17)
        self.assertEqual(rows, original)
        self.assertFalse(trace.changes(a, a)['removed'])

    def test_validation(self):
        for rows in ([row(-1)], [row(1), row(.5)], [row(.0012)], [row(True)],
                     [row(1, 'presence', active=1)], [row(1, 'sample', state=dict(bright=256))],
                     [row(1, 'sample', state=dict(pwr='false'))], [row(1, 'unknown')]):
            with self.assertRaises(ValueError):
                trace.replay(config(), rows)
        for field, value in (('level', True), ('effect', '12&on'), ('duration', 0),
                             ('then', 'a'), ('then', 'missing'), ('after', -1), ('clock', 'bad')):
            cfg = config()
            cfg['scenes']['a'][field] = value
            with self.assertRaises(ValueError):
                trace.parse(cfg)

    def test_peripheral_log(self):
        path = Path(trace.__file__).parent/'automation'/'peripherals.trace.jsonl'
        rows = trace.peripheral_rows([json.loads(line) for line in path.read_text().splitlines()])
        result = trace.replay(trace.RULES, rows)
        self.assertEqual(commands(result)[0][0], .5)
        self.assertNotIn('pcm', str(rows))
        self.assertNotIn('catalog', str(rows))
        self.assertEqual(result['state']['at'], 91)

    def test_reordering_simultaneous_actions_is_visible(self):
        a, b = row(0, 'start', scene='a'), row(0, 'start', scene='b')
        diff = trace.changes(trace.replay(config(), [a, b]), trace.replay(config(), [b, a]))
        self.assertEqual(len(diff['added']), 2)
        self.assertEqual(len(diff['removed']), 2)

    def test_cli_examples_and_comparison(self):
        def invoke(*args):
            out = StringIO()
            with patch.object(sys, 'argv', ['time_trace.py', *args]), redirect_stdout(out):
                trace.main()
            return out.getvalue()

        with TemporaryDirectory() as temp:
            settings, modified, log = [str(Path(temp)/f) for f in ('a.json', 'b.json', 'rows.jsonl')]
            Path(settings).write_text(invoke('--example', 'rules'), encoding='utf8')
            Path(log).write_text(invoke('--example', 'trace'), encoding='utf8')
            cfg = deepcopy(trace.RULES)
            cfg['scenes']['warm']['duration'] += 1
            Path(modified).write_text(json.dumps(cfg), encoding='utf8')
            original = json.loads(invoke(settings, log))
            self.assertEqual(commands(original)[1][0], 24)
            diff = json.loads(invoke(settings, log, '--compare', modified))
            self.assertEqual(diff['removed'][0]['at'], 24)
            self.assertEqual(diff['added'][0]['at'], 25)


if __name__ == '__main__':
    unittest.main()
