"""Bounded, socket-free RGB8 receiver. All times here are integer microseconds."""
from collections import Counter, deque
from math import ceil
import statistics
import struct

PORTS = {'ddp': 4048, 'artnet': 6454, 'sacn': 5568}
DDP = struct.Struct('>BBBBIH')
ACN = b'\0\x10\0\0ASC-E1.17\0\0\0'
IDLE = 600_000


def wire_first(protocol, first, numbering='wire'):
    natural = int(protocol == 'sacn')
    if first is None:
        return natural
    base = {'wire': natural, 'zero': 0, 'one': 1}[numbering]
    if first < base or protocol == 'ddp':
        raise ValueError('Invalid first universe')
    return first - base + natural


def newer(seq, old, modulus):
    """DDP counts 1…15 and ArtDMX 1…255. Their zero disables sequencing."""
    if old is None:
        return True
    distance = (seq-old) % modulus
    return 0 < distance <= (modulus-1)//2


def budget(pixels, fps, mtu, sizes):
    if not 1 <= pixels <= 1024 or not 1 <= fps <= 60 or not 576 <= mtu <= 9000:
        raise ValueError('Use 1..1024 pixels, 1..60 fps and IPv4 MTU 576..9000')
    result = []
    for proto, header, step in [('artnet', 18, 510), ('sacn', 126, 510)] + [
            ('ddp', 10, size) for size in sizes]:
        if not 3 <= step <= 3072 or step % 3:
            raise ValueError('DDP payload must be a multiple of 3 in 3..3072')
        lengths = [min(step, pixels*3-i) for i in range(0, pixels*3, step)]
        ip = [28+header+n+(n%2 if proto == 'artnet' else 0) for n in lengths]
        # Untagged Ethernet: 14-byte header, 4 FCS, 8 preamble/SFD and 12 IFG.
        wire = sum(max(64, 18+n)+20 for n in ip)
        result.append(dict(protocol=proto, payload=step, packets=len(ip), last_rgb=lengths[-1],
                           rgb_bytes=pixels*3, ipv4_bytes=sum(ip), largest_ip=max(ip),
                           fits_mtu=max(ip) <= mtu, wire_bps=wire*8*fps if max(ip) <= mtu else None))
    return result



def summary(values):
    if not values:
        return {}
    samples = sorted(values)
    return {'samples': len(samples), 'median_ms': statistics.median(samples)/1000,
            'p95_ms': samples[ceil(.95*len(samples))-1]/1000}


