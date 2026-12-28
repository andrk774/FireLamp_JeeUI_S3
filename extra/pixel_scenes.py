"""Generate original looping RGB clips offline. No dependencies or network."""
from datetime import date
from math import sin, cos, tau, exp, hypot, atan2
from colorsys import hsv_to_rgb
from random import Random
from pathlib import Path
import argparse
from pixel_movie import pack

STYLES=('dunes','peaks','glass','orbits','bezier','moon','metro','diffraction','daily','test')

def hue(h,s,v):
    return tuple(round(255*c) for c in hsv_to_rgb(h%1,s,min(1,max(0,v))))

def render(style,w,h,steps,day):
    seed=day.toordinal()
    rand=Random(seed)
    sites=[(rand.random(),rand.random(),rand.random()*tau,rand.random()) for _ in range(12)]
    phase=(day-date(2000,1,6)).days/29.530588 % 1
    sides=3+seed%9
    for frame in range(steps):
        t=frame*tau/steps
        def point(u):
            pts=[(.5+.43*sin(t*k),.5+.43*cos(t*k+i)) for i,k in enumerate((1,-2,3,-1))]
            a,b=1-u,u
            return tuple(sum(p[j]*c for p,c in zip(pts,(a**3,3*a*a*b,3*a*b*b,b**3))) for j in (0,1))
        curve=[point(i/40) for i in range(41)] if style=='bezier' else []
        def pixel(i,j):
            x,y=(i+.5)/w,(j+.5)/h
            dx,dy=x-.5,y-.5
            r=hypot(dx,dy)
            if style=='test':
                if i==frame%w:return (110,110,110)
                if j==0:return (130,0,0)
                if i==0:return (0,120,0)
                return [(100,0,0),(0,100,0),(0,0,100),(96,65,0)][int(4*x)]
            if style=='dunes':
                f=30*y+3*sin(6*x+t)+2*cos(8*x+5*y-t)
                return hue(.07+.025*sin(f),.8,.4+.36*cos(f)*cos(t+2*x))
            if style=='peaks':
                for k in (3,2,1):
                    edge=.16+.19*k+.1*sin(x*7+t*k)+.04*cos(14*x-t*k)+.02*cos(x*33+t*k)
                    if y>=edge:return hue(.56+.017*k,.62,.83-.23*k)
                return hue(.05+.45*y,.65,.8)
            if style=='glass':
                a,b=sorted((hypot(x-u-.1*cos(t+o),y-v-.1*sin(t+o)),c) for u,v,o,c in sites)[:2]
                return hue(a[1],.77,.78 if b[0]-a[0]>.018 else .07)
            if style=='orbits':
                if r<.06:return (235,170,60)
                for k in range(1,4):
                    a=(4-k)*t
                    if hypot(dx-.14*k*cos(a),dy-.14*k*sin(a))<max(.035,.65/w):return hue(.2*k,.7,.96)
                    if abs(r-.14*k)<.012:return (12,26,44)
                return (0,1,5)
            if style=='bezier':
                d,k=min((hypot(x-u,y-v),k) for k,(u,v) in enumerate(curve))
                return hue(.5+.45*k/40,.7,exp(-d*max(12,w*.9)))
            if style=='moon':
                u,v=(x-.5)/.19,(y-.26)/.19
                if u*u+v*v<1:
                    z=(1-u*u-v*v)**.5
                    return (200,227,240) if u*sin(tau*phase)>z*cos(tau*phase) else (12,18,36)
                if y<.5:return (1,5,18)
                a=dx+.07*cos(y*55+t*2)
                return hue(.57,.54,.08+(.48-.44*cos(tau*phase))*exp(-a*a*56)*(.55+.45*cos(y*41+t)))
            if style=='metro':
                beat=frame*4/steps
                return hue(.06 if beat<1 else .48,.86,.85*(1-beat%1) if int(4*x)==int(beat) else .035)
            if style=='diffraction':
                d1,d2=hypot(dx-.19,y),hypot(dx+.19,y)
                return hue(.58+.12*sin(12*r),.8,.04+.19*(sin(37*d1-t)+sin(37*d2-t))**2)
            if style=='daily':
                pattern=cos(29*r+t)+cos(sides*atan2(dy,dx)+t*2)
                return hue(sites[0][3]+r*.4,.76,.12+.72*max(0,pattern/2))
            raise ValueError(style)
        yield pack((pixel(i,j) for j in range(h) for i in range(w)),'565')

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('style',choices=STYLES)
    cli.add_argument('output',type=Path)
    cli.add_argument('--size',nargs=2,type=int,default=(16,16))
    cli.add_argument('--frames',type=int,default=60)
    cli.add_argument('--date',type=date.fromisoformat,default=date.today())
    args=cli.parse_args()
    if args.output.suffix!='.565' or any(not 1<=x<=255 for x in (*args.size,args.frames)):
        cli.error('Use .565 and dimensions/frame count 1..255')
    with args.output.open('xb') as out:
        out.write(bytes((*args.size,args.frames)))
        for rgb in render(args.style,*args.size,args.frames,args.date):out.write(rgb)
