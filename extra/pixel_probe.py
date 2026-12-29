"""Local optical registration, HUB75 row probes and paired LED budget fixture."""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import socket
import sys
import time
import zipfile

import numpy as np

from fleet import local
from pixel_movie import packets
import tv_bench as tv
from tv_bench import require


def dimensions(mode, size):
    w,h = size
    require(1 <= w <= 256 and 1 <= h <= 64 and w*h <= 4096, 'Use 1..4096 pixels')
    require(mode in ('rows','dots'), 'Select rows or dots')
    if mode == 'rows':
        require(w >= 8 and h >= 2, 'HUB75 requires at least eight columns and two rows')
        return h
    require(2 <= w*h <= 256, 'Split optical scans into panels of 2..256 pixels')
    return w*h


def permutation(doc, mode, size):
    count = dimensions(mode, size)
    require(isinstance(doc, dict) and doc.get('format')=='pixel-probe-1' and
            doc.get('mode')==mode and doc.get('size')==list(size), 'Reference shape mismatch')
    indices = doc.get('top_to_bottom')
    require(mode=='rows' and isinstance(indices,list) and all(type(n) is int for n in indices)
            and sorted(indices)==list(range(count)), 'Invalid row correction')
    return indices


def schedule(mode, size, value, correction=None):
    """Black lead-in, one probe per address separated by dark reference periods."""
    count = dimensions(mode, size)
    require(1 <= value <= 20, 'Green level 1..20')
    order = permutation(correction, mode, size) if correction is not None else range(count)
    w,h = size
    dark = bytes(w*h*3)
    yield None, dark, 1.
    for index in order:
        image = bytearray(dark)
        start, length = (index*w,w) if mode=='rows' else (index,1)
        for i in range(start, start+length):
            image[i*3+1] = value
        yield index, bytes(image), .25
        yield None, dark, .2
    yield None, dark, .5


def datagrams(rows):
    seq = 0
    for index, image, hold in rows:
        pieces = []
        for chunk in packets(image):
            seq = seq%15+1
            pieces.append(chunk[:1]+bytes([seq])+chunk[2:])
        yield index, pieces, hold


def export(rows, path):
    table = []
    with zipfile.ZipFile(path, 'x', compression=zipfile.ZIP_DEFLATED) as archive:
        for k, (index, pieces, hold) in enumerate(datagrams(rows)):
            names = []
            for j, raw in enumerate(pieces):
                name = f'{k:04d}-{j:02d}.ddp'
                archive.writestr(name, raw)
                names.append(name)
            table.append(dict(address=index, seconds=hold, packets=names))
        archive.writestr('timeline.json', json.dumps(table, indent=2))


def project(size, rows, host):
    tv.test_targets([host], [size], tv.request)
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        for index, pieces, hold in datagrams(rows):
            if index is not None:
                print(f'Address {index}', file=sys.stderr, flush=True)
            for blob in pieces:
                sock.sendto(blob, (host,4048))
                if len(pieces)>1:
                    time.sleep(.002)
            time.sleep(hold)


def locate(image, baseline, rows, threshold):
    # Work in green excess to reject a small global exposure drift.
    d = image.astype(np.float32)-baseline
    strength = d[:,:,1]-.35*(d[:,:,0]+d[:,:,2])
    mask = strength >= threshold
    if rows:
        line = np.mean(mask, axis=1) >= .42
        selected = np.where(line)[0]
        if not len(selected):
            return None
        require(np.ptp(selected) < max(7,mask.shape[0]*.16), 'Multiple bright bands')
        return (mask.shape[1]/2, float(np.mean(selected))+.5)
    y,x = np.where(mask)
    if len(x)<2:
        return None
    require(np.ptp(x) <= 30 and np.ptp(y) <= 30, 'Multiple spots or camera motion')
    weight = strength[mask]
    return float(np.average(x, weights=weight))+.5, float(np.average(y, weights=weight))+.5


def register(sequence, mode, size, box, threshold=16, tolerance=2., prior=None):
    count = dimensions(mode,size)
    require(3 <= threshold <= 200 and .5 <= tolerance <= 8, 'Bad threshold or pixel tolerance')
    x,y,right,bottom = tv.rectangle(box)
    if mode=='rows':
        require(bottom-y >= count*2, 'Use more of the frame for the panel')
    it = iter(sequence)
    try:
        base = np.median([tv.crop(next(it),box) for _ in range(3)],axis=0).astype(np.float32)
    except StopIteration:
        raise ValueError('Record dark lead-in') from None
    positions, samples, gaps = [], [], 0
    for image in it:
        point = locate(tv.crop(image,box),base,mode=='rows',threshold)
        if point:
            gaps = 0
            samples.append(point)
            continue
        gaps += 1
        if gaps < 2 or not samples:
            continue
        require(len(samples)>=2, 'Unstable spot, use a higher camera frame rate')
        pos = np.median(samples, axis=0)
        require(np.percentile(np.linalg.norm(samples-pos,axis=1),90) <= tolerance, 'Moving spot or missing gap')
        positions.append([round((float(pos[0])+x)/tv.SIZE[0],6),round((float(pos[1])+y)/tv.SIZE[1],6)])
        samples = []
        if len(positions)==count:
            break
    require(len(positions)==count, f'Only {len(positions)} of {count} probes. Check exposure and timing')
    arr = np.asarray(positions)*tv.SIZE
    neighbors = np.linalg.norm(arr[:,None,:]-arr[None,:,:],axis=2)
    np.fill_diagonal(neighbors,np.inf)
    require(neighbors.min() >= .9, 'Repeated address or unresolved pixels')
    result = dict(format='pixel-probe-1',mode=mode,size=list(size),points=positions)
    if mode=='rows':
        order = np.argsort(arr[:,1])
        gaps = np.diff(arr[order,1])
        require(max(gaps) < min(gaps)*2.5, 'Inconsistent pitch. Check alignment or panel layout')
        result['top_to_bottom'] = order.tolist()
        result['ascending'] = result['top_to_bottom']==list(range(count))
    if prior is not None:
        require(isinstance(prior,dict) and prior.get('format')==result['format'] and
                prior.get('size')==result['size'] and prior.get('mode')==mode, 'Different scan geometry')
        saved = np.asarray(prior.get('points'), dtype=float)
        require(saved.shape==arr.shape and np.all((saved>=0)&(saved<=1)), 'Bad saved coordinates')
        distances = np.linalg.norm(arr[:,None,:]-saved[None,:,:]*tv.SIZE,axis=2)
        result['same_order'] = bool(np.array_equal(np.argmin(distances,axis=1),np.arange(count)) and
                                    distances.diagonal().max() <= tolerance)
        result['max_error_px'] = round(float(distances.diagonal().max()), 3)
    return result


