"""In-memory UDP fixtures only. Fail immediately on socket creation or DNS."""
from io import BytesIO
import json
from pathlib import Path
import socket
from types import SimpleNamespace
import struct
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pixel_relay as relay
from stream_packets import ACN, DDP, Receiver, budget, newer, wire_first
from bridge import artnet
from pixel_movie import packets


def fragment(offset, pixels, seq=0, final=False, tag=b''):
    flags = 0x40 | int(final) | (16 if tag else 0)
    return DDP.pack(flags, seq, 11, 1, offset*3, len(pixels))+tag+pixels


def acn(data=None, seq=0, universe=1, sync=0, flags=0, priority=100, cid=1):
    """Standard data PDU or extended synchronization PDU."""
    b = bytearray(49 if data is None else 126+len(data))
    b[:16] = ACN
    b[22:38] = bytes([cid])*16
    for i in (16, 38):
        struct.pack_into('>H', b, i, 0x7000+len(b)-i)
    if data is None:
        b[21] = 8
        b[43] = 1
        struct.pack_into('>BH', b, 44, seq, sync)
    else:
        b[21] = 4
        b[43] = 2
        struct.pack_into('>BHBBHH', b, 108, priority, sync, seq, flags, universe, 0x7000+len(b)-115)
        b[117:123] = b'\2\xa1\0\0\0\1'
        struct.pack_into('>H', b, 123, len(data)+1)
        b[126:] = data
    return bytes(b)


def config(protocol='ddp', pixels=3, **options):
    return dict(dict(protocol=protocol, pixels=pixels, sources=1, queue=0, push='strict',
                     first=wire_first(protocol, None), art_sync=False, wait_ms=120, merge='priority'), **options)


