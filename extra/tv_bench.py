"""Local TV installation and camera timing lab. Only --apply contacts an idle Pro."""
import argparse
import io
import json
import math
from pathlib import Path
import socket
import sys
import statistics
import subprocess
import time
import zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageOps

from fleet import local, request
from integration import idle, load
from pixel_movie import packets

SIZE = (320, 180)
CORNERS = ['TL', 'TR', 'BR', 'BL']


def require(condition, message):
    if not condition:
        raise ValueError(message)


def rectangle(box):
    x, y, r, b = box
    require(0 <= x < r <= 1 and 0 <= y < b <= 1, 'Box must be normalized left top right bottom')
    coords = [round(v * SIZE[i % 2]) for i, v in enumerate(box)]
    require(coords[2]-coords[0] >= 4 and coords[3]-coords[1] >= 4, 'Region too small')
    return coords


def crop(image, box):
    x, y, r, b = rectangle(box)
    return image[y:b, x:r]


def frames(path, limit):
    """Exactly one sample per source frame. Camera rate is supplied separately."""
    require(1 <= limit <= 12000, 'Use 1..12000 samples')
    if path.is_dir():
        names = sorted(f for f in path.iterdir() if f.suffix.lower() in {'.png', '.jpg', '.jpeg'})
        require(names, 'No PNG/JPEG frames')
        for name in names[:limit]:
            require(name.is_file() and not name.is_symlink(), 'Local image files only')
            with Image.open(name, formats=('PNG', 'JPEG')) as image:
                require(image.width*image.height <= 36000000, 'Image too large')
                rgb = ImageOps.exif_transpose(image).convert('RGB')
                yield np.asarray(rgb.resize(SIZE, Image.Resampling.BILINEAR))
        return
    demuxers = {'.mp4': 'mov', '.mov': 'mov', '.webm': 'matroska', '.mkv': 'matroska'}
    fmt = demuxers.get(path.suffix.lower())
    require(fmt and path.is_file(), 'Use a local MP4, MOV, WebM, MKV or image folder')
    cmd = ['ffmpeg', '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe',
           '-threads', '2', '-f', fmt, '-i', str(path.resolve()), '-map', '0:v:0',
           '-an', '-sn', '-dn', '-threads', '1', '-vf', 'scale=320:180', '-vsync', '0',
           '-frames:v', str(limit), '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1']
    size = SIZE[0]*SIZE[1]*3
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
        try:
            for i in range(limit):
                block = proc.stdout.read(size)
                if not block:
                    require(i > 0, 'No camera samples')
                    break
                require(len(block) == size, 'Truncated video')
                yield np.frombuffer(block, dtype=np.uint8).reshape(SIZE[1], SIZE[0], 3)
            require(proc.wait(timeout=10) == 0, 'Video decode failed')
        finally:
            if proc.poll() is None:
                proc.kill()


def luminance(rgb):
    return rgb @ np.array([.2126, .7152, .0722], dtype=np.float32)


def edges(rgb, box):
    """Search for sustained contrast towards the screen interior on all four edges."""
    x, y, r, b = rectangle(box)
    require(r-x >= 80 and b-y >= 50, 'Use a larger TV reference')
    gray = luminance(rgb)
    result = []
    for plane, start, end, left, right in ((gray, y, b, x, r), (gray.T, x, r, y, b)):
        margin = (end-start)//5
        section = plane[start+margin:end-margin]
        radius = round((right-left)*.12)
        for border, sign in ((left, 1), (right, -1)):
            lo, hi = max(2, border-radius), min(plane.shape[1]-2, border+radius)
            gradient = sign*(section[:, lo+1:hi+2]-section[:, lo-2:hi-1])
            # An isolated title or moving object should not drag the fitted border.
            strength = np.percentile(gradient, 25, axis=0)
            best = np.argmax(strength)
            if strength[best] < 25:
                return None
            result.append(int(best)+lo)
    return [result[i]/SIZE[k % 2] for k, i in enumerate((0, 2, 1, 3))]


