"""Bench tests for the optional PC/Pi clock and dual-ADC comparison."""
import json
from pathlib import Path
import sys
import unittest
import threading
from contextlib import closing
from http.client import HTTPConnection
from unittest.mock import patch
from types import SimpleNamespace

root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'extra'))
import balcony as b
import studio


class StudioServer(unittest.TestCase):
    def test_unicode_readings(self):
        signals=studio.Signals()
        for text in ['140 3 2 ППННЛВ', '117 пузырёк 3 2', '246 Дождь 12', '51 1 Удачи!']:
            self.assertTrue(signals.feed((text+'\r\n').encode()))
            self.assertEqual(json.loads(signals.snapshot())['raw'],text.split(' ',1)[1])
        saved=signals.snapshot()
        for bad in [b'40 \xff\n',b'40 1\x00\n',b'40 1\n40 2\n',b'40 1\r\r\n',
                    b'40 1\t1\n',b'40 <tag>\n',('51 '+'Я'*127+'\n').encode()]:
            self.assertFalse(signals.feed(bad))
            self.assertEqual(signals.snapshot(),saved)

    def test_signal_source(self):
        from io import BytesIO
        signals=studio.Signals()
        for bad in [b'0 1\n',b'.. 2 3\n',b'40 9',b'40 abc&\n',b'40 '+b'9'*260+b'\n']:
            self.assertFalse(signals.feed(bad))
        self.assertEqual(json.loads(signals.snapshot()),{})
        source=BytesIO(b'40 4\n'+b'x'*257+b'40 6\n17 2026-12-14 1 15\r\n')
        signals.read(source)
        self.assertEqual(json.loads(signals.snapshot()),dict(id=17,raw='2026-12-14 1 15',seq=2))
        with patch.object(studio.time,'monotonic',return_value=signals.time+5):
            self.assertEqual(json.loads(signals.snapshot()),{})
        with studio.Studio(None,0,0,3,None,signals) as s:
            self.assertEqual(s.deliver(b'1234'),403)
            self.assertIn(b'"signals": true',s.html)

    def test_serial_sketch(self):
        from tempfile import TemporaryDirectory
        import subprocess
        # Exercise the standalone sketch's logic through a pin/serial model.
        with TemporaryDirectory() as directory:
            folder=Path(directory)
            (folder/'Wire.h').write_text(r"""
#include <algorithm>
#include <iostream>
#include <stdint.h>
using std::min;
constexpr int LOW=0,INPUT_PULLUP=1,A0=14,A1=15;
int analogRead(int i){return i==A0?512:1023;}
int digitalRead(int i){return i!=3;}
void pinMode(int,int){}
uint32_t millis(){return 400;}
struct Port{
 void begin(int){}
 void println(){std::cout<<'\n';}
 void print(uint8_t b){std::cout<<int(b);}
 template<class T>void print(T t){std::cout<<t;}
} Serial;
struct I2C{
 int i=0;
 uint8_t data[7]={0,0x44,0x17,1,0x24,0x12,0x26};
 void begin(){}
 void beginTransmission(int){}
 void write(uint8_t){}
 int endTransmission(){return 0;}
 int requestFrom(uint8_t,uint8_t n){i=0;return n;}
 int read(){return data[i++];}
} Wire;
""")
            (folder/'mock.cpp').write_text('#include "StudioInput.ino"\nint main(){setup();loop();}\n')
            for id,output in [(40,'40 7'),(10,'10 1 0 1 1'),(17,'17 2026-12-24 1 15'),(108,'108 6 10')]:
                exe=folder/'sketch'
                subprocess.run(['g++','-std=c++11','-DSTUDIO_PROJECT='+str(id),
                                '-I',str(folder),'-I',str(root/'extra/StudioInput'),
                                str(folder/'mock.cpp'),'-o',str(exe)],check=True)
                self.assertEqual(subprocess.check_output([str(exe)],text=True).strip(),output)

    def test_loopback(self):
        calls=[]
        with studio.Studio('192.168.1.3',3,1,3,lambda data,target:calls.append((data,target))) as s:
            worker=threading.Thread(target=s.serve_forever,daemon=True)
            worker.start()
            try:
                def request(method='POST',url='/frame',body=bytes((3,1,248,0,7,224,0,31)),**headers):
                    origin={'Origin':'http://'+s.address,'X-Studio':s.key,'Content-Type':'application/octet-stream'}
                    with closing(HTTPConnection(s.address,timeout=2)) as conn:
                        conn.request(method,url,body,dict(origin,**headers))
                        response=conn.getresponse()
                        return response.status,response.read()
                status,html=request('GET','/',b'')
                self.assertEqual(status,200)
                self.assertIn(s.key.encode(),html)
                self.assertFalse(calls)
                self.assertEqual(request(Host='different.invalid')[0],403)
                self.assertEqual(request(Origin='null')[0],403)
                self.assertEqual(request(**{'X-Studio':'no'})[0],403)
                self.assertEqual(request(body=b'')[0],400)
                self.assertEqual(request(body=bytes(8))[0],422)
                self.assertFalse(calls)
                self.assertEqual(request()[0],204)
                self.assertEqual(len(calls),1)
                self.assertEqual(calls[0][1],('192.168.1.3',4048))
                self.assertEqual(calls[0][0][10:],bytes([7,0,0,0,7,0,0,0,7]))
            finally:
                s.shutdown()
                worker.join(timeout=2)
        for host,w,h,level in [('1.1.1.1',1,1,3),('10.0.0.255',1,1,3),
                               ('10.0.0.1',0,1,3),('10.0.0.1',25,20,3),('10.0.0.1',1,1,6)]:
            self.assertRaises(ValueError,studio.Studio,host,w,h,level,None)


