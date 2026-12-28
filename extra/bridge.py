"""Private LAN tools for FireLamp. No network writes without --apply."""
import argparse
import concurrent.futures
import json
import math
import socket
import struct
import time
from pathlib import Path
from urllib.parse import urlencode

from fleet import local, request
from pixel_movie import packets, pack


def layout(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 32:
        raise ValueError('Expected a list of 1..32 panels')
    result, names, hosts, leaders = [], set(), set(), 0
    for raw in rows:
        name = raw['name']
        host = local(raw['host'])
        if not isinstance(name, str) or not name or name in names or host in hosts:
            raise ValueError('Duplicate name/IP or empty name')
        names.add(name)
        hosts.add(host)
        row = dict(host=host, name=name, leader=bool(raw.get('leader')))
        leaders += row['leader']
        for key, lo, hi, default in [
            ('width', 1, 255, 16), ('height', 1, 255, 16), ('x', 0, 8191, 0),
            ('y', 0, 8191, 0), ('gain', 1, 100, 10), ('advance_ms', 0, 200, 0),
        ]:
            v = raw.get(key, default)
            if type(v) != int or not lo <= v <= hi:
                raise ValueError(key)
            row[key] = v
        if row['width'] * row['height'] > 4096:
            raise ValueError('Panel exceeds 4096 pixels')
        result.append(row)
    if leaders > 1:
        raise ValueError('Two leaders in one group')
    return result


def identity(catalog):
    # Firmware effect IDs, not translated names or WLED indexes.
    return sorted(e['id'] for e in catalog)


def inspect(row, fetch=request):
    host = row['host']
    try:
        state = json.loads(fetch(host, '/state'))
        catalog = json.loads(fetch(host, '/catalog'))
        if (state['width'], state['height']) != (row['width'], row['height']):
            raise ValueError('Check display size')
        return dict(name=row['name'], state=state, ids=identity(catalog))
    except (ValueError, KeyError, RuntimeError, OSError) as e:
        return dict(name=row['name'], error=str(e))


def inventory(rows, fetch=request):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        items = list(pool.map(lambda row: inspect(row, fetch), rows))
    clocks = [item['state']['clock_s'] for item in items
              if item.get('state', {}).get('clock_s', 0) > 1600000000]
    return dict(active=[i['name'] for i in items if 'state' in i],
                skew_s=max(clocks)-min(clocks) if len(clocks) > 1 else None,
                panels=items)


def mirror(rows, snapshot, now_s):
    if len(snapshot['active']) != len(rows):
        raise ValueError('Not all panels are online')
    leader, = [p for p, row in zip(snapshot['panels'], rows) if row['leader']]
    state = leader['state']
    if not leader['ids'] or state['effect'] not in leader['ids']:
        raise ValueError('Leader effect unavailable')
    if any(p['ids'] != leader['ids'] for p in snapshot['panels']):
        raise ValueError('Incompatible effect catalogs')
    if any(p['state'].get('stream') or p['state'].get('drawing') or
           p['state'].get('playlist') for p in snapshot['panels']):
        raise ValueError('End active overlays/shows first')
    changes = {}
    for row in rows:
        if row['leader']:
            continue
        changes[row['name']] = dict(on=int(state['pwr']), effect=state['effect'],
                                    brtpct=round(state['brtpct']*row['gain']/100),
                                    sleep=state['sleep'])
    return dict(version=1, at=now_s, commands=changes)


def diff(old, new):
    changes = {k: v for k, v in new.items() if old.get(k) != v or k not in old}
    changes.update({k: None for k in old.keys()-new.keys()})
    return changes


def wave(row, frame, seed, pattern='wave'):
    w, h = row['width'], row['height']
    peak = round(255 * row['gain']/100)
    for y in range(row['y'], row['y'] + h):
        for x in range(row['x'], row['x'] + w):
            if pattern == 'bars':
                channel = (x//3+frame//5) % 3
                yield tuple(peak if i == channel else 0 for i in range(3))
            else:
                phase = (x*0.21+y*0.09-frame*.16+seed*.013) % math.tau
                yield tuple(round(peak*(.5+.5*math.sin(phase+t))) for t in (0, 2, 4))


def artnet(rgb, frame, base=0, channel=1):
    if not 1 <= channel <= 510 or not 0 <= base <= 32767 or len(rgb) % 3:
        raise ValueError('Invalid Art-Net frame')
    while rgb:
        count = min((513-channel)//3 * 3, len(rgb))
        data = bytes(channel-1)+rgb[:count]
        if len(data) % 2:
            data += bytes(1)
        if base > 32767:
            raise ValueError('Universe overflow')
        yield (b'Art-Net\0'+struct.pack('<H', 0x5000)+struct.pack('>HBB', 14, 1+frame%255, 0)
               +struct.pack('<H', base)+struct.pack('>H', len(data))+data)
        rgb, channel, base = rgb[count:], 1, base+1


def scale(image, w, h):
    """Letterbox to exact panel dimensions without distorting content."""
    from PIL import Image, ImageOps
    return ImageOps.pad(image.convert('RGB'), (w, h), method=Image.Resampling.LANCZOS, color='black')


def send_show(rows, args, sock):
    # Render a single phase for all devices, then send slow panels first.
    step = 1/args.fps
    start = time.monotonic() + max(.25, args.at-time.time())
    rows = sorted(rows, key=lambda p: -p['advance_ms'])
    previous = -1
    paused, stamp = set(), None
    width = max(p['x']+p['width'] for p in rows)
    height = max(p['y']+p['height'] for p in rows)
    if args.image:
        from PIL import Image
        if width*height > 2_000_000:
            raise ValueError('Canvas exceeds 2MP')
        with Image.open(args.image) as im:
            image = scale(im, width, height)
    for frame in range(args.seconds*args.fps):
        when = start+frame*step
        if time.monotonic() > when+step:
            continue
        if args.pause and args.pause.exists():
            changed = args.pause.stat().st_mtime_ns
            if changed != stamp:
                paused = set(args.pause.read_text(encoding='utf8').splitlines())
                stamp = changed
        else:
            paused, stamp = set(), None
        for row in rows:
            if row['name'] in paused:
                continue
            if args.image:
                x, y = row['x'], row['y']
                rgb = image.crop((x, y, x+row['width'], y+row['height'])).tobytes()
                rgb = rgb.translate(bytes(v*row['gain']//100 for v in range(256)))
            else:
                rgb = bytes(c for color in wave(row, frame, args.seed, args.mode) for c in color)
            time.sleep(max(0, when-row['advance_ms']/1000-time.monotonic()))
            if time.monotonic() > when+step:
                break
            if args.artnet is None:
                data, port = packets(rgb), 4048
            else:
                data, port = artnet(rgb, frame, args.artnet, args.channel), 6454
            for packet in data:
                sock.sendto(packet, (row['host'], port))
            previous = frame
    return previous


def timed_dispatch(rows,commands,at,clock=time.time,sleep=time.sleep,fetch=request):
    """Schedule independent requests against the same wall clock, not serial delays."""
    destinations=[r for r in rows if r['name'] in commands]
    if not destinations or not 0 < at-clock() <= 86400:
        raise ValueError('Select a future deadline within 24 hours')
    def send(row):
        target=at-row['advance_ms']/1000
        while (remaining:=target-clock())>0:
            sleep(min(remaining,10))
        # Do not replay a late command after the host has resumed from sleep.
        if clock()-at>2:
            raise TimeoutError('Missed the deadline')
        fetch(row['host'],'/cmd?'+urlencode(commands[row['name']]))
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(destinations)) as pool:
        list(pool.map(send,destinations))


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('group', type=Path)
    cli.add_argument('mode', choices=['status', 'watch', 'sync', 'wave', 'bars', 'clip', 'sleep'])
    cli.add_argument('--apply', action='store_true')
    cli.add_argument('--fps', type=int, choices=range(1, 31), default=12)
    cli.add_argument('--seconds', type=int, default=10)
    cli.add_argument('--seed', type=int, default=5)
    cli.add_argument('--at', type=int, default=0, help='Unix start time or desired power-off')
    cli.add_argument('--bind', type=local, help='Local IPv4 address for UDP')
    cli.add_argument('--pause', type=Path, help='UTF-8 text file with one paused name per line')
    cli.add_argument('--image', type=Path)
    cli.add_argument('--clip', type=Path)
    cli.add_argument('--artnet', type=int, help='First universe (Art-Net instead of DDP)')
    cli.add_argument('--channel', type=int, default=1)
    cli.add_argument('--only', help='Identify one panel using bars')
    cli.add_argument('--exact',action='store_true',help='Keep this PC running and send off at the absolute deadline')
    a = cli.parse_args()
    if a.exact and a.mode!='sleep':
        cli.error('Use --exact with sleep --at')
    if not 1 <= a.seconds <= 3600:
        cli.error('Use 1..3600 seconds')
    rows = layout(json.loads(a.group.read_text(encoding='utf8')))
    if a.only:
        rows = [row for row in rows if row['name'] == a.only]
        if not rows or a.mode != 'bars':
            cli.error('Use bars --only NAME')
    if a.mode == 'clip':
        if not a.clip or a.clip.suffix != '.565':
            cli.error('Specify --clip FILE.565')
        row = rows[0]
        with a.clip.open('xb') as f:
            f.write(bytes([row['width'], row['height'], 30]))
            for frame in range(30):
                f.write(pack(wave(row, frame, a.seed, 'bars'), '565'))
        return
    if a.mode in ('wave', 'bars'):
        if not a.apply:
            print('Dry run', [r['name'] for r in rows])
            return
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            if a.bind:
                sock.bind((a.bind, 0))
            send_show(rows, a, sock)
        return
    if a.mode == 'watch':
        old = {}
        for _ in range(a.seconds):
            new = {r['name']: json.loads(request(r['host'], '/state')) for r in rows}
            for name, current in new.items():
                changed = diff(old.get(name, {}), current)
                if changed:
                    print(json.dumps({name:changed}, ensure_ascii=False), flush=True)
            old = new
            time.sleep(1)
        return
    snap = inventory(rows)
    if a.mode == 'status':
        print(json.dumps(snap, indent=2, ensure_ascii=False))
        return
    if a.mode == 'sync':
        plan = mirror(rows, snap, int(time.time()))
    else:
        duration = math.ceil((a.at-time.time())/60)
        if not 1 <= duration <= 1440:
            cli.error('Set --at within the next 24 hours')
        if a.exact:
            if len(snap['active'])!=len(rows):
                cli.error('Not all group members are online')
            plan=dict(at=a.at,commands={row['name']:dict(off=1) for row in rows})
        else:
            plan = dict(commands={row['name']:dict(sleep=duration) for row in rows})
    print(json.dumps(plan, indent=2, ensure_ascii=False))
    if a.apply:
        if a.exact or (a.mode=='sync' and a.at):
            return timed_dispatch(rows,plan['commands'],a.at)
        for row in rows:
            if row['name'] in plan['commands']:
                request(row['host'], '/cmd?'+urlencode(plan['commands'][row['name']]))


if __name__ == '__main__':
    main()