def calibrate(sequence, guess):
    fits = [row for frame in sequence if (row := edges(frame, guess))]
    require(len(fits) >= 3, 'Capture at least three bright reference frames with visible borders')
    ref = np.median(fits, axis=0)
    require(np.max(np.std(fits, axis=0)) < .012, 'Unstable calibration. Fix the camera first')
    return {'format': 'firelamp-tv-1', 'box': ref.tolist(), 'samples': len(fits)}


def drift(sequence, ref, threshold=.025):
    require(isinstance(ref, dict) and ref.get('format') == 'firelamp-tv-1', 'Wrong reference')
    box = ref.get('box')
    require(isinstance(box, list) and len(box)==4 and all(type(c) in (float, int) for c in box),
            'Invalid saved box')
    rectangle(box)
    require(.01 <= threshold <= .1, 'Shift threshold 0.01..0.10')
    n = seen = run = 0
    peak = 0
    alarm = None
    for n, image in enumerate(sequence, 1):
        current = edges(image, box)
        if not current:
            run = 0
            continue
        seen += 1
        shift = max(abs(a-b) for a, b in zip(current, box))
        peak = max(peak, shift)
        run = run+1 if shift > threshold else 0
        if run >= 3 and alarm is None:
            alarm = n-2
    status = ('recalibrate' if alarm else 'stable' if seen >= max(3, n*.7) else 'insufficient')
    return dict(status=status, first_shifted_frame=alarm, visible=seen, total=n,
                max_shift_percent=round(peak*100, 2))


def changes(series):
    lo, hi = np.percentile(series, [10, 90])
    require(hi-lo >= 10, 'Insufficient brightness variation')
    prev = series[0] > (lo+hi)*.5
    for i, val in enumerate(series[1:-1], 1):
        threshold = lo+(.35 if prev else .65)*(hi-lo)
        if ((not prev and min(val, series[i+1]) >= threshold) or
                (prev and max(val, series[i+1]) <= threshold)):
            prev = not prev
            yield i, bool(prev)


def latency(sequence, source, wall, fps, window_ms):
    require(1 <= fps <= 1000 and 1 <= window_ms <= 2000, 'Invalid frame rate or latency window')
    x, y, r, b = rectangle(source)
    u, v, w, h = rectangle(wall)
    require(x >= w or r <= u or y >= h or b <= v, 'Use disjoint screen and wall boxes')
    samples = [[float(np.median(luminance(crop(im, region)))) for region in (source, wall)]
               for im in sequence]
    require(len(samples) >= 10, 'Clip too short')
    screen, halo = [list(changes(s)) for s in zip(*samples)]
    delays = []
    for i, (start, up) in enumerate(screen):
        end = screen[i+1][0] if i+1 < len(screen) else len(samples)
        matches = [t for t, rising in halo if start <= t < end and
                   rising == up and (t-start)*1000 <= window_ms*fps]
        if len(matches) == 1:
            delays.append(round((matches[0]-start)*1000/fps, 3))
    require(len(delays) >= 3, 'Need three unambiguous matching transitions')
    return dict(median_ms=statistics.median(delays), p90_ms=round(float(np.percentile(delays, 90)), 3),
                samples_ms=delays, unmatched=len(screen)-len(delays),
                camera_step_ms=round(1000/fps, 3))


def code(index):
    # Two reference cells, ten Gray-code cells, parity, reversed reference cells.
    require(0 <= index <= 1023, 'Index outside 10 bits')
    g = index ^ (index >> 1)
    bits = [(g >> i) & 1 for i in range(10)]
    return [0, 1, *bits, sum(bits) % 2, 1, 0, 1]