class Bus:
    def __init__(self):
        self.started=[]

    def write_i2c_block_data(self,address,register,data):
        if register!=1 or data!=[0x83,0x83]:
            raise ValueError('Wrong ADC setup')
        self.started.append(address)

    def read_i2c_block_data(self,address,register,n):
        if self.started!=[0x48,0x49] or n!=2:
            raise ValueError('Both sensors must start first')
        if register==1:return [0x83,0x83]
        return list((20000 if address==0x48 else 18800).to_bytes(2,'big'))


class Window(unittest.TestCase):
    def test_voltage(self):
        m=b.measure(Bus(),.31)
        self.assertEqual(m['drop_V'],.3)
        self.assertEqual(m['error_V'],.01)
        for bad in ([255,255],[127,255],[0]):
            self.assertRaises(ValueError,b.voltage,bad)
        self.assertRaises(ValueError,b.compare,float('nan'),4.9)
        self.assertEqual(b.compare(4.9,5)['drop_V'],-.1)

    def test_reopen(self):
        vent=b.Vent()
        self.assertEqual([vent.update(s,t) for t,s in [(0,False),(1,True),(65,True),(66,False),(68,True)]],
                         [None,0,64,None,0])

    def test_minutes(self):
        for n in (60,120,324,480):
            sides=[n//4]*4
            ids=[b.minute_address(sides,m) for m in range(60)]
            self.assertEqual(len(set(ids)),60)
            self.assertLess(ids[-1],ids[0])
            self.assertTrue(ids[7]<sides[0]<=ids[8])
            self.assertLessEqual(max(b.render(sides,3,77)),12)
            self.assertEqual(len(b.render(sides,3,None)),3*n)

    def test_folds_and_budget(self):
        plan=json.loads((root/'doc/balcony/window.json').read_text())
        sides=b.read_plan(plan)
        plan['pieces'][0]['folded']=True
        hidden=b.folded_addresses(plan)
        self.assertEqual(hidden,set(range(72)))
        self.assertFalse(any(b.render(sides,0,2,hidden)[:216]))
        plan['pieces'][1]['first']+=1
        self.assertRaises(ValueError,b.folded_addresses,plan)
        self.assertRaises(ValueError,b.channel_limit,plan,10,11)
        for reserve in (0,2,5,45,49,50):
            limit=b.channel_limit(plan,50,reserve)
            frame=b.render(sides,0,2,budget=limit)
            self.assertLessEqual(sum(frame),limit)
            if limit>=18:self.assertEqual(sum(frame[3*36:3*37]),18)
        self.assertEqual(sum(b.render(sides,0,2,budget=b.channel_limit(plan,50,45))),18)
        self.assertEqual(sum(b.render(sides,0,2,budget=b.channel_limit(plan,50,50))),0)

    def test_dry(self):
        plan=json.loads((root/'doc/balcony/window.json').read_text())
        sides=b.read_plan(plan)
        self.assertRaises(ValueError,b.read_plan,dict(plan,total=20))
        self.assertRaises(ValueError,b.read_plan,dict(plan,sides=[1,1,1,1],total=4))
        args=SimpleNamespace(lamp=None,apply=False,reed=False,demo_open=True,minute=59,duration=1)
        for send in (False,True):
            if send:
                args.lamp='192.168.1.105'
                args.apply=True
            with patch.object(b.socket,'socket') as sock, patch.object(b.time,'monotonic',side_effect=[0,0,1]):
                self.assertEqual(b.play(args,sides),1)
                call=sock.return_value.__enter__.return_value.sendto
                if send:
                    call.assert_called_once()
                    packet,target=call.call_args.args
                    self.assertEqual(target,(args.lamp,4048))
                    self.assertEqual(packet[10:],b.render(sides,59,0))
                else:call.assert_not_called()


if __name__=='__main__':
    unittest.main()
