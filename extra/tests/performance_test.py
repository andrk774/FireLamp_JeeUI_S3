"""Synthetic, offline traces and strict fixture for the read-only sampler."""
import io
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import performance as perf


class RowReader(io.BytesIO):
    def read(self, n=-1):
        assert 1 <= n <= 510
        return super().read(n)


class DiagnosticTests(unittest.TestCase):
    def test_sample(self):
        rows = []
        def get(path):
            rows.append(path)
            if path == '/api/gear':
                return dict(hub=False, dmaFree=100, dmaBlock=66)
            self.assertEqual(path, '/state')
            return dict(profile='FireLamp Pro', chip='ESP32-S3', elf='alpha',
                        uptime_s=100, effect=3, engine_bri=15, heap_now=300, fps=21,
                        pwr=True, hub75=False, source='effect', width=24, height=8,
                        frameSamples=64, frameEffect=3, frameP95Us=9800, heap_block=240,
                        loopStack=42, httpStack=62, taskStacks={'5': 100-len(rows)})
        def sample(reader=get, ir=5):
            return perf.sample(reader, 'warm', 2, 3, wait=lambda _: None, ir_task=ir)
        before = sample()
        self.assertEqual(rows, ['/state', '/api/gear']*2)
        self.assertEqual(before['tasks']['5'], dict(minStack=97, seen=2))
        self.assertEqual(before['irMinStack'], 97)
        self.assertEqual(before['dmaPairs'][1]['gapBytes'], 34)
        after = sample()
        after['build'] = 'beta'
        after['metrics'].update(medianFps=30, minHeap=180)
        delta = perf.compare(before, after)['delta']
        self.assertEqual((delta['medianFps'], delta['minHeap']), (9, -120))
        after['scenario']['width'] = 32
        with self.assertRaises(ValueError):
            perf.compare(before, after)
        with self.assertRaises(perf.bench.Failure):
            sample(ir=7)
        with self.assertRaises(perf.bench.Failure):
            sample(lambda path: dict(get(path), stream=True))
        with self.assertRaises(perf.bench.Failure):
            sample(lambda path: dict(get(path), engine_bri=len(rows)))
        with self.assertRaises(ValueError):
            perf.bench.address('8.8.8.8')

    def test_trace(self):
        normal = perf.deadlines(['16', '17', '15', '16'], 17)
        slower = perf.deadlines(['16', '18', '19', '17'], 17)
        self.assertEqual(normal['latePercent'], 0)
        self.assertEqual(slower['latePercent'], 50)
        self.assertEqual(slower['longestLateRun'], 2)
        for bad in (['-1'], ['nan'], []):
            with self.assertRaises(ValueError):
                perf.deadlines(bad, 100)

    def test_clips(self):
        src = bytes([255, 2, 2]) + b'\x00\x00\xff\xff'*510
        out = io.BytesIO()
        stats = perf.palette(RowReader(src), '565', out)
        self.assertEqual(stats['uniqueColors'], 2)
        self.assertEqual(stats['indexedBytes'], 5+6+1020)
        self.assertEqual(stats['reduced']['maxChannelError'], 0)
        self.assertEqual(out.getvalue(), src[:3] + bytes([0, 255])*510)
        reduced = perf.palette(RowReader(out.getvalue()), '332')
        self.assertLess(reduced['savedBytes'], 0)
        src = bytes([129, 2, 1]) + b''.join(n.to_bytes(2, 'big') for n in range(258))
        stats = perf.palette(RowReader(src), '565')
        self.assertIsNone(stats['indexedBytes'])
        self.assertGreater(stats['reduced']['meanChannelError'], 0)
        for bad in (src[:-1], src+b'x', b'', bytes([0, 2, 1])):
            with self.assertRaises(ValueError):
                perf.palette(RowReader(bad), '565')


if __name__ == '__main__':
    unittest.main()
