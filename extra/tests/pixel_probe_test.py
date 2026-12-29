"""Synthetic light measurements and serial devices only."""
import json
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch
import zipfile

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import pixel_probe as probe

FULL = [0,0,1,1]


def video(addr, dots=False):
    dark = np.zeros((180,320,3),np.uint8)
    dark[120:126,20:29,1] = 20  # stationary reflection
    for _ in range(5):
        yield dark
    for i in addr:
        bright = dark.copy()
        if dots:
            x,y = i
            bright[y:y+6,x:x+6,1] = 85
        else:
            y=10+20*i
            bright[y:y+8,10:300,1] = 85
        for _ in range(4):
            yield bright
        for _ in range(3):
            yield dark


class Serial:
    def __init__(self,fail=False):
        self.trace=[]
        self.fail=fail

    def write(self,cmd):
        self.trace.append(cmd)

    def readline(self):
        return {b'IDENTIFY':b'PIXELDECK ready 1', b'PAIR':b'pair ready',
                b'LIMIT':b'' if self.fail else b'lease accepted'}[self.trace[-1].split()[0]]


class ProbeTest(unittest.TestCase):
    def setUp(self):
        for target in ('socket.socket','socket.getaddrinfo'):
            block = patch(target,side_effect=AssertionError('Unexpected network'))
            block.start()
            self.addCleanup(block.stop)

    def test_same_dots(self):
        target = [(140,80),(250,125),(100,120),(75,40)]
        record = probe.register(video(target,True),'dots',[4,1],FULL)
        self.assertAlmostEqual(record['points'][0][0],143/320,places=5)
        result = probe.register(video(target,True),'dots',[4,1],FULL,prior=record)
        self.assertTrue(result['same_order'])
        other = probe.register(video(target[::-1],True),'dots',[4,1],FULL,prior=record)
        self.assertFalse(other['same_order'])

    def test_bad_data(self):
        for coords in [[(40,80)],[(40,80),(40,80)]]:
            with self.assertRaises(ValueError):
                probe.register(video(coords,True),'dots',[2,1],FULL)
        with self.assertRaises(ValueError):
            probe.register(video([0,1,2,3]),'rows',[16,4],FULL,threshold=100)
        with self.assertRaises(ValueError):
            probe.dimensions('dots',[512,512])
        with self.assertRaises(ValueError):
            probe.locate(np.ones((180,320,3),np.float32)*150,np.zeros((180,320,3)),False,10)

    def test_hub_permutation(self):
        layout = [0,2,4,6,1,3,5,7]
        record = probe.register(video(layout),'rows',[64,8],FULL)
        self.assertFalse(record['ascending'])
        self.assertEqual(record['top_to_bottom'],[0,4,1,5,2,6,3,7])
        rows = probe.schedule('rows',[64,8],15,record)
        actual = []
        for index, content, seconds in rows:
            if index is None:
                self.assertFalse(any(content))
                continue
            self.assertEqual([i for i,b in enumerate(content) if b],list(range(index*192+1,index*192+192,3)))
            actual.append(layout[index])
        fixed = probe.register(video(actual),'rows',[64,8],FULL)
        self.assertTrue(fixed['ascending'])
        record['top_to_bottom'][0]=6
        with self.assertRaises(ValueError):
            list(probe.schedule('rows',[64,8],15,record))

    def test_split_packets(self):
        rows = list(probe.schedule('rows',[64,32],12))
        seq = 0
        for (_,data,_), (_,pieces,_) in zip(rows,probe.datagrams(rows)):
            self.assertEqual(len(pieces),5)
            self.assertEqual(data,b''.join(p[10:] for p in pieces))
            for i,p in enumerate(pieces):
                seq=seq%15+1
                self.assertEqual(p[1],seq)
                self.assertEqual(int.from_bytes(p[4:8],'big'),1440*i)
                self.assertEqual(p[0]&1,int(i==4))
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/'demo.zip'
            probe.export(rows,dest)
            with zipfile.ZipFile(dest) as archive:
                self.assertEqual(len(json.loads(archive.read('timeline.json'))),66)
                self.assertIsNone(archive.testzip())

    def test_budget(self):
        self.assertEqual(probe.shares(180,110),(110,70))
        for pair in [(100,70),(250,120),(240,140)]:
            with self.assertRaises(ValueError):
                probe.shares(*pair)
        ports=[Serial(),Serial()]
        probe.drive(ports,(95,100),1,lambda _:None)
        self.assertEqual(ports[0].trace,[b'IDENTIFY\n',b'PAIR\n']+[b'LIMIT 95\n']*3+[b'STOP\n'])
        self.assertEqual(ports[1].trace.count(b'LIMIT 100\n'),3)

    def test_loss_stops_both(self):
        ports=[Serial(),Serial(True)]
        with self.assertRaises(RuntimeError):
            probe.drive(ports,(80,110),1,lambda _:None)
        for port in ports:
            self.assertEqual(port.trace[-1], b'STOP\n')


if __name__=='__main__':
    unittest.main()
