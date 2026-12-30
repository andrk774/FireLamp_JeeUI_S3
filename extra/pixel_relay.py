"""Local RGB8 monitor, recorder and complete-frame DDP bridge. No sockets without --apply."""
import argparse
from collections import deque
from contextlib import ExitStack
import json
import http.client
import math
import os
from pathlib import Path
import socket
import statistics
import struct
import time
import zlib

from fleet import local, request
from integration_video import fade, marker, preview
from pixel_movie import packets
from stream_packets import DDP, IDLE, PORTS, Receiver, budget, wire_first, poll_replies


class Jitter:
    """A bounded queue target based on the last twelve arrival intervals."""
    def __init__(self, ceiling):
        self.ceiling = ceiling
        self.intervals = deque(maxlen=12)
        self.previous = None
        self.depth = self.peak = 0

    def delay(self, now):
        if self.previous is not None and now > self.previous:
            self.intervals.append(now-self.previous)
        self.previous = now
        if len(self.intervals) < 4:
            return 0
        period = statistics.median(self.intervals)
        spread = max(self.intervals)-min(self.intervals)
        target = min(self.ceiling, math.ceil(spread/period)) if spread > period*.25 else 0
        self.depth = max(target, self.depth-1)
        self.peak = max(self.depth, self.peak)
        return int(min(200_000, period*self.depth))


