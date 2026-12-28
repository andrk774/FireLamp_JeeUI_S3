"""Opt-in sACN multicast to FireLamp Pro /studio relay and LAN preview timing tool."""
import argparse
import json
import socket
import statistics
import time

from bridge import artnet
from fleet import local, request
from integration import idle, load
from pixel_movie import packets


def preview(raw):
    if len(raw)<5 or not 0<raw[0]<=32 or not 0<raw[1]<=32 or len(raw)!=2+raw[0]*raw[1]*3:
        return None
    return raw[2:]


def fade(frame, prior, steps=6):
    if len(frame)!=len(prior) or not 1<=steps<=20:
        raise ValueError('Invalid fade')
    for i in range(1,steps+1):
        yield bytes((a*(steps-i)+b*i)//steps for a,b in zip(frame,prior))


class Universes:
    def __init__(self,pixels,first):
        self.count=(pixels+169)//170
        if not 1<=pixels<=1024 or not 1<=first<=64000-self.count:
            raise ValueError('Use 1..1024 pixels with valid universe numbers')
        self.pixels,self.first=pixels,first
        self.seq=None
        self.started=0
        self.parts={}
        self.last=None
        self.cid=None

    def multicast(self):
        return [f'239.255.{u>>8}.{u&255}' for u in range(self.first,self.first+self.count)]

    def add(self,packet,now):
        if not 129<=len(packet)<=638 or packet[4:16]!=b'ASC-E1.17\0\0\0' or packet[125]!=0:
            return
        if packet[112]&0xc0 or packet[108]>200:
            return
        index=int.from_bytes(packet[113:115],'big')-self.first
        slots=int.from_bytes(packet[123:125],'big')-1
        need=min(170,self.pixels-index*170)*3
        if not 0<=index<self.count or not need<=slots<=512 or len(packet)<126+slots:
            return
        seq,cid=packet[111],packet[22:38]
        if self.seq is not None and now-self.started<1:
            distance=(seq-self.seq)%256
            if distance>=128 or self.cid!=cid:
                return
            if distance==0 and (not self.parts or now-self.started>.2):
                return
        else:
            self.seq=None
        if self.seq!=seq:
            self.parts={}
            self.started,self.seq,self.cid=now,seq,cid
        self.parts[index]=packet[126:126+need]
        if len(self.parts)==self.count:
            rgb=b''.join(self.parts[i] for i in range(self.count))
            self.parts={}
            if self.last is None or now-self.last>=.1:
                self.last=now
                return rgb


def live(host,image,w,h,fetch=request):
    body=json.dumps(dict(op='live',w=w,h=h,rgb=image.hex())).encode()
    fetch(host,'/studio',body,{'Content-Type':'application/json'})


def open_panel(host,fetch=request,sleep=time.sleep):
    state=load(host,fetch)
    idle(state)
    if state.get('profile')!='FireLamp Pro' or not state.get('pwr') or state.get('video',{}).get('blocked'):
        raise ValueError('Select an idle powered FireLamp Pro')
    w,h=state['width'],state['height']
    if not 1<=w<=32 or not 1<=h<=32:
        raise ValueError('Use a 1..32 by 1..32 panel')
    fetch(host,'/frame')
    sleep(.3)
    data=fetch(host,'/frame')
    old=preview(data)
    if old is None or data[:2]!=bytes([w,h]):
        raise ValueError('Preview unavailable')
    return w,h,old


def relay(args):
    w,h,prior=open_panel(args.host)
    receiver=Universes(w*h,args.first)
    limit=bytes(v*args.gain//100 for v in range(256))
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET,socket.SO_RCVBUF,8192)
        s.bind(('',5568))
        for group in receiver.multicast():
            s.setsockopt(socket.IPPROTO_IP,socket.IP_ADD_MEMBERSHIP,
                         socket.inet_aton(group)+socket.inet_aton(args.bind))
        s.settimeout(.1)
        end=time.monotonic()+args.seconds
        latest=None
        while time.monotonic()<end:
            try:
                packet,source=s.recvfrom(640)
            except socket.timeout:
                packet,source=None,None
            if source and source[0]==args.source:
                rgb=receiver.add(packet,time.monotonic())
                if rgb is not None:
                    latest=rgb.translate(limit)
                    live(args.host,latest,w,h)
            if latest is not None and time.monotonic()-receiver.last>.65:
                for image in fade(latest,prior):
                    live(args.host,image,w,h)
                    time.sleep(.08)
                request(args.host,'/studio',b'{"op":"release"}',{'Content-Type':'application/json'})
                break


def marker(rgb,channel):
    if not rgb or len(rgb)%3:
        return False
    matches=sum(rgb[i+channel]>=8 and max(rgb[i+(channel+1)%3],rgb[i+(channel+2)%3])<=2
                for i in range(0,len(rgb),3))
    return matches*10>=len(rgb)//3*9


def measure(host):
    w,h,_=open_panel(host)
    results={}
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        for protocol,port in [('ddp',4048),('artnet',6454)]:
            deadline=time.monotonic()+65
            while load(host,request)['stream']:
                if time.monotonic()>deadline:
                    raise TimeoutError('Stop other streams first')
                time.sleep(.4)
            times=[]
            for n,channel in enumerate([0,1,2,0,1,2]):
                rgb=bytes(18 if i==channel else 0 for i in range(3))*(w*h)
                start=time.monotonic()
                for packet in (packets(rgb) if port==4048 else artnet(rgb,n)):
                    sock.sendto(packet,(host,port))
                while time.monotonic()-start<2:
                    if marker(preview(request(host,'/frame')),channel):
                        if n:
                            times.append(round(1000*(time.monotonic()-start)))
                        break
                    time.sleep(.045)
                else:
                    raise TimeoutError('Preview marker not detected for '+protocol)
            results[protocol]=dict(samples_ms=times,median_ms=statistics.median(times))
    return results


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('mode',choices=['relay','measure'])
    p.add_argument('host',type=local)
    p.add_argument('--source',type=local)
    p.add_argument('--bind',type=local)
    p.add_argument('--seconds',type=int,default=30)
    p.add_argument('--first',type=int,default=1)
    p.add_argument('--gain',type=int,default=10)
    p.add_argument('--apply',action='store_true')
    args=p.parse_args()
    if args.mode=='relay' and (not args.source or not args.bind or not 1<=args.gain<=30
                               or not 1<=args.seconds<=3600):
        p.error('Specify private --source and --bind. Gain 1..30, seconds 1..3600')
    if not args.apply:
        print('No connections. Add --apply for actual low-brightness playback.')
    elif args.mode=='relay':
        relay(args)
    else:
        print(json.dumps(measure(args.host)))


if __name__=='__main__':
    main()
