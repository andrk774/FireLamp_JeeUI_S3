"""Mock only. A real network call fails the test immediately."""
import json
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import bench


class Lab:
    def __init__(self):
        self.time = 0
        self.start = -120
        self.effect = 2
        self.scene = False
        self.loss = 0
        self.sent = []

    def monotonic(self):
        return self.time

    def sleep(self, seconds):
        self.time += seconds

    def restart(self):
        self.start = self.time

    def get(self, path):
        if path == '/state':
            age = self.time-self.start
            if age < 1.5:
                raise ConnectionRefusedError()
            return {'profile': 'FireLamp Pro', 'chip': 'ESP32-S3', 'elf': 'deadbeef',
                    'fw': 'mock', 'engine_bri': 12, 'fps': 24, 'pwr': True, 'source': 'effect',
                    'uptime_s': int(age), 'heap_now': int(70000-self.time*self.loss),
                    'effect': int(self.time//30) % 3 if self.scene else self.effect}
        if path == '/catalog':
            return [{'id': x} for x in [2, 7, 11]]
        if path.startswith('/cmd?effect='):
            self.effect = int(path.split('=')[1])
            self.sent.append(self.effect)
            return {}
        if path == '/frame':
            return bytes([1, 1, 28, 0, 15]) if self.time >= 2 else b''
        raise AssertionError(path)


@patch.object(bench, 'HTTPConnection', side_effect=AssertionError('unexpected network'))
class Bench(unittest.TestCase):
    def test_day_read_only(self, _):
        lab = Lab()
        lab.scene = True
        result = bench.measure(lab.get, 86400, 10, endurance=True, clock=lab)
        self.assertEqual(result['seconds'], 86400)
        self.assertEqual(result['samples'], 8640)
        self.assertEqual(result["changes"], 2880)
        self.assertEqual(result['fps_median'], 24)
        self.assertFalse(lab.sent)

    def test_stalled_and_reboot(self, _):
        lab = Lab()
        with self.assertRaisesRegex(bench.Failure, 'Смена сцен'):
            bench.measure(lab.get, 86400, endurance=True, clock=lab)
        self.assertLess(lab.time, 140)
        lab = Lab()

        def unexpected(path):
            if lab.time >= 15:
                lab.start = 10
            return lab.get(path)

        with self.assertRaisesRegex(bench.Failure, 'сброс'):
            bench.measure(unexpected, clock=lab)

    def test_catalog_and_restore(self, _):
        lab = Lab()
        report = bench.measure(lab.get, 35, 5, cycle=True, clock=lab)
        self.assertEqual(report['effects'], 3)
        self.assertEqual(report['heap_delta_bytes'], {'2': 0, '7': 0, '11': 0})
        self.assertEqual(lab.sent, [7, 11, 2, 7, 11, 2, 7, 2])
        self.assertEqual(lab.effect, 2)

    def test_failed_limit(self, _):
        lab = Lab()
        with self.assertRaisesRegex(bench.Failure, 'Превышен'):
            bench.measure(lab.get, cycle=True, max_output=10, clock=lab)
        self.assertEqual(lab.sent, [])
        lab.loss = 80
        with self.assertRaisesRegex(bench.Failure, 'Потеря'):
            bench.measure(lab.get, cycle=True, max_loss=400, clock=lab)
        self.assertEqual(lab.effect, 2)

    def test_restart(self, _):
        lab = Lab()
        report = bench.reboot(lab.get, lab.restart, clock=lab)
        self.assertEqual(report['http_seconds'], 1.5)
        self.assertEqual(report['first_preview_seconds'], 2)
        self.assertEqual(lab.sent, [])
        with self.assertRaisesRegex(bench.Failure, 'Перезапуск'):
            bench.reboot(Lab().get, lambda: None, clock=lab, timeout=2)

    def test_serial(self, _):
        signals = []

        class FakeSerial:
            def __init__(self, **kw):
                pass

            def open(self):
                signals.append('open')

            def __setattr__(self, name, value):
                signals.append((name, value))

            def close(self):
                signals.append('close')

        module = SimpleNamespace(Serial=FakeSerial)
        ports = [SimpleNamespace(device='USB1', serial_number='001')]
        with self.assertRaises(bench.Failure):
            bench.usb_reset('USB1', '002', module, ports, signals.append)
        self.assertEqual(signals, [])
        bench.usb_reset('USB1', '001', module, ports, signals.append)
        self.assertEqual(signals, [('port', 'USB1'), ('dtr', False), ('rts', False), 'open',
                                   ('rts', True), .12, ('rts', False), 'close'])

    def test_input_boundaries(self, _):
        for bad in ('site', '127.0.0.1', '169.254.169.254', '10.0.0.2:8080', '172.32.1.2'):
            with self.assertRaises(ValueError):
                bench.address(bad)
        self.assertEqual(bench.address('192.168.4.1'), '192.168.4.1')
        with self.assertRaises(bench.Failure):
            bench.frame(bytes([1, 2, 3]))
        with self.assertRaises(bench.Failure):
            bench.decode(b'{"id":1,"id":2}')
        for n in [63, 127, 255, 511, 1023]:
            for ch in ['Ё', '☂', '🌅']:
                data = json.dumps('a'*(n-2)+ch, ensure_ascii=False).encode()
                self.assertTrue(bench.decode(data).endswith(ch))
                with self.assertRaises(UnicodeDecodeError):
                    bench.decode(data[:n])


if __name__ == '__main__':
    unittest.main()