class Relay:
    """All timer boundaries are evaluated on the input timeline, including during replay."""
    def __init__(self, config, deliver, scene=None):
        if not isinstance(config, dict):
            raise ValueError('Invalid capture header')
        config = dict(config)
        self.switch = config.pop('switch_ms', None)
        self.rate = config.pop('rate', None)
        if self.rate is not None and (type(self.rate) is not int or not 1 <= self.rate <= 60):
            raise ValueError('Invalid group frequency')
        if self.switch is not None and (type(self.switch) is not int or not 0 <= self.switch <= 3600000
                                       or config.get('sources') != 2 or config.get('merge') != 'priority'):
            raise ValueError('Timed switch requires two sources and priority merge')
        self.switched = False
        if set(config) != {
                'protocol','pixels','first','push','art_sync','wait_ms','merge','sources','queue'}:
            raise ValueError('Invalid capture header')
        if (any(type(config[k]) is not int for k in ('pixels','first','wait_ms','sources','queue'))
                or type(config['art_sync']) is not bool or config['sources'] not in (1, 2)
                or not 0 <= config['queue'] <= 3 or config['merge'] not in ('priority', 'htp', 'pap')
                or (config['merge'] == 'pap' and config['protocol'] != 'sacn')
                or not isinstance(config['protocol'], str) or config['protocol'] not in PORTS):
            raise ValueError('Invalid stream settings')
        if scene is not None and len(scene) != 3*config['pixels']:
            raise ValueError('Scene must contain exactly 3 bytes per pixel')
        self.deliver, self.scene, self.merge = deliver, scene, config['merge']
        self.receivers = [Receiver(config['protocol'], config['pixels'],
                                  lambda t, data, priority, k=i: self.accept(k, t, data, priority),
                                  first=config['first'], push=config['push'],
                                  art_sync=config['art_sync'], wait_ms=config['wait_ms'])
                          for i in range(config['sources'])]
        self.jitter = Jitter(config['queue'])
        self.active, self.owners = {}, ()
        self.pending = deque()
        self.shown = None
        self.clock = self.frames = self.output = self.crc = self.timeline = self.dropped = 0

    def align(self, stamp):
        if not self.rate:
            return stamp
        tick = stamp*self.rate//1000000+1
        return (tick*1000000+self.rate-1)//self.rate

    def accept(self, slot, now, data, priority):
        if data is None:
            if self.active.pop(slot, None) is None:
                return
        else:
            self.active[slot] = (now, priority, data)
        if self.switch is not None:
            # Only a freshly completed frame can commit the handover.
            if slot == 1 and data is not None and now >= self.switch*1000:
                self.switched = True
            lead = int(self.switched)
            owners = (lead,) if lead in self.active else ()
        elif self.merge in ('htp', 'pap'):
            owners = tuple(sorted(self.active))
        else:
            owners = tuple(sorted(self.active, key=lambda i: (-self.active[i][1], i))[:1])
        if owners == self.owners and slot not in owners:
            return
        if owners != self.owners:
            self.pending.clear()
            self.jitter.intervals.clear()
            self.jitter.previous = None
            self.jitter.depth = 0
            self.owners = owners
        if not owners:
            if self.scene is not None and self.shown is not None:
                for k, image in enumerate(fade(self.shown, self.scene, 10), 1):
                    due = self.align(now+50_000*k)
                    if self.pending and self.pending[-1][0] == due:
                        self.pending.pop()
                    self.pending.append((due, image))
            return
        image = self.active[owners[0]][2]
        if self.merge == 'pap':
            # Combine only complete inputs. Zero priority relinquishes that channel.
            merged, scores = bytearray(len(image)), bytearray(len(image))
            for owner in owners:
                _, weight, rgb = self.active[owner]
                for k, level in enumerate(self.receivers[owner].weights(now, weight)):
                    if level > scores[k] or (level and level == scores[k] and rgb[k] > merged[k]):
                        scores[k], merged[k] = level, rgb[k]
            image = bytes(merged)
        elif len(owners) == 2:
            image = bytes(map(max, image, self.active[owners[1]][2]))
        self.frames += 1
        self.crc = zlib.crc32(image, self.crc)
        due = self.align(now+self.jitter.delay(now))
        # Reduce lag by dropping superseded images, never replaying them in a burst.
        while self.pending and self.pending[-1][0] >= due:
            self.pending.pop()
            self.dropped += 1
        if len(self.pending) >= self.jitter.ceiling+1:
            self.pending.popleft()
            self.dropped += 1
        self.pending.append((due, image))

    def advance(self, now):
        if type(now) is not int or now < self.clock:
            raise ValueError('Non-monotonic timestamp')
        while True:
            timers = [r.started+r.wait for r in self.receivers if r.started is not None]
            timers += [r.last+IDLE for r in self.receivers if r.last is not None]
            timers += [t+IDLE for t, _, _ in self.active.values()]
            if self.pending:
                timers.append(self.pending[0][0])
            if not timers or min(timers) > now:
                break
            at = min(timers)
            for r in self.receivers:
                r.expire(at)
            for slot, (last, _, _) in list(self.active.items()):
                if last+IDLE <= at:
                    self.accept(slot, at, None, 0)
            while self.pending and self.pending[0][0] <= at:
                stamp, self.shown = self.pending.popleft()
                self.deliver(stamp, self.shown)
                self.output += 1
                self.timeline = zlib.crc32(struct.pack('>Q', stamp)+self.shown, self.timeline)
        self.clock = now

    def packet(self, now, slot, raw):
        if not 0 <= slot < len(self.receivers) or not 1 <= len(raw) <= 4096:
            raise ValueError('Invalid packet entry')
        self.advance(now)
        self.receivers[slot].receive(now, raw)
        self.advance(now)

    def finish(self):
        self.advance(self.clock+2_000_000)
        return dict(sources=[r.report() for r in self.receivers], logical_frames=self.frames,
                    logical_crc32=f'{self.crc:08x}', timeline_crc32=f'{self.timeline:08x}',
                    delivered=self.output, queue_peak=self.jitter.peak, superseded=self.dropped,
                    group_hz=self.rate, switched=self.switched)


