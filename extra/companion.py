"""Optional foreground PC companion. Captures only the selected input until Ctrl+C."""
import argparse
import json
import socket
import time
from fleet import local, request
from pixel_movie import packets

COMMANDS = {'лампа включись': 'on=1', 'лампа выключись': 'off=1',
            'лампа следующий': 'next=1', 'лампа ночь': 'brtpct=5'}


def voice(args):
    import sounddevice as sd
    from vosk import Model, KaldiRecognizer
    grammar = json.dumps([*COMMANDS, '[unk]'], ensure_ascii=False)
    recognizer = KaldiRecognizer(Model(args.model), 16000, grammar)
    with sd.RawInputStream(samplerate=16000, channels=1, dtype='int16') as mic:
        while True:
            chunk, overflow = mic.read(4000)
            if not overflow and recognizer.AcceptWaveform(bytes(chunk)):
                cmd = COMMANDS.get(json.loads(recognizer.Result()).get('text'))
                if cmd:
                    for host in args.hosts:
                        request(host, '/cmd?'+cmd)


def spectrum(samples, w, h):
    import numpy as np
    power = np.abs(np.fft.rfft(np.hanning(len(samples))*samples))
    edges = np.geomspace(2, len(power)-1, w+1).astype(int)
    levels = np.array([power[a:max(a+1,b)].max() for a,b in zip(edges,edges[1:])])
    heights = np.clip(np.log1p(levels*3)/5, 0, 1)*h
    bars = np.arange(h,0,-1)[:,None] <= heights
    return (bars[:,:,None]*np.linspace([255,65,10],[5,175,255],h)[:,None]).astype('uint8').tobytes()


def perimeter(image, w, h, depth, offset, reverse, previous=None):
    """Sample clockwise from top left. Output 2*(w+h) RGB LEDs."""
    from PIL import Image
    width, height = image.size
    dx, dy = max(1,width*depth//100), max(1,height*depth//100)
    edges = [
        ((0,0,width,dy), w, False),
        ((width-dx,0,width,height), h, True),
        ((0,height-dy,width,height), w, False),
        ((0,0,dx,height), h, True)]
    pixels = []
    for i,(box,count,vertical) in enumerate(edges):
        size = (1,count) if vertical else (count,1)
        band = image.crop(box).resize(size, Image.Resampling.BOX)
        colors = [band.getpixel((0,j) if vertical else (j,0)) for j in range(count)]
        pixels.extend(colors[::-1] if i>=2 else colors)
    if reverse:
        pixels.reverse()
    offset %= len(pixels)
    buf = bytes(channel for rgb in pixels[offset:]+pixels[:offset] for channel in rgb)
    if previous is not None and len(previous)==len(buf):
        return bytes((old*2+new*3)//5 for old,new in zip(previous,buf))
    return buf


def frames(args):
    if args.mode in ('desktop','edges'):
        previous = None
        import mss
        from PIL import Image
        with mss.mss() as screen:
            while True:
                shot = screen.grab(screen.monitors[1])
                image = Image.frombytes('RGB', shot.size, shot.rgb)
                if args.mode == 'edges':
                    previous = perimeter(image,args.width,args.height,args.depth,args.offset,args.reverse,previous)
                    yield previous
                else:
                    yield image.resize((args.width,args.height), Image.Resampling.BOX).tobytes()
                time.sleep(.08)
    else:
        import sounddevice as sd
        with sd.InputStream(samplerate=44100, channels=1, dtype='float32') as mic:
            while True:
                samples, overflow = mic.read(2048)
                if not overflow:
                    yield spectrum(samples[:,0], args.width, args.height)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('mode', choices=['desktop','edges','spectrum','voice'])
    p.add_argument('hosts', type=local, nargs='+')
    p.add_argument('--model')
    p.add_argument('--offset',type=int,default=0)
    p.add_argument('--reverse',action='store_true')
    p.add_argument('--depth',type=int,default=8,choices=range(1,31))
    for dim in ('width','height'):
        p.add_argument('--'+dim, default=16, type=int)
    args = p.parse_args()
    if args.mode == 'voice':
        if not args.model:
            p.error('Provide --model path to local Russian Vosk model')
        return voice(args)
    limit_side = 256 if args.mode == "edges" else 32
    if not (1 <= args.width <= limit_side and 1 <= args.height <= limit_side):
        p.error(f'Dimensions must be 1..{limit_side}')
    limit = bytes(i//10 for i in range(256))
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        for frame in frames(args):
            for packet in packets(frame.translate(limit)):
                for host in args.hosts:
                    sock.sendto(packet,(host,4048))


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
