"""Preview or send two low-intensity RGB light parts on one monotonic clock."""
import argparse
import math
from pathlib import Path
import socket
import time
from fleet import local
from pixel_movie import packets

MODES = ('relay', 'canon', 'dialog', 'handoff')


def nearest(lab):
    """Exhaustive CIE76 search in 8-bit sRGB, D65. At most one red plane in memory."""
    import numpy as np
    if len(lab) != 3 or any(not math.isfinite(x) or abs(x) > 1000 for x in lab):
        raise ValueError('expected three finite L* a* b* coordinates')
    linear = np.arange(256, dtype=float) / 255
    linear = np.where(linear <= .04045, linear/12.92, ((linear+.055)/1.055)**2.4)
    g, b = linear[:, None], linear[None, :]
    def f(t):
        return np.where(t > (6/29)**3, np.cbrt(t), t*(841/108)+4/29)
    best = (float('inf'), None)
    for red, r in enumerate(linear):
        x = f((.4124564*r+.3575761*g+.1804375*b)/.95047)
        y = f(.2126729*r+.7151522*g+.072175*b)
        z = f((.0193339*r+.119192*g+.9503041*b)/1.08883)
        dist = (116*y-16-lab[0])**2 + (500*(x-y)-lab[1])**2 + (200*(y-z)-lab[2])**2
        idx = int(dist.argmin())
        best = min(best, (math.sqrt(dist.flat[idx]), bytes([red, idx//256, idx%256])))
    return best[1], best[0]


class Duet:
    def __init__(self, mode, lengths=(24, 24), reverse=(False, False), lag=8,
                 color=bytes.fromhex('ff9828')):
        if mode not in MODES or len(lengths)!=2 or not all(type(x) is int and 2<=x<=1024 for x in lengths):
            raise ValueError('two lengths in 2..1024 required')
        if len(reverse)!=2 or type(lag) is not int or not 1<=lag<=200 or len(color)!=3:
            raise ValueError('check directions, lag and RGB color')
        self.lengths, self.mode, self.reverse = tuple(lengths), mode, tuple(reverse)
        self.lag = lag
        self.rgb = bytes(color)
        self.phrase = max(lengths)
        self.period = dict(relay=sum(lengths), canon=self.phrase+lag,
                           dialog=2*(self.phrase+lag), handoff=2*self.phrase)[mode]

    def part(self, tick, side):
        n = self.lengths[side]
        if self.mode=='relay':
            pos = tick - (self.lengths[0] if side else 0)
            return (pos, False) if 0<=pos<n else None
        if self.mode=='handoff':
            # Both renderers use the same continuous coordinate, including the seam.
            phase = tick/(self.period-1)
            return (phase*(n-1), tick>=self.phrase)
        delay = self.lag if self.mode=='canon' else self.phrase+self.lag
        t = tick - delay*side
        if not 0 <= t < self.phrase:
            return None
        return (t*(n-1)/(self.phrase-1), False)

    def frame(self, tick):
        if type(tick) is not int or tick < 0:
            raise ValueError('expected positive frame index or zero')
        for side, n in enumerate(self.lengths):
            point = self.part(tick % self.period, side)
            image = bytearray(n*3)
            if point is not None:
                pos, glow = point
                center = round(pos)
                for index in range(max(0,center-3), min(n,center+4)):
                    distance = abs(index-pos)
                    strength = max(0, 1-distance/(3.5 if glow else 1.0))
                    offset = (n-1-index if self.reverse[side] else index)*3
                    image[offset:offset+3] = bytes(round(v*strength/8) for v in self.rgb)
            yield bytes(image)

    def preview(self, output):
        from PIL import Image
        n = max(self.lengths)
        image = Image.new('RGB', (n*2+1, self.period), '#080e19')
        for tick in range(self.period):
            for side, line in enumerate(self.frame(tick)):
                row = Image.frombytes('RGB', (len(line)//3,1), bytes(min(255,v*8) for v in line))
                image.paste(row, (side*(n+1), tick))
        scale = max(1,min(1200//image.width,1200//image.height))
        image.resize((image.width*scale,image.height*scale),Image.Resampling.NEAREST).save(output,format='PNG')

    def play(self, hosts, fps, send, clock=time.monotonic, pause=time.sleep):
        targets = [local(h) for h in hosts]
        if len(targets)!=2 or len(set(targets))!=2 or any(h.split('.')[-1] in ('0','255') for h in targets):
            raise ValueError('supply two distinct LAN unicast addresses')
        if type(fps) is not int or not 1<=fps<=20:
            raise ValueError('use 1..20 fps')
        def emit(address, frame):
            for packet in packets(frame):
                send(packet,(address,4048))
        start = clock()
        try:
            for tick in range(self.period):
                wait = start + tick/fps - clock()
                if wait>0:
                    pause(wait)
                elif wait<-.5:
                    raise RuntimeError('clock slipped by over 500 ms')
                for address, frame in zip(targets,self.frame(tick)):
                    emit(address,frame)
            pause(max(0,start+self.period/fps-clock()))
        finally:
            for address,n in zip(targets,self.lengths):
                try:
                    emit(address,bytes(3*n))
                except OSError:
                    print('Unable to send final black frame to',address)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('mode', choices=MODES)
    p.add_argument('--lengths',type=int,nargs=2,default=[24,24])
    p.add_argument('--lag', type=int, default=8)
    p.add_argument('--reverse',choices=['A','B','AB'])
    p.add_argument('--fps',type=int,default=10)
    p.add_argument('--lab',nargs=3,type=float)
    p.add_argument('--preview',type=Path)
    p.add_argument('--apply',nargs=2,metavar=('LAMP_A','LAMP_B'))
    args=p.parse_args()
    color=bytes.fromhex('ff9828')
    if args.lab:
        color, error = nearest(args.lab)
        print('sRGB #'+color.hex(),'ΔE76',round(error,4))
    show=Duet(args.mode,args.lengths,[side in (args.reverse or '') for side in 'AB'],args.lag,color)
    print(show.period,'frames, maximum channel 32/255')
    if args.preview:
        with args.preview.open('xb') as stream:
            show.preview(stream)
    if args.apply:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
            show.play(args.apply,args.fps,sock.sendto)
