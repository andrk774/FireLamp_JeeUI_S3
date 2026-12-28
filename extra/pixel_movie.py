"""Build small FireLamp RGB332 / big-endian RGB565 clips, or play them by DDP."""
import argparse
import ipaddress
from pathlib import Path
import socket
import struct
import time


def inspect(data, mode):
    if len(data) < 3 or not all(data[:3]) or mode not in ('332','565'):
        raise ValueError("Expected width, height and frame count in 1..255 and .332 or .565")
    w,h,n = data[:3]
    stride = w*h*(1 if mode=='332' else 2)
    if len(data) != 3+stride*n:
        raise ValueError("Frame count or resolution does not match file size")
    return w,h,n,stride


def unpack(frame, mode):
    if mode=='332':
        for c in frame:
            yield (c>>5)*255//7, ((c>>2)&7)*255//7, (c&3)*85
    else:
        for c, in struct.iter_unpack('>H',frame):
            yield (c>>11)*255//31, ((c>>5)&63)*255//63, (c&31)*255//31


def pack(rgb, mode):
    if mode=='332':
        return bytes((r&224)|((g>>3)&28)|(b>>6) for r,g,b in rgb)
    return b''.join(struct.pack('>H',((r&248)<<8)|((g&252)<<3)|(b>>3)) for r,g,b in rgb)


def timeline(count, direction):
    ids=list(range(count))
    if direction=='reverse': ids.reverse()
    if direction=='bounce': ids+=ids[-2:0:-1]
    return ids


def compile_movie(args):
    from PIL import Image, ImageOps
    w,h=args.size
    if not 1<=w<=255 or not 1<=h<=255: raise ValueError("Width and height must fit one byte")
    mode=args.output.suffix[1:]
    if mode not in ('332','565'): raise ValueError("Use a .332 or .565 output")
    frames=[]
    for path in args.source:
        with Image.open(path) as movie:
            for i in range(getattr(movie,'n_frames',1)):
                movie.seek(i)
                frame=movie.convert('RGBA')
                resize=ImageOps.fit if args.crop else ImageOps.pad
                frame=resize(frame,(w,h),method=Image.Resampling.NEAREST)
                bg=Image.new('RGB',(w,h)); bg.paste(frame,mask=frame.getchannel('A'))
                if args.dither and mode=='332':
                    palette=Image.new('P',(1,1))
                    palette.putpalette(bytes(v for rgb in unpack(range(256),mode) for v in rgb))
                    payload=bg.quantize(palette=palette,dither=Image.Dither.FLOYDSTEINBERG).tobytes()
                else: payload=pack(struct.iter_unpack('BBB',bg.tobytes()),mode)
                repeats=max(1,round(movie.info.get('duration',0)*args.fps/1000))
                if len(frames)+repeats>255: raise ValueError("Clip exceeds 255 frames, reduce fps")
                frames.extend([payload]*repeats)
    order=timeline(len(frames),args.direction)
    if len(order)>255: raise ValueError("Bounce exceeds 255 frames")
    data=bytes((w,h,len(order)))+b''.join(frames[i] for i in order)
    inspect(data,mode)
    print(f"{w}x{h}, {len(order)} frames, {len(data)} bytes, {len(frames[0])*args.fps} bytes/s")
    if not args.estimate:
        with args.output.open('xb') as out: out.write(data)


def packets(rgb):
    for i in range(0,len(rgb),1440):
        chunk=rgb[i:i+1440]
        flags=0x40 | int(i+len(chunk)==len(rgb))
        yield struct.pack('>BBBBIH',flags,0,11,1,i,len(chunk))+chunk


def play(args):
    mode=args.clip.suffix[1:]
    data=args.clip.read_bytes()
    w,h,n,stride=inspect(data,mode)
    print(f"{w}x{h}, {n} frames, {stride} bytes/frame")
    if not args.lamp: return
    ip=ipaddress.IPv4Address(args.lamp)
    if not any(ip in ipaddress.ip_network(x) for x in ['192.168.0.0/16','10.0.0.0/8','172.16.0.0/12']) or ip.packed[-1] in (0,255):
        raise ValueError("Specify one local lamp IP")
    order=timeline(n,args.direction)
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        start=time.monotonic()
        for k,i in enumerate(order):
            delay=start+k/args.fps-time.monotonic()
            if delay < -1/args.fps: continue
            time.sleep(max(0,delay))
            frame=data[3+i*stride:3+(i+1)*stride]
            rgb=bytes(v*args.brightness//100 for color in unpack(frame,mode) for v in color)
            for packet in packets(rgb): sock.sendto(packet,(str(ip),4048))


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cmds=cli.add_subparsers(required=True)
    build=cmds.add_parser('convert')
    build.add_argument('source',type=Path,nargs='+')
    build.add_argument('-o','--output',type=Path,required=True)
    build.add_argument('--size',type=int,nargs=2,default=(16,16))
    for flag in ['estimate','dither','crop']:build.add_argument('--'+flag,action='store_true')
    build.set_defaults(run=compile_movie)
    check=cmds.add_parser('check')
    check.add_argument('clip',type=Path)
    check.add_argument('--lamp')
    check.add_argument('--brightness',type=int,choices=range(1,101),default=10)
    check.set_defaults(run=play)
    for cmd in (build,check):
        cmd.add_argument('--fps',type=int,choices=range(1,61),default=20)
        cmd.add_argument('--direction',choices=['forward','reverse','bounce'],default='forward')
    args=cli.parse_args()
    args.run(args)
