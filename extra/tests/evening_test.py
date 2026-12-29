"""Offline regression with a simulated clock and scripted observations only."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
import sys
import unittest
from unittest.mock import Mock, patch

import bench
import evening


class Lab:
    def __init__(self, profile='pro'):
        self.profile = profile
        self.t = 0
        self.requests = []
        self.answers = {1: 'ok', 11: 'ok', 21: 'ok', 41: 'ok', 61: 'ok', 71: 'ok', 108: 'ok'}
        self.overrides = {}

    def monotonic(self):
        return self.t

    def read(self, timeout):
        self.t += timeout
        return self.answers.get(self.t // 60)

    def get(self, path):
        minute = int(self.t // 60)
        self.requests.append((minute, path))
        if path == '/radio/status':
            return dict(state='playing' if minute == 20 else 'stopped', title='private sample')
        if path != '/state':
            raise AssertionError(path)
        bright = 24 if minute <= 40 else 20
        s = dict(profile=evening.PROFILES[self.profile], fw='mock', uptime_s=200+int(self.t),
                 effect=3 if minute <= 20 else 4, bright=bright, pwr=True, heap_min=9100,
                 engine_bri=bright if minute < 105 else bright // 4)
        if self.profile == 'pro':
            s.update(chip='ESP32-S3', heap_now=10000, elf='test', fps=24)
        s.update(self.overrides.get(minute, {}))
        return s

    def run(self):
        return evening.run(self.profile, self.get, self.read, lambda msg: None, self)


@patch.object(bench, 'HTTPConnection', side_effect=AssertionError('no network'))
class EveningTests(unittest.TestCase):
    def test_profiles(self, _):
        for profile in evening.PROFILES:
            with self.subTest(profile=profile):
                lab = Lab(profile)
                result = lab.run()
                self.assertEqual(result['status'], 'passed')
                self.assertEqual(result['elapsed_s'], 7200)
                self.assertEqual(result['samples'], 121)
                self.assertEqual([m for m, path in lab.requests if path == '/state'], list(range(121)))
                self.assertEqual([m for m, path in lab.requests if path == '/radio/status'],
                                 [20, 70] if profile == 'pro' else [])
                unsupported = [s['step'] for s in result['steps'] if s['status'] == 'unsupported']
                self.assertEqual(unsupported, [] if profile == 'pro' else ['radio_on', 'radio_off'])
                self.assertNotIn('private sample', json.dumps(result))

    def test_no_confirmation_is_not_success(self, _):
        lab = Lab()
        lab.answers = {1: 'skip', 102: 'ok'}
        result = lab.run()
        self.assertEqual(result['status'], 'incomplete')
        self.assertEqual(result['steps'][-1]['status'], 'skipped')
        self.assertEqual(result['steps'][0]['operator'], 'skip')

    def test_device_must_agree_with_operator(self, _):
        for minute, changes in [(40, dict(effect=3)), (60, dict(bright=24)),
                                (79, dict(engine_bri=3)), (115, dict(engine_bri=20)),
                                (117, dict(bright=10))]:
            lab = Lab()
            lab.overrides[minute] = changes
            self.assertEqual(lab.run()['status'], 'failed', str(minute))
        lab = Lab()
        lab.answers[11] = 'fail'
        self.assertEqual(lab.run()['status'], 'failed')
        self.assertFalse(evening.compare('radio_on', {}, [{}], lambda path: {'state': 'connecting'}))

    def test_abort_and_keep_partial_report(self, _):
        for changes in (dict(profile='wrong'), dict(elf='other'), dict(uptime_s=5), dict(uptime_s=7000),
                        dict(pwr=False), dict(current_limited=True), dict(bright=True)):
            lab = Lab()
            lab.overrides[73] = changes
            result = lab.run()
            self.assertEqual(result['status'], 'incomplete')
            self.assertEqual(result['samples'], 73)
            self.assertIn('error', result)
        lab = Lab()
        for exc in (KeyboardInterrupt(), OSError('secret')):
            result = evening.run('pro', lab.get, Mock(side_effect=exc),
                                 lambda msg: None, lab)
            self.assertEqual(result['status'], 'incomplete')
            self.assertNotIn('secret', result['error'])

    def test_no_implicit_run(self, _):
        out = StringIO()
        with patch.object(sys, 'argv', ['evening', '--host', '192.168.1.8']), redirect_stdout(out):
            self.assertEqual(evening.main(), 0)
            self.assertEqual(json.loads(out.getvalue())['mode'], 'plan')
        for args in (['--run'], ['--run', '--host', 'example.org'], ['--run', '--host', '8.8.8.8']):
            with patch.object(sys, 'argv', ['evening']+args), redirect_stderr(StringIO()):
                with self.assertRaises(SystemExit):
                    evening.main()


if __name__ == '__main__':
    unittest.main()