def decode(rgb, stripe):
    row = luminance(crop(rgb, stripe))
    require(row.shape[1] >= 96, 'Fill at least 30% of the view with the code strip')
    scale = row.shape[1]/16
    cells = [float(np.median(row[:, round((i+.25)*scale):round((i+.75)*scale)])) for i in range(16)]
    black, white = max(cells[0], cells[14]), min(cells[1], cells[13], cells[15])
    if white-black < 10:
        return None
    mid = (black+white)/2
    if any(abs(c-mid) < (white-black)*.15 for c in cells):
        return None
    bits = [int(c > mid) for c in cells]
    g = sum(bit << i for i, bit in enumerate(bits[2:12]))
    value = 0
    while g:
        value ^= g
        g >>= 1
    return value if code(value) == bits else None


def telemetry(state):
    require(isinstance(state, dict), 'Invalid state')
    video = state.get('video')
    require(isinstance(video, dict) and video.get('protocol') == 'DDP' and
            type(video.get('fps')) is int and 0 < video['fps'] <= 1000 and
            video.get('receiving') is True, 'Capture video.fps during active DDP reception')
    return {key: video.get(key) for key in ('fps', 'lost', 'partial', 'stale')}


def compare(sequence, stripe, fps, rate, state):
    require(1 <= rate <= 60 and 3*rate <= fps <= 1000, 'Film at least three samples per update')
    fw = telemetry(state)
    ids = [decode(frame, stripe) for frame in sequence]
    runs = []
    invalid = 0
    for i, value in enumerate(ids):
        if value is None:
            invalid += 1
        elif not runs or value != runs[-1][0]:
            runs.append([value, i, i])
        else:
            runs[-1][2] = i
    require(len(runs) >= 4, 'Not enough distinct valid codes')
    require(all(b[0] > a[0] for a,b in zip(runs, runs[1:])), 'Film one forward run without restarts')
    missing, uncertain, repeats = [], [], []
    period = fps/rate
    for k, ((a, start, end), (b, after, _)) in enumerate(zip(runs, runs[1:])):
        if b > a+1:
            (uncertain if after-end > 1 else missing).extend(range(a+1, b))
        if k and end-start+1 >= period*1.6 and None not in ids[start:end+1]:
            repeats.append({'code': a, 'extra_periods': round((end-start+1)/period)-1})
    measured = (len(runs)-1)*fps/(runs[-1][1]-runs[0][1])
    return dict(firmware=fw, visible_fps=round(measured, 2), delta_fps=round(measured-fw['fps'], 2),
                commanded_fps=rate, missed_codes=missing, ambiguous_gaps=uncertain,
                held=repeats, invalid_samples=invalid, first=runs[0][0], last=runs[-1][0],
                distinct=len(runs), camera_frames=len(ids))


def wall_gains(observations):
    """Dark reference followed by at least three increasing neutral samples."""
    rgb = np.asarray(observations, dtype=float)
    require(rgb.ndim == 2 and rgb.shape[1] == 3 and 4 <= len(rgb) <= 30 and
            np.all((rgb >= 0) & (rgb < 250)) and np.all(np.diff(rgb, axis=0) >= 3),
            'Use a dark reading and three or more increasing neutral RGB readings without clipping')
    channels = rgb[1:]-rgb[0]
    # Reduce the stronger channels only. No increase in the LED power budget.
    ratio = channels.min(axis=1, keepdims=True) / channels
    require(np.max(np.ptp(ratio, axis=0)) < .20, 'Inconsistent wall readings')
    return np.maximum(.5, np.median(ratio, axis=0))


def halves(image, box, gains, peak):
    rgb = crop(image, box)
    side = rgb.shape[1]//2
    return [bytes(np.rint(np.mean(area, axis=(0, 1))*gain*peak/255).astype(np.uint8))
            for area, gain in zip([rgb[:, :side], rgb[:, -side:]], gains)]


def split(sequence, box, sizes, gains, peak):
    for i, image in enumerate(sequence):
        colors = halves(image, box, gains, peak)
        yield {'sample': i}, [color*n for color, n in zip(colors, sizes)]