def payload_size(mtu, chosen):
    if not 576 <= mtu <= 9000:
        raise ValueError('MTU must be 576..9000')
    limit = min(1440, (mtu-38)//3*3)
    if chosen is None:
        return limit
    if not 30 <= chosen <= limit or chosen % 3:
        raise ValueError(f'Use 30..{limit} RGB bytes, divisible by three')
    return chosen


def outgoing(image, payload, gain):
    if gain != 100:
        image = bytes(v*gain//100 for v in image)
    if payload == 1440:
        yield from packets(image)
    else:
        for offset in range(0, len(image), payload):
            part = image[offset:offset+payload]
            flags = 0x40 | int(offset+len(part) == len(image))
            yield DDP.pack(flags, 0, 11, 1, offset, len(part))+part


# Capture packet timings and configured source slots. No sender/target IP addresses.
RECORD = struct.Struct('>QBH')
LIMIT = 64*1024*1024
MAX_TIME = 3600*1_000_000


def header(file, config):
    file.write(b'FLR1 '+json.dumps(config, sort_keys=True).encode('ascii')+b'\n')


def record(file, now, source, packet):
    if file.tell()+RECORD.size+len(packet) > LIMIT:
        raise ValueError('Capture limit reached (64 MiB)')
    file.write(RECORD.pack(now, source, len(packet))+packet)


def replay(file, deliver, scene=None):
    first = file.readline(512)
    if len(first) >= 512 or not first.startswith(b'FLR1 ') or not first.endswith(b'\n'):
        raise ValueError('Invalid FLR1 file')
    relay = Relay(json.loads(first[5:]), deliver, scene)
    while True:
        entry = file.read(RECORD.size)
        if not entry:
            break
        if len(entry) != RECORD.size:
            raise ValueError('Truncated record header')
        now, source, size = RECORD.unpack(entry)
        if now > MAX_TIME or not 1 <= size <= 4096 or file.tell()+size > LIMIT:
            raise ValueError('Invalid capture length or duration')
        body = file.read(size)
        if len(body) != size:
            raise ValueError('Truncated packet')
        relay.packet(now, source, body)
    return relay.finish()


def single(value):
    host = local(value)
    if host.endswith(('.0','.255')):
        raise ValueError('Use a private unicast IPv4 address')
    return host


def monitor(args, config, relay, stack):
    sock = stack.enter_context(socket.socket(socket.AF_INET, socket.SOCK_DGRAM))
    sock.bind((args.bind, PORTS[args.protocol]))
    sock.settimeout(.01)
    capture = None
    if args.capture:
        capture = stack.enter_context(open(args.capture, 'xb', opener=lambda p, f: os.open(p, f, 0o600)))
        header(capture, config)
    start = time.monotonic_ns()
    polled = {}
    while True:
        try:
            raw, peer = sock.recvfrom(4097)
        except socket.timeout:
            raw = None
        t = (time.monotonic_ns()-start)//1000
        if t >= args.seconds*1_000_000:
            break
        if not raw or len(raw) > 4096 or peer[0] not in args.source:
            relay.advance(t)
            continue
        slot = args.source.index(peer[0])
        if args.art_poll and raw[:10] == b'Art-Net\0\0\x20':
            if peer[1] == 6454 and t-polled.get(slot,-5_000_000) >= 5_000_000:
                r = relay.receivers[slot]
                for response in poll_replies(raw,args.bind,r.first,r.count,bool(args.output and relay.owners)):
                    sock.sendto(response,peer)
                    # Ignore malformed polls without throttling a valid follow-up.
                    polled[slot] = t
            relay.advance(t)
            continue
        if capture:
            record(capture, t, slot, raw)
        relay.packet(t, slot, raw)
    return relay.finish()


def cadence(rates):
    if not rates:
        return None
    if not 1 <= len(rates) <= 8 or any(type(r) is not int or not 1 <= r <= 240 for r in rates):
        raise ValueError('Supply 1..8 integer panel rates from 1..240 Hz')
    common = math.gcd(*rates)
    return max(x for x in range(1,61) if common % x == 0)


def clock_factor(pairs):
    "Median slope, reference microseconds divided by recording-clock microseconds."
    if (not isinstance(pairs,list) or not 4 <= len(pairs) <= 4096 or
        not all(isinstance(r,list) and len(r)==2 and all(type(t) is int and 0<=t<=2**63 for t in r)
                for r in pairs)):
        raise ValueError('Supply 4..4096 pairs of integer microsecond timestamps')
    speeds=[]
    for (a,b),(c,d) in zip(pairs,pairs[1:]):
        if c<=a or d<=b:
            raise ValueError('Clock pairs must be strictly increasing')
        speeds.append((c-a)/(d-b))
    factor=statistics.median(speeds)
    if not .995 <= factor <= 1.005:
        raise ValueError('Clock difference exceeds 0.5%')
    return factor


ASSETS = ['workshop.html','workshop.js','motion.js','chroma.js','framebook.js',
          'signage.js','pixel-games.js','radio.html','radio.js','radio.css','pro.html']


def preflight(hosts, pixels, assets, minimum, fetch=request):
    if not 1 <= pixels <= 1024 or not 0 <= minimum <= 16*1024*1024 or any(a not in ASSETS for a in assets):
        raise ValueError('Invalid preflight requirements')
    reports=[]
    for host in hosts:
        row=dict(host=host,missing=[],ready=False)
        reports.append(row)
        try:
            state=json.loads(fetch(host,'/state'))
            if not isinstance(state,dict) or state.get('profile')!='FireLamp Pro':
                raise ValueError()
            heap=state.get('heap_now')
            if type(heap) is not int or heap<0:
                raise ValueError()
            w,h=state.get('width'),state.get('height')
            row.update(heap=heap,psram_free=state.get('psram_free'),dimensions_ok=
                       type(w) is int and type(h) is int and 1<=w<=32 and 1<=h<=32 and w*h==pixels)
            for asset in assets:
                try:
                    blob = fetch(host,'/'+asset,limit=524288)
                    if not blob or (asset.endswith(('.js','.css')) and blob.lstrip().startswith(b'<')):
                        row['missing'].append(asset)
                except (OSError,RuntimeError,ValueError,http.client.HTTPException):
                    row['missing'].append(asset)
            row['ready']=bool(row['dimensions_ok'] and heap>=minimum and not row['missing']
                              and state.get('pwr') and not state.get('stream')
                              and not state.get('video',{}).get('blocked'))
        except (ValueError,OSError,RuntimeError,TypeError,AttributeError,http.client.HTTPException):
            row['error']='No valid Pro status'
    return reports


def ethernet(sock, interface):
    # Linux only. Do not silently fall back to Wi-Fi.
    if not hasattr(socket,'SO_BINDTODEVICE') or not interface.isascii() or not 1<=len(interface)<=15:
        raise ValueError('A Linux Ethernet interface name is required')
    socket.if_nametoindex(interface)
    if (Path('/sys/class/net')/interface/'wireless').exists():
        raise ValueError('Choose a wired interface')
    sock.setsockopt(socket.SOL_SOCKET,socket.SO_BINDTODEVICE,interface.encode('ascii')+b'\0')


def wired_read(host, interface, path):
    # Restrict both the HTTP observations and DDP output to the selected NIC.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as transport:
        ethernet(transport, interface)
        transport.settimeout(3)
        transport.connect((host,80))
        client=http.client.HTTPConnection(host,timeout=3)
        client.sock=transport
        try:
            client.request('GET',path,headers={'Connection':'close','Cache-Control':'no-cache'})
            response=client.getresponse()
            data=response.read(65537)
            if response.status!=200 or len(data)>65536:
                raise ValueError('Status or preview unavailable')
            return data
        finally:
            client.close()


def wired_probe(fetch, send, wait=time.sleep):
    "Read-only HTTP with a temporary low-level DDP marker sequence."
    state=json.loads(fetch('/state'))
    if (not isinstance(state,dict) or state.get('profile')!='FireLamp Pro' or
            state.get('chip')!='ESP32-S3' or state.get('pwr') is not True or
            any(state.get(k) for k in ('current_limited','stream','demo','sleep','playlist','rising')) or
            state.get('video',{}).get('blocked')):
        raise ValueError('Select a powered idle Pro on a dedicated Ethernet test bench')
    w,h=state.get('width'),state.get('height')
    if any(type(n) is not int or not 1<=n<=32 for n in (w,h)):
        raise ValueError('Invalid panel size')
    fetch('/frame')
    wait(.3)
    for channel in (0,1,2):
        frame=bytes(15 if k==channel else 0 for k in range(3))*(w*h)
        for message in packets(frame):
            send(message)
        for _ in range(12):
            wait(.08)
            image=fetch('/frame')
            if image[:2]==bytes((w,h)) and marker(preview(image),channel):
                break
        else:
            raise ValueError('Expected wired preview was not observed')
    return dict(marker_frames=3, operator_confirmed_isolation=True,
                w5500_identified_by_software=False)


def arguments():
    p = argparse.ArgumentParser(description=__doc__)
    commands = p.add_subparsers(dest='mode', required=True)
    calc = commands.add_parser('budget')
    calc.add_argument('--fps', type=int, default=30)
    calc.add_argument('--sizes', type=int, nargs='+', default=[510, 1020, 1440])
    play = commands.add_parser('replay')
    play.add_argument('file', type=Path)
    compare = commands.add_parser('compare')
    compare.add_argument('files', type=Path, nargs=2)
    wired = commands.add_parser('wired-check')
    wired.add_argument('--host',type=single,required=True)
    wired.add_argument('--ethernet',required=True)
    wired.add_argument('--confirm-isolated-w5500',action='store_true')
    wired.add_argument('--apply',action='store_true')
    check = commands.add_parser('preflight')
    check.add_argument('--output',type=single,action='append',required=True)
    check.add_argument('--asset',choices=ASSETS,action='append',default=[])
    check.add_argument('--min-heap',type=int,default=32768)
    check.add_argument('--apply',action='store_true')
    clocks = commands.add_parser('clocks')
    clocks.add_argument('file',type=Path)
    play.add_argument('--clock',type=Path)
    listen = commands.add_parser('listen')
    listen.add_argument('--switch-ms',type=int)
    listen.add_argument('--panel-hz',type=int,nargs='+')
    listen.add_argument('--art-poll',action='store_true')
    listen.add_argument('--protocol', choices=PORTS, default='ddp')
    listen.add_argument('--bind', type=single, required=True)
    listen.add_argument('--source', type=single, action='append', required=True)
    listen.add_argument('--capture', type=Path)
    listen.add_argument('--seconds', type=int, default=30)
    listen.add_argument('--first', type=int)
    listen.add_argument('--numbering', choices=['zero','one','wire'], default='wire')
    listen.add_argument('--push', choices=['auto','strict','complete'], default='strict')
    listen.add_argument('--art-sync', action='store_true')
    listen.add_argument('--wait-ms', type=int, default=120)
    listen.add_argument('--merge', choices=['priority','htp','pap'], default='priority')
    listen.add_argument('--queue', type=int, default=2)
    for cmd in [calc, listen, check]:
        cmd.add_argument('--pixels', type=int, default=256)
    for cmd in [calc, listen, play]:
        cmd.add_argument('--mtu', type=int, default=1500)
    for cmd in [listen, play]:
        cmd.add_argument('--output', type=single,action='append',default=[])
        cmd.add_argument('--ethernet')
        cmd.add_argument('--payload', type=int)
        cmd.add_argument('--scene', type=Path, help='Static RGB8 fallback, same logical dimensions')
        cmd.add_argument('--apply', action='store_true')
        gain = cmd.add_mutually_exclusive_group()
        gain.add_argument('--gain', type=int, default=10)
        gain.add_argument('--predimmed', action='store_true', help='Preserve already dimmed RGB without scaling')
    return p.parse_args()


def main(args):
    if args.mode=='wired-check':
        if not args.apply:
            return dict(mode='plan',network=False,markers=3,peak=15,ethernet=args.ethernet)
        if not args.confirm_isolated_w5500:
            raise ValueError('Confirm W5500 installed and Wi-Fi disabled before the test')
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as out:
            ethernet(out,args.ethernet)
            return wired_probe(lambda path:wired_read(args.host,args.ethernet,path),
                               lambda data:out.sendto(data,(args.host,PORTS['ddp'])))
    if hasattr(args,'output') and (len(args.output)>8 or len(set(args.output))!=len(args.output)):
        raise ValueError('Use at most eight distinct panel addresses')
    if args.mode=='preflight':
        if not args.apply:
            return dict(mode='plan',panels=len(args.output),assets=args.asset,network=False)
        return preflight(args.output,args.pixels,args.asset,args.min_heap)
    factor = 1.0
    if args.mode=='clocks' or getattr(args,'clock',None):
        with (args.file if args.mode=='clocks' else args.clock).open('rb') as file:
            pairs=file.read(262145)
        if len(pairs)>262144:
            raise ValueError('Clock samples too large')
        factor=clock_factor(json.loads(pairs))
        if args.mode=='clocks':
            return dict(rate=factor,adjustment_ppm=round((factor-1)*1000000,3))
    if args.mode == 'budget':
        return dict(profiles=budget(args.pixels,args.fps,args.mtu,args.sizes),
                    selected_ddp=payload_size(args.mtu,None))
    if args.mode == 'compare':
        pairs = []
        for path in args.files:
            with path.open('rb') as file:
                report = replay(file, lambda *_: None)
                pairs.append([report['logical_frames'],report['logical_crc32']])
        return dict(inputs=pairs, equal=bool(pairs[0][0] and pairs[0] == pairs[1]))
    payload = payload_size(args.mtu, args.payload)
    if not 1 <= args.gain <= 30:
        raise ValueError('Gain must be 1..30 percent')
    scene = None
    if args.scene:
        with args.scene.open('rb') as file:
            scene = file.read(3073)
    with ExitStack() as stack:
        if args.mode == 'replay':
            file = stack.enter_context(args.file.open('rb'))
            report = replay(file, lambda *_: None, scene)
            if not args.apply or not args.output:
                return dict(mode='offline', clock_factor=factor, **report)
            file.seek(0)
        else:
            if (len(set(args.source)) != len(args.source) or set(args.output).intersection([args.bind, *args.source])
                    or not 1 <= args.seconds <= 3600):
                raise ValueError('Use distinct source and target addresses and 1..3600 s')
            if args.art_poll and args.protocol!='artnet':
                raise ValueError('ArtPoll requires the Art-Net input')
            if args.panel_hz and args.output and len(args.panel_hz)!=len(args.output):
                raise ValueError('Supply one refresh rate per output')
            config = dict(protocol=args.protocol,pixels=args.pixels,
                          switch_ms=args.switch_ms,rate=cadence(args.panel_hz),
                          first=wire_first(args.protocol,args.first,args.numbering),
                          push=args.push,art_sync=args.art_sync,wait_ms=args.wait_ms,
                          sources=len(args.source),merge=args.merge,queue=args.queue)
            relay = Relay(config, lambda *_: None, scene)
            if not args.apply:
                return dict(mode='plan',config=config,payload=payload,network=False)
        out = stack.enter_context(socket.socket(socket.AF_INET, socket.SOCK_DGRAM)) if args.output else None
        if out and args.ethernet:
            ethernet(out,args.ethernet)
        sent = 0
        start = time.monotonic_ns()
        last = -16_666_667

        def deliver(stamp, image):
            nonlocal last, sent
            if not out:
                return
            delay = start+round(stamp*factor)*1000-time.monotonic_ns()
            if delay > 0:
                time.sleep(delay/1e9)
            now = time.monotonic_ns()
            if now-last < 16_000_000:  # bound physical output to about 60 Hz
                return
            last = now
            for packet in outgoing(image, payload, 100 if args.predimmed else args.gain):
                for host in args.output:
                    out.sendto(packet,(host,PORTS['ddp']))
            sent += 1

        if args.mode == 'replay':
            report = replay(file, deliver, scene)
        else:
            relay.deliver = deliver
            report = monitor(args, config, relay, stack)
        return dict(mode=args.mode, sent=sent, targets=len(args.output), clock_factor=factor, **report)


if __name__ == '__main__':
    try:
        print(json.dumps(main(arguments()), indent=2))
    except (ValueError, OSError, TypeError, http.client.HTTPException) as exc:
        raise SystemExit(str(exc))