class Receiver:
    """One configured source, one protocol. A completed image is immutable."""
    def __init__(self, protocol, pixels, emit, *, first=None, push='strict', art_sync=False, wait_ms=120):
        if protocol not in PORTS or not 1 <= pixels <= 1024 or not 10 <= wait_ms <= 500:
            raise ValueError('Invalid stream settings')
        if push not in ('strict', 'auto', 'complete') or (art_sync and protocol != 'artnet'):
            raise ValueError('Invalid boundary policy')
        self.protocol, self.emit, self.push, self.art_sync = protocol, emit, push, art_sync
        self.wait = wait_ms*1000
        self.size = pixels*3
        self.first = wire_first(protocol, None) if first is None else first
        self.count = ceil(pixels/170)
        if protocol == 'ddp':
            if self.first != 0:
                raise ValueError('DDP uses byte offsets')
        elif self.first < int(protocol == 'sacn') or self.first+self.count > (64000 if protocol == 'sacn' else 32768):
            raise ValueError('Universe outside protocol range')
        self.stats, self.durations = Counter(), deque(maxlen=2048)
        self.conflicts = deque(maxlen=32)
        self.sequence, self.pap = {}, {}
        self.sync_history = {}
        self.frame_priorities = {}
        self.cid = self.last = None
        self.clear()

    def clear(self):
        self.started = None
        self.pieces = {}
        self.tag = None
        self.coverage = 0
        self.sync = 0
        self.priority = 100

    def finish(self, now, permitted):
        if self.started is None:
            return
        if permitted and self.coverage == self.size:
            data = bytes(self.image)
            self.durations.append(now-self.started)
            self.stats['frames'] += 1
            if self.protocol == 'sacn':
                # clear() swaps out the dict, preserving the last complete frame.
                self.frame_priorities = self.pieces
            self.emit(now, data, self.priority)
        else:
            self.stats['discarded'] += 1
        self.clear()

    def leave(self, now):
        self.finish(now, False)
        self.cid = self.last = None
        self.sequence.clear()
        self.sync_history.clear()
        self.frame_priorities.clear()
        self.pap.clear()
        self.emit(now, None, 0)

    def expire(self, now):
        if self.started is not None and now >= self.started+self.wait:
            self.stats['timeouts'] += 1
            self.finish(self.started+self.wait, self.protocol == 'ddp' and self.push == 'auto')
        if self.last is not None and now >= self.last+IDLE:
            self.leave(self.last+IDLE)

    def ordered(self, key, seq, mod):
        if seq == 0 and mod != 256:
            self.sequence.pop(key, None)
            return True
        old = self.sequence.get(key)
        if not newer(seq, old, mod):
            self.stats['stale'] += 1
            return False
        if old is not None:
            self.stats['gaps'] += (seq-old) % mod - 1
        self.sequence[key] = seq
        return True

    def receive(self, now, packet):
        self.expire(now)
        self.stats['packets'] += 1
        self.stats['ipv4_bytes'] += len(packet)+28  # IPv4 without IP options or fragmentation
        if self.protocol == 'ddp':
            self.ddp(now, packet)
        elif self.protocol == 'sacn':
            self.sacn(now, packet)
        else:
            self.art(now, packet)

    def ddp(self, now, p):
        if len(p) < 10:
            self.stats['malformed'] += 1
            return
        flags, seq, kind, dest, pos, n = DDP.unpack_from(p)
        header = 14 if flags & 0x10 else 10
        if (flags & ~0x11 != 0x40 or kind not in (0, 11) or dest not in (1, 255)
                or seq > 15 or not n or n % 3 or pos % 3 or pos+n > self.size or len(p) != header+n):
            self.stats['malformed'] += 1
            return
        previous = self.sequence.get(0)
        if not self.ordered(0, seq, 15):
            return
        if pos and seq and previous is not None and (seq-previous) % 15 > 1:
            # A gap can hide the start of the next frame. Do not fill that gap
            # with data from the following frame, even if its offsets fit.
            self.finish(now, False)
        self.last = now
        tag = p[10:header]
        if not pos:
            # DDP has no frame ID. Byte zero starts the next image, even after a lost PUSH.
            self.finish(now, self.push == 'auto')
            self.image, self.mask = bytearray(self.size), bytearray(self.size)
            self.started, self.tag = now, tag
        if self.started is None or self.tag != tag:
            self.stats['orphans'] += 1
            return
        data = p[header:]
        conflicts = [i//3 for i, value in enumerate(data, pos) if self.mask[i] and self.image[i] != value]
        if conflicts:
            self.stats['overlaps'] += 1
            start = last = conflicts[0]
            for pixel in conflicts[1:]:
                if pixel > last+1:
                    self.conflicts.append([start, last])
                    start = pixel
                last = pixel
            self.conflicts.append([start, last])
            self.finish(now, False)
            return
        self.coverage += n-sum(self.mask[pos:pos+n])
        self.image[pos:pos+n], self.mask[pos:pos+n] = data, b'\1'*n
        if flags & 1:
            self.finish(now, True)
        elif self.push == 'complete' and self.coverage == self.size:
            self.finish(now, True)

    def dmx(self, now, universe, seq, data, priority=100, sync=0):
        k = universe-self.first
        if not 0 <= k < self.count:
            self.stats['outside'] += 1
            return
        size = min(510, self.size-510*k)
        if len(data) < size:
            self.stats['short'] += 1
            return
        sacn = self.protocol == 'sacn'
        if not self.ordered(k, seq, 256 if sacn else 255):
            return
        # Without an explicit sync command, require one shared sequence number.
        if self.started is not None:
            if self.sync != sync or k in self.pieces:
                self.finish(now, False)
            elif not sync and self.tag != seq:
                if (sacn or (seq and self.tag)) and not newer(seq, self.tag, 256 if sacn else 255):
                    self.stats['stale'] += 1
                    return
                self.finish(now, False)
        if self.started is None:
            self.started, self.tag, self.sync, self.priority = now, seq, sync, priority
            self.image = bytearray(self.size)
        self.last = now
        self.image[k*510:k*510+size] = data[:size]
        self.pieces[k] = priority
        # A whole frame may only claim the lowest priority of its universes.
        self.priority = min(self.priority, priority)
        self.coverage += size
        if not sync and self.coverage == self.size:
            self.finish(now, True)

    def art(self, now, p):
        if len(p) < 14 or p[:8] != b'Art-Net\0' or int.from_bytes(p[10:12], 'big') < 14:
            self.stats['malformed'] += 1
            return
        if p[8:10] == b'\x00\x52' and len(p) == 14:
            if self.art_sync:
                self.finish(now, True)
            return
        size = int.from_bytes(p[16:18], 'big')
        if p[8:10] != b'\x00\x50' or not 2 <= size <= 512 or size % 2 or len(p) != 18+size:
            self.stats['malformed'] += 1
            return
        self.dmx(now, int.from_bytes(p[14:16], 'little'), p[12], p[18:], sync=int(self.art_sync))

    def sacn(self, now, p):
        def u(i, n=2):
            return int.from_bytes(p[i:i+n], 'big')
        def layer(i):
            return u(i) == 0x7000 + len(p)-i
        if not 49 <= len(p) <= 638 or p[:16] != ACN or not layer(16) or not layer(38):
            self.stats['malformed'] += 1
            return
        cid = p[22:38]
        if self.cid is not None and self.cid != cid:
            self.stats['other_cid'] += 1
            return
        if u(18, 4) == 8 and u(40, 4) == 1 and len(p) == 49:
            # Track each synchronization stream even if the corresponding
            # levels were lost. A duplicate must not flush the next frame.
            address, seq = u(45), p[44]
            if not 1 <= address <= 63999:
                self.stats['malformed'] += 1
                return
            key = (cid, address)
            previous = self.sync_history.get(key)
            if previous and now-previous[0] < IDLE and not newer(seq, previous[1], 256):
                self.stats['stale'] += 1
                return
            self.sync_history.pop(key, None)
            if len(self.sync_history) >= 64:
                self.sync_history.pop(next(iter(self.sync_history)))
            self.sync_history[key] = now, seq
            if self.sync == address:
                self.finish(now, True)
            return
        if (len(p) < 126 or u(18, 4) != 4 or u(40, 4) != 2 or not layer(115)
                or p[117:123] != b'\x02\xa1\0\0\0\1' or u(123) != len(p)-125
                or p[125] not in (0, 0xdd) or p[108] > 200 or u(109) > 63999):
            self.stats['malformed'] += 1
            return
        if not self.first <= u(113) < self.first+self.count:
            self.stats['outside'] += 1
            return
        if p[112] & 0x80:
            self.stats['preview'] += 1
            return
        if p[112] & 0x40:
            if self.cid == cid:
                self.stats['terminated'] += 1
                self.leave(now)
            return
        if p[125] == 0xdd:
            # E1.31 per-address priorities. A short packet is never interpreted
            # as a zero priority for the omitted range.
            k = u(113)-self.first
            need = min(510, self.size-510*k)
            if len(p)-126 < need or any(v > 200 for v in p[126:]):
                self.stats['malformed'] += 1
            elif self.ordered(('pap', k), p[111], 256):
                self.pap[k] = now, p[126:126+need]
                self.cid, self.last = cid, now
                self.stats['priorities'] += 1
            return
        self.dmx(now, u(113), p[111], p[126:], p[108], u(109))
        if self.last == now:
            self.cid = cid

    def weights(self, now, priority):
        result = bytearray([priority])*self.size
        for k, level in self.frame_priorities.items():
            if level != priority:
                start = k*510
                result[start:start+510] = bytes([level])*min(510, self.size-start)
        for k, (stamp, data) in self.pap.items():
            if now-stamp < 2_500_000:
                result[k*510:k*510+len(data)] = data
        return result

    def report(self):
        return dict(counters=dict(self.stats), conflicting_pixels=list(self.conflicts),
                    assembly=summary(self.durations))


def poll_replies(request, address, first, count, active):
    """ArtPoll discovery for a configured controller. One bind page per output."""
    if (not 14 <= len(request) <= 22 or request[:10] != b'Art-Net\0\0\x20'
            or int.from_bytes(request[10:12], 'big') < 14 or request[12] & 0x20):
        return
    if not 1 <= count <= 7 or not 0 <= first <= 32768-count:
        raise ValueError('Invalid output ports')
    ip = bytes(map(int, address.split('.')))
    for k in range(count):
        universe = first+k
        reply = bytearray(239)
        reply[:10] = b'Art-Net\0\0\x21'
        reply[10:14] = reply[207:211] = ip
        struct.pack_into('<H', reply, 14, 6454)
        reply[17:20] = bytes([1, universe >> 8, (universe >> 4) & 15])
        reply[26:44] = b'FireLamp Relay'.ljust(18,b'\0')
        label = f'FireLamp RGB8 / {first}..{first+count-1} / output {k+1}'
        reply[44:108] = label.encode('ascii').ljust(64,b'\0')
        reply[108:172] = b'#0001 [0000] FireLamp'.ljust(64,b'\0')
        reply[173], reply[174], reply[182] = 1, 0x80, 0x80 if active else 0
        reply[190], reply[211], reply[212] = universe & 15, k+1, 0x08
        yield bytes(reply)