def perimeter(sides, start, reverse):
    require(len(sides) == 4 and min(sides) > 0 and sum(sides) <= 480, 'Four sides, 1..480 LEDs total')
    anchors = [(32, 24), (368, 24), (368, 216), (32, 216)]
    points = []
    for side, count in enumerate(sides):
        a, b = anchors[side], anchors[(side+1) % 4]
        for i in range(count):
            xy = [round(x+(y-x)*i/count) for x,y in zip(a,b)]
            points.append(dict(xy=xy, corner=CORNERS[side] if not i else None))
    first = sum(sides[:CORNERS.index(start)])
    return [points[(first+(-i if reverse else i)) % len(points)] for i in range(len(points))]


def chase(points, peak):
    for i, p in enumerate(points):
        rgb = bytearray(len(points)*3)
        rgb[i*3:i*3+3] = bytes((peak, peak//2, 0) if p['corner'] else (0, peak, peak//2))
        yield {'led':i+1, **p}, [bytes(rgb)]


def sequence_codes(count, width, height, peak):
    require(8 <= count <= 1024 and width > 0 and width%16 == 0 and height > 0 and
            width*height <= 480, '8..1024 codes, width multiple of 16, up to 480 LEDs')
    for i in range(count):
        row = b''.join(bytes([v*peak])*(3*(width//16)) for v in code(i))
        yield {'code':i}, [row*height]


def pattern_preview(label, images):
    im = Image.new('RGB', (400, 240), '#0a1925')
    draw = ImageDraw.Draw(im)
    if 'led' in label:
        draw.rectangle((32,24,368,216), outline='#396275', width=2)
        for i, point in enumerate(((30,10),(362,10),(362,222),(30,222))):
            draw.text(point, CORNERS[i], fill='#c8e9f4')
        x,y = label['xy']
        draw.ellipse((x-6,y-6,x+6,y+6), fill='#ffd235' if label['corner'] else '#43e8a1')
        draw.text((145,112), f"LED {label['led']}  {label['corner'] or ''}", fill='white')
    elif 'code' in label:
        for i, bit in enumerate(code(label['code'])):
            draw.rectangle((i*25, 90, i*25+24, 149), fill='#999999' if bit else 'black')
        draw.text((160, 180), f"ID {label['code']}", fill='white')
    else:
        for i, data in enumerate(images):
            color = tuple(min(255, v*8) for v in data[:3])
            draw.rectangle((200*i, 24, 200*i+199, 216), fill=color)
            draw.text((80+200*i, 220), 'L' if not i else 'R', fill='white')
    return im


def ddp_frame(data, index):
    require(0 < len(data) <= 1440 and len(data)%3 == 0, 'Use 1..480 RGB pixels')
    packet = bytearray(next(packets(data)))
    packet[1] = index%15+1
    return bytes(packet)


def archive(path, rows, rate):
    """Each target gets one complete DDP datagram per frame. No video retained."""
    record = dict(fps=rate, samples=[])
    with zipfile.ZipFile(path, 'x', compression=zipfile.ZIP_DEFLATED) as out:
        for i, (label, images) in enumerate(rows):
            record['samples'].append(label)
            for channel, data in enumerate(images):
                out.writestr(f'{i:04d}-{channel}.ddp', ddp_frame(data, i))
            buf = io.BytesIO()
            pattern_preview(label, images).save(buf, 'PNG')
            out.writestr(f'{i:04d}.png', buf.getvalue())
        require(record['samples'], 'No frames')
        out.writestr('manifest.json', json.dumps(record, indent=2))
        out.writestr('index.html', """<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FireLamp · ТВ</title><style>body{background:#0a1925;color:#ceeaf9;font:18px system-ui;
text-align:center;margin:4vh auto;width:min(95vw,680px)}img,input{width:100%}button{padding:12px;
font:inherit;background:#78efd7;border:0;border-radius:10px;color:#142633}</style>
<h1>FireLamp · ТВ</h1><img id="picture" src="0000.png" alt="Контрольный кадр">
<p id="status" aria-live="polite"></p><input type="range" min="0" value="0" aria-label="Кадр">
<button>Показать один проход</button>
<p>Локальный просмотр без передачи на лампу. Уровни цветов увеличены для наглядности.</p>
<script>
const lengthFrames=COUNT, slider=document.querySelector('input'), btn=document.querySelector('button');
slider.max=lengthFrames-1;
let id;
function render(){document.querySelector('img').src=slider.value.padStart(4,'0')+'.png';
document.querySelector('#status').textContent='Кадр '+(+slider.value+1)+' / '+lengthFrames}
function stop(){clearInterval(id);id=null;btn.textContent='Показать один проход'}
btn.onclick=()=>{if(id)return stop();slider.value=0;render();btn.textContent='Остановить';
id=setInterval(()=>{if(+slider.value>=lengthFrames-1)return stop();slider.stepUp();render()},MS)};
slider.oninput=()=>{stop();render()};render();
</script></html>""".replace('COUNT', str(len(record['samples']))).replace('MS', str(max(200, round(1000/rate)))))
    return dict(frames=len(record['samples']), fps=rate, sent=False)


def test_targets(hosts, sizes, fetch):
    require(len(hosts)==len(sizes) and len(set(hosts))==len(hosts), 'Specify one unique address per output')
    for host, size in zip(hosts, sizes):
        local(host)
        require(not host.endswith(('.0', '.255')), 'Use an individual LAN address')
        state = load(host, fetch)
        require(isinstance(state, dict) and isinstance(state.get('video'), dict), 'Invalid /state')
        idle(state)
        require(state.get('profile')=='FireLamp Pro' and state.get('pwr') is True and
                state.get('video', {}).get('blocked') is False, 'Use an idle, powered Pro with video enabled')
        require((state.get('width'), state.get('height')) == tuple(size), 'Check controller dimensions')


def send(rows, sizes, hosts, rate, capture=False, fetch=request, socket_factory=None):
    test_targets(hosts, sizes, fetch)
    with (socket_factory or socket.socket)(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        stamp = time.monotonic()
        count = 0
        for count, (label, images) in enumerate(rows, 1):
            wait = stamp+(count-1)/rate-time.monotonic()
            require(wait >= -1/rate, 'Host playback fell behind, repeat at a lower rate')
            time.sleep(max(0, wait))
            for host, image in zip(hosts, images):
                sock.sendto(ddp_frame(image, count-1), (host, 4048))
            if label.get('corner'):
                print(f"LED {label['led']} · {label['corner']}", file=sys.stderr, flush=True)
        result = dict(frames=count, fps=rate, sent=True)
        if capture:
            # Read after sending the final pattern, while the receiver still reports activity.
            result['video'] = dict(protocol='DDP', receiving=True, **telemetry(load(hosts[0], fetch)))
        return result


def data(path):
    require(path and path.is_file() and path.stat().st_size <= 131072, 'Use a small local JSON document')
    return json.loads(path.read_text(encoding='utf-8'))


def output(args):
    require(1 <= args.peak <= 32, 'Peak must be between 1 and 32')
    rate = args.rate
    require(math.isfinite(rate) and 1 <= rate <= 60, 'Rate must be 1..60')
    if args.mode=='chase':
        points = perimeter(args.sides, args.start, args.reverse)
        rows = list(chase(points, args.peak))
        targets = [args.panel or (len(points), 1)]
        require(min(targets[0]) > 0 and math.prod(targets[0]) == len(points), 'Panel must match perimeter')
    elif args.mode=='pattern':
        targets = [args.panel]
        rows = list(sequence_codes(args.count, *args.panel, args.peak))
        if args.apply:
            require(args.count/rate >= 3, 'Use at least three seconds to read firmware statistics')
    else:
        targets = [args.left, args.right]
        require(all(min(t) > 0 and math.prod(t) <= 480 for t in targets), '1..480 LEDs on each side')
        gains = [wall_gains(data(path)) if path else np.ones(3) for path in
                 [args.left_wall, args.right_wall]]
        require(1 <= args.limit <= 1024, 'Use at most 1024 split frames')
        rows = list(split(frames(args.source, args.limit), args.screen, [math.prod(t) for t in targets],
                          gains, args.peak))
    if args.apply:
        require(args.host and not args.archive, 'Use --host and --apply separately from --archive')
        require(len(rows)/rate <= 120, 'Shorten the test to two minutes or less')
        return send(rows, targets, args.host, rate, args.mode == 'pattern')
    require(not args.host, 'Dry run does not use lamp addresses')
    if args.archive:
        return archive(args.archive, rows, rate)
    return dict(frames=len(rows), fps=rate, dimensions=targets, sent=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    choices = parser.add_subparsers(dest='mode', required=True)
    for key in ('calibrate', 'drift', 'lag', 'read', 'split', 'chase', 'pattern'):
        p = choices.add_parser(key)
        if key not in ('chase', 'pattern'):
            p.add_argument('source', type=Path)
            p.add_argument('--limit', type=int, default=256 if key=='split' else 3000)
        if key in ('calibrate', 'lag', 'split'):
            p.add_argument('--screen', type=float, nargs=4, required=True)
        if key in ('lag', 'read'):
            p.add_argument('--fps', type=float, required=True, help='Actual camera capture rate')
        if key in ('split', 'chase', 'pattern', 'read'):
            p.add_argument('--rate', type=float, default=8 if key=='chase' else 20)
        if key in ('split', 'chase', 'pattern'):
            p.add_argument('--archive', type=Path)
            p.add_argument('--apply', action='store_true')
            p.add_argument('--host', nargs='+', type=local)
            p.add_argument('--peak', type=int, default=18)
        if key=='calibrate':
            p.add_argument('--save', type=Path, required=True)
        elif key=='drift':
            p.add_argument('--reference', type=Path, required=True)
            p.add_argument('--threshold', type=float, default=.025)
        elif key=='lag':
            p.add_argument('--wall', type=float, nargs=4, required=True)
            p.add_argument('--window-ms', type=int, default=600)
        elif key=='read':
            p.add_argument('--stripe', type=float, nargs=4, required=True)
            p.add_argument('--state', type=Path, required=True)
        elif key=='chase':
            p.add_argument('--sides', type=int, nargs=4, required=True)
            p.add_argument('--start', choices=CORNERS, default='TL')
            p.add_argument('--reverse', action='store_true')
            p.add_argument('--panel', type=int, nargs=2)
        elif key=='pattern':
            p.add_argument('--panel', type=int, nargs=2, default=[16, 16])
            p.add_argument('--count', type=int, default=160)
        elif key=='split':
            for side in ('left','right'):
                p.add_argument('--'+side, type=int, nargs=2, required=True)
                p.add_argument('--'+side+'-wall', type=Path)
    args = parser.parse_args()
    try:
        if args.mode in ('chase', 'pattern', 'split'):
            result = output(args)
        else:
            source = frames(args.source, args.limit)
            if args.mode == 'calibrate':
                result = calibrate(source, args.screen)
                with args.save.open('x', encoding='utf-8') as f:
                    json.dump(result, f)
            elif args.mode == 'drift':
                result = drift(source, data(args.reference), args.threshold)
            elif args.mode == 'lag':
                result = latency(source, args.screen, args.wall, args.fps, args.window_ms)
            else:
                result = compare(source, args.stripe, args.fps, args.rate, data(args.state))
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
    except (OSError, KeyError, ValueError, TypeError, RuntimeError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))


if __name__=='__main__':
    main()