def shares(total, left):
    limits = left,total-left
    require(all(type(v) is int and 48<=v<=120 for v in limits), 'Each share must be 48..120 mA')
    return limits


def exchange(port, command, expected):
    port.write(command.encode('ascii')+b'\n')
    for _ in range(4):
        line = port.readline().strip()
        if line==expected:
            return
        if not line:
            break
    raise RuntimeError('PixelDeck acknowledgement missing')


def drive(ports, limits, seconds, sleep=time.sleep):
    for port in ports:
        exchange(port, 'IDENTIFY', b'PIXELDECK ready 1')
    try:
        for port in ports:
            exchange(port, 'PAIR', b'pair ready')
        for _ in range(seconds*3):
            for port, share in zip(ports, limits):
                exchange(port, f'LIMIT {share}', b'lease accepted')
            sleep(1/3)
    finally:
        for port in ports:
            try:
                port.write(b'STOP\n')
            except OSError:
                pass  # The fixture enforces a local timeout, even after unplug.


def coordinate(paths, limits, seconds):
    import serial
    require(len(set(paths))==2 and all('://' not in p for p in paths),'Two separate local serial ports required')
    with ExitStack() as stack:
        ports = [stack.enter_context(serial.Serial(path,115200,timeout=.25,write_timeout=.25))
                 for path in paths]
        time.sleep(2)
        for port in ports:
            port.reset_input_buffer()
        drive(ports, limits, seconds)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest='action')
    sender = commands.add_parser('show')
    viewer = commands.add_parser('scan')
    for cmd in (sender,viewer):
        cmd.add_argument('mode',choices=['rows','dots'])
        cmd.add_argument('--panel',nargs=2,type=int,required=True)
    sender.add_argument('--approve',type=Path,help='Use inspected HUB75 map for this test only')
    sender.add_argument('--level',type=int,default=16)
    sender.add_argument('--archive',type=Path)
    sender.add_argument('--host',type=local)
    sender.add_argument('--apply',action='store_true')
    viewer.add_argument('source',type=Path)
    viewer.add_argument('--box',nargs=4,type=float,default=[0,0,1,1])
    viewer.add_argument('--threshold',type=int,default=16)
    viewer.add_argument('--tolerance',type=float,default=2.)
    viewer.add_argument('--save',type=Path,required=True)
    viewer.add_argument('--compare',type=Path)
    pair = commands.add_parser('pair')
    pair.add_argument('--ports',nargs=2)
    pair.add_argument('--total',type=int,default=180)
    pair.add_argument('--left',type=int,default=90)
    pair.add_argument('--seconds',type=int,default=8)
    pair.add_argument('--apply',action='store_true')
    args = parser.parse_args()
    try:
        if args.action=='pair':
            limits = shares(args.total,args.left)
            require(1<=args.seconds<=20,'Use 1..20 seconds')
            require(bool(args.ports)==args.apply,'Serial operation requires --ports and --apply')
            if args.apply:
                coordinate(args.ports, limits, args.seconds)
            result = dict(shares_ma=limits,fallback_ma=[48,48],applied=args.apply)
        elif args.action=='show':
            approved = tv.data(args.approve) if args.approve else None
            rows = list(schedule(args.mode,args.panel,args.level,approved))
            require(bool(args.host)==args.apply and not (args.archive and args.apply),
                    'Use --host with --apply, or --archive separately')
            if args.apply:
                project(args.panel,rows,args.host)
            elif args.archive:
                export(rows,args.archive)
            result = dict(addresses=dimensions(args.mode,args.panel),
                          seconds=round(sum(r[2] for r in rows),2), sent=args.apply)
        else:
            prior = tv.data(args.compare) if args.compare else None
            result = register(tv.frames(args.source,12000),args.mode,args.panel,args.box,
                              args.threshold,args.tolerance,prior)
            with args.save.open('x',encoding='utf-8') as f:
                json.dump(result,f,indent=2)
        print(json.dumps(result,indent=2,allow_nan=False))
    except (OSError,ValueError,TypeError,KeyError,RuntimeError,ImportError) as exc:
        parser.error(str(exc))


if __name__=='__main__':
    main()