@patch.object(socket, 'socket', side_effect=AssertionError('unexpected network'))
@patch.object(socket, 'getaddrinfo', side_effect=AssertionError('unexpected DNS'))
class PixelRelay(unittest.TestCase):
    def setUp(self):
        self.frames = []

    def sink(self, t, image):
        self.frames.append((t, image))

    def test_ddp_holes_and_conflicts(self, *_):
        r = relay.Relay(config(), self.sink)
        r.packet(0, 0, fragment(0, b'111', 12))
        r.packet(2, 0, fragment(2, b'333', 14, True))
        self.assertFalse(self.frames)
        r.packet(4, 0, fragment(0, b'111222', 15))
        r.packet(9, 0, fragment(1, b'xxx333', 1, True))
        self.assertFalse(self.frames)
        self.assertEqual(list(r.receivers[0].conflicts), [[1, 1]])
        r.packet(10, 0, fragment(0, b'111222', 2))
        r.packet(11, 0, fragment(1, b'wrong!', 1, True))
        r.packet(12, 0, fragment(1, b'222333', 3, True))
        self.assertEqual(self.frames, [(12, b'111222333')])
        stats = r.finish()['sources'][0]['counters']
        self.assertEqual(stats['stale'], 1)
        self.assertEqual(stats['gaps'], 1)

    def test_timecode_and_push(self, *_):
        for push, expected in [('auto',120000),('strict',None),('complete',0)]:
            self.frames.clear()
            r = relay.Relay(config(push=push), self.sink)
            r.packet(0, 0, fragment(0, b'123456789', tag=b'time'))
            r.advance(120001)
            self.assertEqual(self.frames, [] if expected is None else [(expected,b'123456789')])
        self.frames.clear()
        r = relay.Relay(config(push='auto'), self.sink)
        r.packet(0, 0, fragment(0, b'111', tag=b'0001'))
        r.packet(1, 0, fragment(1, b'222333', final=True, tag=b'0002'))
        r.advance(120000)
        self.assertFalse(self.frames)
        r.packet(130000, 0, fragment(0, b'111222333'))
        r.packet(160000, 0, fragment(0, b'444555666'))
        self.assertEqual(self.frames, [(160000,b'111222333')])

    def test_rollover_and_bounds(self, *_):
        for modulus, old, seq in [(15,15,1),(255,255,1),(256,255,0)]:
            self.assertTrue(newer(seq, old, modulus))
            self.assertFalse(newer(old, seq, modulus))
            self.assertFalse(newer(seq, seq, modulus))
        self.assertEqual(wire_first('sacn',0,'zero'),1)
        self.assertEqual(wire_first('artnet',1,'one'),0)
        with self.assertRaises(ValueError):
            Receiver('sacn',171,None,first=63999)
        with self.assertRaises(ValueError):
            Receiver('artnet',171,None,first=32767)
        for protocol in ('ddp','sacn','artnet'):
            r = relay.Relay(config(protocol), self.sink)
            for i in range(260):
                r.packet(i,0,b'X'*(i+1))
            self.assertEqual(r.receivers[0].stats['malformed'],260)
        self.assertFalse(self.frames)

    def test_sacn_sync(self, *_):
        data = bytes([80,30,10])*171
        r = relay.Relay(config('sacn',171), self.sink)
        r.packet(0,0,acn(data[:510],12,1,13))
        r.packet(1000,0,acn(data[510:],87,2,13))
        r.packet(2000,0,acn(sync=12))
        r.packet(3000,0,acn(sync=13,cid=4))
        self.assertFalse(self.frames)
        r.packet(4000,0,acn(sync=13))
        self.assertEqual(self.frames,[(4000,data)])
        r.packet(5000,0,acn(data[:510],13,1,13))
        r.packet(6000,0,acn(sync=13,seq=1))
        self.assertEqual(len(self.frames),1)

    def test_sacn_sync_replay_without_pending_frame(self, *_):
        r = relay.Relay(config('sacn', 171), self.sink)
        def image(at, seq, address):
            data = bytes([seq])*513
            r.packet(at, 0, acn(data[:510], seq, 1, address))
            r.packet(at+1, 0, acn(data[510:], seq, 2, address))
        # A sync-only tick can precede the first levels. Its duplicate must
        # not release newly buffered levels, including at sequence rollover.
        r.packet(0, 0, acn(sync=13, seq=255))
        image(1, 1, 13)
        r.packet(3, 0, acn(sync=13, seq=255))
        self.assertFalse(self.frames)
        r.packet(4, 0, acn(sync=13, seq=0))
        r.packet(5, 0, acn(sync=13, seq=1))
        image(6, 2, 13)
        r.packet(8, 0, acn(sync=13, seq=1))
        self.assertEqual(self.frames, [(4, bytes([1])*513)])
        r.packet(9, 0, acn(sync=13, seq=2))
        self.assertEqual(self.frames[-1], (9, bytes([2])*513))
        image(10, 3, 14)
        r.packet(12, 0, acn(sync=14, seq=2))
        self.assertEqual(self.frames[-1], (12, bytes([3])*513))

    def test_sacn_idle_sync_is_scoped_to_source(self, *_):
        r = relay.Relay(config('sacn', 1), self.sink)
        r.packet(0, 0, acn(sync=12, seq=50, cid=2))
        r.packet(1, 0, acn(b'ABC', sync=12))
        r.packet(2, 0, acn(sync=12, seq=50))
        r.packet(800000, 0, acn(b'DEF', sync=12))
        r.packet(800001, 0, acn(sync=12, seq=50))
        self.assertEqual(self.frames, [(2, b'ABC'), (800001, b'DEF')])

    def test_sacn_sync_priorities_per_universe(self, *_):
        a, b = b'A'*513, b'B'*513
        for policy, expected in [('priority', b), ('pap', b[:510]+a[510:])]:
            self.frames.clear()
            r = relay.Relay(config('sacn', 171, sources=2, merge=policy), self.sink)
            r.packet(0, 0, acn(a[:510], 1, 1, 13, priority=80))
            r.packet(1, 0, acn(a[510:], 4, 2, 13, priority=120))
            self.assertFalse(self.frames)
            r.packet(2, 0, acn(sync=13))
            self.assertEqual(self.frames, [(2, a)])
            # Pending partial data must not change the last complete frame's weights.
            r.packet(3, 0, acn(a[:510], 2, 1, 13, priority=150))
            r.packet(4, 1, acn(b[:510], 3, 1))
            r.packet(5, 1, acn(b[510:], 3, 2))
            self.assertEqual(self.frames[-1], (5, expected))

    def test_preview_priority_termination(self, *_):
        r = relay.Relay(config('sacn',sources=2), self.sink)
        a,b = b'111222333',b'444555666'
        r.packet(0,0,acn(a,flags=128))
        self.assertFalse(self.frames)
        r.packet(1,1,acn(b,priority=90,cid=2))
        r.packet(2,0,acn(a,priority=110))
        r.packet(3,1,acn(b,seq=1,priority=90,cid=2))
        r.packet(4,0,acn(a,seq=1,flags=64))
        self.assertEqual(self.frames,[(1,b),(2,a),(4,b)])

    def test_channel_priorities(self, *_):
        def pap(levels, seq=1):
            data=bytearray(acn(bytes(levels),seq))
            data[125]=0xdd
            return bytes(data)
        r=relay.Relay(config('sacn',1,sources=2,merge='pap'),self.sink)
        r.packet(0,0,pap([180,20,0]))
        r.packet(1,1,pap([100,20,0]))
        r.packet(2,0,acn(bytes([8,42,200])))
        r.packet(3,1,acn(bytes([100,88,30])))
        self.assertEqual(self.frames[-1],(3,bytes([8,88,0])))
        r.packet(4,1,pap([250,0,0],2))
        self.assertEqual(r.receivers[1].stats['malformed'],1)
        r.packet(5,1,acn(bytes([1,18,0]),seq=1))
        self.assertEqual(self.frames[-1],(5,bytes([8,42,0])))

    def test_missing_art_universe(self, *_):
        r=relay.Relay(config('artnet',171),self.sink)
        left=list(artnet(b'a'*513,0))
        right=list(artnet(b'b'*513,1))
        r.packet(0,0,left[0])
        r.packet(1,0,right[1])
        self.assertFalse(self.frames)
        r.packet(2,0,right[0])
        self.assertEqual(self.frames,[(2,b'b'*513)])

    def test_art_sync_htp(self, *_):
        a,b = bytes([40,90,0])*171,bytes([80,0,120])*171
        r = relay.Relay(config('artnet',171,art_sync=True,sources=2,merge='htp'),self.sink)
        for k,data in enumerate([a,b]):
            for packet in artnet(data,1):
                r.packet(k, k, packet)
        self.assertFalse(self.frames)
        for k in [0,1]:
            r.packet(5+k,k,b'Art-Net\0\0\x52\0\x0e\0\0')
        self.assertEqual(self.frames,[(5,a),(6,bytes([80,90,120])*171)])

    def test_jitter_and_percentiles(self, *_):
        jitter = relay.Jitter(2)
        t=0
        for delta in [32000,31000,32000,33000,98000,1000]:
            t+=delta
            self.assertLessEqual(jitter.delay(t),200000)
        self.assertEqual(jitter.peak,2)
        for _ in range(20):
            t+=32000
            delay=jitter.delay(t)
        self.assertEqual(delay,0)
        r=relay.Relay(config(),self.sink)
        for i in range(20):
            r.packet(125000*i,0,fragment(0,b'111'))
            r.packet(125000*i+1000*(i+1),0,fragment(1,b'222333',final=True))
        self.assertEqual(r.finish()['sources'][0]['assembly'],dict(samples=20,median_ms=10.5,p95_ms=19))

    def test_budget_and_packet_sizes(self, *_):
        rgb=bytes(range(256))*12
        profiles=budget(1024,30,1500,[1440,1500])
        for plan,generated in [(profiles[0],artnet(rgb,1)),(profiles[2],packets(rgb))]:
            ip=[len(packet)+28 for packet in generated]
            self.assertEqual(plan['ipv4_bytes'],sum(ip))
            self.assertEqual(plan['wire_bps'],sum(max(64,n+18)+20 for n in ip)*8*30)
        self.assertFalse(profiles[3]['fits_mtu'])
        self.assertIsNone(profiles[3]['wire_bps'])
        with self.assertRaises(ValueError):
            relay.payload_size(1200,1440)
        out=list(relay.outgoing(rgb,relay.payload_size(1200,None),100))
        self.assertTrue(all(len(p)+28<=1200 for p in out))
        self.assertEqual(b''.join(p[10:] for p in out),rgb)
        self.assertEqual(next(relay.outgoing(bytes([100])*3,1440,10))[10:],bytes([10])*3)

    def test_capture_replay_and_fade(self, *_):
        file=BytesIO()
        relay.header(file,config())
        for t in [1800,33123,70300]:
            relay.record(file,t,0,fragment(0,b'zzzzzzzzz',final=True))
        scene=b'AAAAAAAAA'
        one=relay.replay(BytesIO(file.getvalue()),self.sink,scene)
        again=[]
        two=relay.replay(BytesIO(file.getvalue()),lambda *args:again.append(args),scene)
        self.assertEqual(one,two)
        self.assertEqual(self.frames,again)
        self.assertEqual([t for t,_ in self.frames[:3]],[1800,33123,70300])
        self.assertEqual(self.frames[-1],(1170300,scene))
        self.assertTrue(all(min(data)>=65 for _,data in self.frames))
        self.assertEqual(len(self.frames),13)
        for damaged in [b'bad',file.getvalue()[:-1],file.getvalue()+b'Z']:
            with self.assertRaises(ValueError):
                relay.replay(BytesIO(damaged),self.sink)
        relay.record(file,111,0,b'time')
        with self.assertRaises(ValueError):
            relay.replay(BytesIO(file.getvalue()),self.sink)

    def test_art_poll_output_pages(self, *_):
        poll=b'Art-Net\0\0\x20\0\x0e\0\0'
        replies=list(relay.poll_replies(poll,'192.168.1.20',15,2,True))
        self.assertEqual(len(replies),2)
        for i, packet in enumerate(replies):
            self.assertEqual(len(packet),239)
            self.assertEqual(packet[:10],b'Art-Net\0\0\x21')
            self.assertEqual(packet[10:14],bytes([192,168,1,20]))
            self.assertEqual(packet[173:175],bytes([1,128]))
            self.assertEqual(packet[182],128)
            self.assertEqual((packet[18]<<8)+(packet[19]<<4)+packet[190],15+i)
            self.assertIn(b'15..16',packet)
        self.assertFalse(list(relay.poll_replies(poll[:8],'192.168.1.20',0,1,False)))

    def test_wire_and_preflight(self, *_):
        state=dict(profile='FireLamp Pro',chip='ESP32-S3',pwr=True,width=2,height=1,heap_now=40000)
        def fetch(path):
            if path=='/state':
                return json.dumps(state)
            return bytes([2,1])+self.frames[-1][10:] if self.frames else b''
        result=relay.wired_probe(fetch,self.frames.append,lambda t:None)
        self.assertEqual(result['marker_frames'],3)
        self.assertFalse(result['w5500_identified_by_software'])
        state['stream']=True
        with self.assertRaises(ValueError):
            relay.wired_probe(fetch,self.frames.append,lambda t:None)
        self.assertEqual(len(self.frames),3)
        state['stream']=False
        def assets(host,path,**kwargs):
            if path=='/state':
                return fetch(path)
            return b'let x = 1' if host.endswith('1') else b'<html>missing</html>'
        result=relay.preflight(['192.168.1.1','192.168.1.2'],2,['motion.js'],32768,assets)
        self.assertTrue(result[0]['ready'])
        self.assertFalse(result[1]['ready'])
        self.assertEqual(result[1]['missing'],['motion.js'])
        self.assertFalse(relay.preflight(['192.168.1.1'],2,[],48000,assets)[0]['ready'])
        with patch.object(sys,'argv',['relay','wired-check','--host','192.168.1.1','--ethernet','eth0']):
            self.assertFalse(relay.main(relay.arguments())['network'])
            with self.assertRaises(ValueError):
                relay.main(SimpleNamespace(
                    mode='wired-check',apply=True,confirm_isolated_w5500=False))

    def test_group_clock_and_refresh(self, *_):
        pairs=[[i*900000000,i*900045000] for i in range(5)]
        factor=relay.clock_factor(pairs)
        self.assertLess(abs(round(pairs[-1][1]*factor)-3600000000),2)
        self.assertEqual(relay.cadence([60,30,90]),30)
        self.assertEqual(relay.cadence([24,30]),6)
        with self.assertRaises(ValueError):
            relay.clock_factor([[0,0]]*4)
        r=relay.Relay(config(rate=30),self.sink)
        for t in (0,12000,18000,33000,40000,55000):
            r.packet(t,0,fragment(0,bytes([t//1000])*9,final=True))
        r.finish()
        self.assertEqual(self.frames,[(33334,bytes([33])*9),(66667,bytes([55])*9)])

    def test_scheduled_handover(self, *_):
        r=relay.Relay(config(sources=2,switch_ms=90),self.sink)
        r.packet(0,0,fragment(0,b'aaaaaaaaa',final=True))
        r.packet(85000,1,fragment(0,b'bbbbbbbbb',final=True))
        r.packet(92000,1,fragment(0,b'ccc'))
        r.packet(93000,0,fragment(0,b'ddddddddd',final=True))
        r.packet(99000,1,fragment(1,b'cccccc',final=True))
        r.packet(100000,0,fragment(0,b'eeeeeeeee',final=True))
        self.assertTrue(r.finish()['switched'])
        self.assertEqual(self.frames,[(0,b'aaaaaaaaa'),(93000,b'ddddddddd'),(99000,b'ccccccccc')])

    def test_plan_no_network(self, *_):
        with patch.object(sys,'argv',['pixel_relay','listen','--bind','192.168.1.2','--source','192.168.1.3']):
            self.assertFalse(relay.main(relay.arguments())['network'])
        for invalid in ['0.0.0.0','192.168.1.255','8.8.8.8','localhost']:
            with self.assertRaises(ValueError):
                relay.single(invalid)


if __name__ == '__main__':
    unittest.main()
