"""Synthetic recordings only. Real network I/O fails the test."""
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import tv_bench as tv

BOX = [.125, .2, .875, .8]
WHOLE = [0, 0, 1, 1]
SCREEN = [0, 0, .5, 1]
WALL = [.5, 0, 1, 1]
STATUS = {'video': {'fps': 20, 'lost': 0, 'protocol':'DDP', 'receiving':True}}


def rectangle(dx=0, dy=0):
    a = np.full((180,320,3), 7, dtype=np.uint8)
    a[36+dy:144+dy,40+dx:280+dx] = 160
    return a


def delay(n, count=100):
    for k in range(count):
        frame = np.zeros((180,320,3), np.uint8)
        frame[:, :160] = 160*((k//12)%2)
        frame[:, 160:] = 40*((max(0, k-n)//12)%2)
        yield frame


def strip(value):
    data = np.repeat(np.array(tv.code(value), dtype=np.uint8)*80, 20)
    return np.broadcast_to(data[None,:,None], (180,320,3)).copy()


def fake_state(host, path):
    return json.dumps(dict(profile='FireLamp Pro', pwr=True, width=16, height=16,
                           video=dict(blocked=False, **STATUS['video']))).encode()


class TestTV(unittest.TestCase):
    def setUp(self):
        for target in ('socket.socket', 'socket.getaddrinfo'):
            blocker = patch(target, side_effect=AssertionError('Unexpected network'))
            blocker.start()
            self.addCleanup(blocker.stop)
        folder = tempfile.TemporaryDirectory()
        self.root = Path(folder.name)
        self.addCleanup(folder.cleanup)

    def test_camera_shift(self):
        ref = tv.calibrate([rectangle()]*3, BOX)
        seq = [rectangle(), rectangle(16), rectangle()]*2
        self.assertEqual(tv.drift(seq,ref)['status'], 'stable')
        report = tv.drift(seq+[rectangle(12,6)]*5, ref)
        self.assertEqual(report['status'], 'recalibrate')
        self.assertEqual(report['first_shifted_frame'], 7)
        self.assertEqual(tv.drift([rectangle()*0]*4, ref)['status'], 'insufficient')
        with self.assertRaises(ValueError):
            tv.calibrate([rectangle(), rectangle(18), rectangle()], BOX)

    def test_saved_reference_and_folder(self):
        ref = self.root/'bounds.json'
        for i in (2, 3, 1):
            Image.fromarray(rectangle()).save(self.root/f'{i}.png')
        args = ['tv', 'calibrate', str(self.root), '--save', str(ref), '--screen', *map(str,BOX)]
        with redirect_stdout(io.StringIO()), patch.object(sys, 'argv', args):
            tv.main()
        self.assertEqual(tv.drift(tv.frames(self.root, 5), tv.data(ref))['status'], 'stable')

    def test_latency(self):
        r = tv.latency(delay(5), SCREEN, WALL, 100, 80)
        self.assertEqual(r['median_ms'], 50)
        self.assertEqual(len(r['samples_ms']), 7)
        self.assertEqual(r['unmatched'], 1)
        self.assertEqual(tv.latency(delay(0), SCREEN, WALL, 100, 90)['median_ms'], 0)
        for seq, box in [(delay(5), SCREEN), (delay(5), WALL), ([rectangle()]*50, WALL)]:
            with self.assertRaises(ValueError):
                tv.latency(seq, SCREEN, box, 100, 35)

    @unittest.skipUnless(shutil.which('ffmpeg'), 'Optional ffmpeg not installed')
    def test_recorded_video(self):
        video = self.root/'fixture.mp4'
        subprocess.run(['ffmpeg','-loglevel','error','-f','rawvideo','-pixel_format','rgb24',
                        '-video_size','320x180','-framerate','100','-i','pipe:0','-threads','1',
                        '-c:v','mpeg4',str(video)], check=True,
                       input=b''.join(frame.tobytes() for frame in delay(3)))
        r = tv.latency(tv.frames(video, 1000), SCREEN, WALL, 100, 100)
        self.assertEqual(r['median_ms'], 30)
        self.assertEqual(len(list(tv.frames(video, 5))), 5)

    def test_missing_held_and_unknown(self):
        seq = [strip(index) for index in (1,2,2,4,5,6) for _ in range(5)]
        r = tv.compare(seq, WHOLE, 100, 20, STATUS)
        self.assertEqual(r['held'], [{'code':2, 'extra_periods':1}])
        self.assertEqual(r['missed_codes'], [3])
        self.assertEqual(r['visible_fps'], 16)
        self.assertEqual(r['delta_fps'], -4)
        seq[14][:] = 0
        r = tv.compare(seq, WHOLE, 100, 20, STATUS)
        self.assertEqual(r['ambiguous_gaps'], [3])
        self.assertEqual(r['missed_codes'], [])
        self.assertEqual(r['invalid_samples'], 1)
        with self.assertRaises(ValueError):
            tv.compare(seq, WHOLE, 40, 20, STATUS)
        with self.assertRaises(ValueError):
            tv.compare(seq, WHOLE, 100, 20, {'fps':20})

    def test_pattern_roundtrip(self):
        for point, rgb in tv.sequence_codes(15, 32, 3, 18):
            data = np.frombuffer(rgb[0], np.uint8).reshape(3,32,3)
            frame = np.repeat(data, 10, axis=1)
            self.assertEqual(tv.decode(frame, WHOLE), point['code'])
        damaged = strip(1001)
        self.assertEqual(tv.decode(damaged, WHOLE), 1001)
        damaged[:,40:60] = 80-damaged[:,40:60]
        self.assertIsNone(tv.decode(damaged, WHOLE))

    def test_corners(self):
        points = tv.perimeter([8,3,8,3], 'BR', True)
        rows = list(tv.chase(points, 18))
        self.assertEqual([(m['led'],m['corner']) for m,_ in rows if m['corner']],
                         [(1,'BR'),(4,'TR'),(12,'TL'),(15,'BL')])
        for i, (_,images) in enumerate(rows):
            self.assertEqual(len(images[0]), 66)
            self.assertEqual(sum(c>0 for c in images[0]), 2)
            self.assertEqual(images[0][3*i+1] > 0, True)
        with self.assertRaises(ValueError):
            tv.perimeter([481,1,1,1], 'BL', False)

    def test_ddp_archive(self):
        out = self.root/'guide.zip'
        rows = tv.chase(tv.perimeter([5,4,5,4],'TL',False), 12)
        summary = tv.archive(out, rows, 8)
        self.assertFalse(summary['sent'])
        with zipfile.ZipFile(out) as z:
            self.assertEqual(json.loads(z.read('manifest.json'))['samples'][5]['corner'],'TR')
            self.assertEqual(z.read('0000-0.ddp')[:4], b'\x41\x01\x0b\x01')
            self.assertEqual(z.read('0000-0.ddp')[10:13],bytes([12,6,0]))
            self.assertEqual(z.read('0014-0.ddp')[1], 15)
            self.assertEqual(z.read('0015-0.ddp')[1], 1)
            self.assertNotIn(b'http:',z.read('index.html'))
            self.assertIn('0000.png',z.namelist())
        with self.assertRaises(FileExistsError):
            tv.archive(out, [], 2)

    def test_split_and_wall(self):
        left = tv.wall_gains([[5]*3, [25,15,15],[45,25,25],[65,35,35]])
        gains = [left,np.ones(3)]
        img = np.full((180,320,3), [255,0,0], np.uint8)
        img[:,160:] = [0,0,255]
        a, b = next(tv.split([img],WHOLE,[10,7],gains,20))[1]
        self.assertEqual(a, bytes([10,0,0])*10)
        self.assertEqual(b, bytes([0,0,20])*7)
        self.assertEqual((np.array([60,30,30])*left).tolist(), [30,30,30])
        with self.assertRaises(ValueError):
            tv.wall_gains([[2]*3,[10]*3,[60]*3,[255]*3])

    def test_send_requires_explicit_hosts(self):
        hosts = ['192.168.10.1']
        for addresses in [[], hosts*2, ['192.168.0.255'], ['8.8.8.8']]:
            with self.assertRaises(ValueError):
                tv.test_targets(addresses, [(16,16)], fake_state)
        with self.assertRaises(ValueError):
            tv.test_targets(hosts, [(16,8)], fake_state)
        with patch('socket.socket') as fake_socket, patch('time.sleep'):
            samples = tv.sequence_codes(8,16,16,18)
            summary = tv.send(samples, [(16,16)], hosts, 20, True, fake_state, fake_socket)
            self.assertEqual(fake_socket.return_value.__enter__.return_value.sendto.call_count, 8)
            self.assertEqual(summary['video']['fps'],20)


if __name__ == '__main__':
    unittest.main()
