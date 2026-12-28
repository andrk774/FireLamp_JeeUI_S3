"""Offline test, no sockets and no Telegram messages."""
import argparse
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / 'extra'))
import bridge
import pixel_movie
import bridge_contract as contract


class Bridge(unittest.TestCase):
    def setUp(self):
        self.panels = root / 'doc/bridge-panels.json'
        self.rows = bridge.layout(json.loads(self.panels.read_text(encoding='utf8')))

    def test_catalog_match_offline_and_clock(self):
        def fixture(host, path):
            if path == '/catalog':
                return b'[{"id":7}]'
            return json.dumps(dict(effect=7,pwr=True,brtpct=50,width=16,height=16,
                                   sleep=0,clock_s=1800000000+int(host[-1])))
        snap = bridge.inventory(self.rows, fixture)
        self.assertEqual(snap['skew_s'], 1)
        plan = bridge.mirror(self.rows, snap, 1)
        self.assertEqual(plan['commands'][self.rows[1]['name']]['brtpct'], 5)
        snap['panels'][0]['ids'].append(9)
        with self.assertRaises(ValueError):
            bridge.mirror(self.rows, snap, 1)
        snap = bridge.inventory(self.rows, Mock(side_effect=TimeoutError()))
        self.assertEqual(snap['active'], [])
        with self.assertRaises(ValueError):
            bridge.mirror(self.rows, snap, 1)

    def test_protocols(self):
        rgb = b'\x01\x02\x03'*170+b'\xaa\xbb\xcc'
        a,b = list(bridge.artnet(rgb, 254, 33))
        self.assertEqual(a[:8], b'Art-Net\0')
        self.assertEqual(a[12],255)
        self.assertEqual(b[14:16],b'\x22\0')
        self.assertEqual(b[18:], b'\xaa\xbb\xcc\0')
        self.assertEqual(a[18:],rgb[:510])
        for ch in range(1,511):
            packets = list(bridge.artnet(rgb,0,0,ch))
            self.assertTrue(all(len(p)<=530 and len(p)%2==0 for p in packets))
            pos = 0
            for pkt in packets:
                n = min((513-ch)//3*3,len(rgb)-pos)
                self.assertEqual(pkt[17+ch:17+ch+n],rgb[pos:pos+n])
                pos+=n
                ch=1
            self.assertEqual(pos,len(rgb))

    def test_layout(self):
        self.rows[1]['leader']=True
        with self.assertRaises(ValueError):
            bridge.layout(self.rows)
        with self.assertRaises(ValueError):
            bridge.layout([dict(host='8.8.8.8',name='public')])
        self.assertEqual(bridge.diff(dict(x=1,y=3),dict(x=1,z=2)),dict(y=None,z=2))

    def test_panorama_pause(self):
        first, second=self.rows
        strip = dict(first,width=32)
        line = list(bridge.wave(strip, 15, 1))
        self.assertEqual(line[:16],list(bridge.wave(first, 15, 1))[:16])
        self.assertEqual(line[16:32],list(bridge.wave(second, 15, 1))[:16])
        sock=Mock()
        with tempfile.TemporaryDirectory() as tmp:
            pause=Path(tmp)/'pause'
            pause.write_text(second['name'],encoding='utf8')
            args=argparse.Namespace(fps=2,seconds=1,at=0,pause=pause,image=None,seed=2,mode='wave',
                                    artnet=None)
            with patch('bridge.time.sleep'):
                bridge.send_show(self.rows,args,sock)
        self.assertEqual(sock.sendto.call_count,2)
        for call in sock.sendto.call_args_list:
            self.assertEqual(call.args[1],(first['host'],4048))
            self.assertEqual(len(call.args[0]),16*16*3+10)

    def test_read_only_contract(self):
        state=dict(pwr=False,bright=20,brtscale=100,engine_bri=51,effect=7)
        catalog=[dict(id=7,name='Test',favorite=False)]
        info=dict(ver='0.14.0',fxcount=1,palcount=1)
        meta=dict(compat='0.14.0',segments=2,writes=['on','bri','seg.fx','rev'])
        wled=dict(on=False,bri=51,rev=2,seg=[dict(id=0,fx=0,col=[[255,35,0]])])
        short=dict(state=wled,info=info)
        full=dict(short,effects=['Test'],palettes=['Gold'])
        pages=dict(zip(contract.PATHS,(state,catalog,meta,wled,full['effects'],full['palettes'],info,short,full)))
        fetch=Mock(side_effect=lambda ip,path:json.dumps(pages[path]))
        self.assertEqual(contract.collect('192.168.0.2',fetch)['paths'],9)
        self.assertEqual([call.args[1] for call in fetch.call_args_list],list(contract.PATHS))
        catalog.append(catalog[0])
        with self.assertRaisesRegex(ValueError,'catalog id'):
            contract.verify(pages)
        catalog.pop()
        wled['seg'].append(dict(id=1,fx=2,col=[[0,0,255]]))
        self.assertEqual(contract.verify(pages)['segments'],2)
        wled['seg'][1]['col'][0][0]=-1
        with self.assertRaisesRegex(ValueError,'WLED RGB'):
            contract.verify(pages)

    def test_group_bands(self):
        import band_display
        send=Mock()
        good=json.dumps([255]*16).encode()
        for raw in [b'{}',b'null',b'[0]',b'x'*129,b'[256,'+b'0,'*14+b'0]',json.dumps([True]*16).encode()]:
            self.assertFalse(band_display.receive(raw,False,self.rows,send))
        self.assertFalse(band_display.receive(good,True,self.rows,send))
        send.assert_not_called()
        self.assertTrue(band_display.receive(good,False,self.rows,send))
        packet,address=send.call_args.args
        self.assertEqual(address,(self.rows[1]['host'],4048))
        self.assertEqual(len(packet),16*16*3+10)
        self.assertEqual(max(packet[10:]),255*self.rows[1]['gain']//100)
        self.assertEqual(band_display.frame(self.rows[1],[0]*16),bytes(768))

    def test_timed_group(self):
        sent=Mock()
        t=[1000.0]
        def sleep(delay):
            t[0]+=delay
        commands={row['name']:dict(off=1) for row in self.rows}
        bridge.timed_dispatch(self.rows,commands,1007.125,lambda:t[0],sleep,sent)
        self.assertEqual(len(self.rows),sent.call_count)
        self.assertAlmostEqual(t[0],1007.125)
        self.assertTrue(all(c.args[1]=='/cmd?off=1' for c in sent.call_args_list))
        with self.assertRaises(ValueError):
            bridge.timed_dispatch(self.rows,commands,999,lambda:t[0],sleep,sent)
        with self.assertRaises(TimeoutError):
            bridge.timed_dispatch(self.rows,commands,1011,lambda:t[0],lambda x:sleep(x+9),sent)
        self.assertEqual(len(self.rows),sent.call_count)

    def test_clip(self):
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/'rgb.565'
            with patch.object(sys,'argv',['bridge',str(self.panels),'clip','--clip',str(out)]):
                bridge.main()
            self.assertEqual(pixel_movie.inspect(out.read_bytes(),'565'),(16,16,30,512))


if __name__=='__main__':
    unittest.main()
