"""Serve a FireLamp Studio tab locally. Optional DDP to one fixed private IPv4.

No settings are written to the lamp. Frame acceptance means that UDP was sent,
not that a controller displayed the scene. See doc/BALCONY.md before enabling.
"""
import argparse
from contextlib import ExitStack
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import secrets
import socket
import threading
import time

from fleet import local
from pixel_movie import packets, unpack


page = Path(__file__).resolve().parents[1] / 'doc/balcony/FireLamp-Studio.html'


class Signals:
    """One latest absolute sample, never a command queue."""
    def __init__(self):
        self.lock = threading.Lock()
        self.sequence = 0
        self.sample = None

    def feed(self, data):
        if not 0 < len(data) <= 256 or not data.endswith(b'\n'):
            return False
        try:
            line = data.decode('utf-8')
        except UnicodeDecodeError:
            return False
        match = re.fullmatch(r'([1-9][0-9]{0,2}) +([0-9a-zA-ZА-Яа-яЁё !.,:/-]+)\r?\n', line)
        if not match or not match[2].strip():
            return False
        with self.lock:
            self.time = time.monotonic()
            self.sequence += 1
            self.sample = dict(id=int(match[1]), raw=match[2].strip(), seq=self.sequence)
        return True

    def read(self, source):
        discard = False
        try:
            while True:
                data = source.readline(257)
                if not data:
                    break
                if not discard:
                    self.feed(data)
                discard = not data.endswith(b'\n')
        except (OSError, ValueError):
            print('Источник показаний отключён.', file=sys.stderr)

    def snapshot(self):
        with self.lock:
            if self.sample is None or time.monotonic()-self.time>4:
                return b'{}'
            return json.dumps(self.sample).encode()


class Studio(ThreadingHTTPServer):
    def __init__(self, host, width, height, brightness, sender, signals=None):
        self.signals = signals
        self.target = local(host) if host is not None else None
        if self.target and self.target.split('.')[-1] in ('0', '255'):
            raise ValueError('Укажите адрес одной лампы')
        if self.target and not (1 <= width <= 255 and 1 <= height <= 255 and width * height <= 480):
            raise ValueError('Допустимо 1–255 по каждой оси, до 480 LED всего')
        if not 1 <= brightness <= 5:
            raise ValueError('Допустимая яркость стенда 1–5 %')
        self.brightness = brightness
        self.size = (width, height)
        self.sender = sender
        self.lock = threading.Lock()
        self.last = None
        self.key = secrets.token_urlsafe(24)
        marker = 'const bridge=null;'
        template = page.read_text(encoding='utf-8')
        if template.count(marker) != 1:
            raise ValueError('Проверьте совместимость редактора и проигрывателя')
        config = json.dumps(dict(key=self.key, host=self.target, signals=signals is not None, w=width, h=height, brightness=brightness))
        self.html = template.replace(marker, 'const bridge=' + config + ';').encode()
        super().__init__(('127.0.0.1', 0), Handler)
        self.address = f'127.0.0.1:{self.server_port}'

    def deliver(self, frame):
        if not self.target:
            return 403
        if len(frame) != 2 + 2*self.size[0]*self.size[1] or tuple(frame[:2]) != self.size:
            return 422
        with self.lock:
            now = time.monotonic()
            if self.last is not None and now-self.last < .05:
                return 429
            self.last = now
            rgb = bytes(v*self.brightness//100 for pixel in unpack(frame[2:], '565') for v in pixel)
            for packet in packets(rgb):
                self.sender(packet, (self.target, 4048))
        return 204


class Handler(BaseHTTPRequestHandler):
    timeout = 3

    def log_message(self, *args):
        pass

    def reply(self, status, body=b'', mime='text/html; charset=utf-8'):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Security-Policy', "frame-ancestors 'none'; connect-src 'self'; base-uri 'none'")
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self):
        if self.path != '/' or self.headers.get('Host') != self.server.address:
            return self.reply(404)
        self.reply(200, self.server.html)

    def do_POST(self):
        srv = self.server
        if (self.path not in ('/input', '/frame') or self.headers.get('Host') != srv.address or
                self.headers.get('Origin') != 'http://' + srv.address or
                self.headers.get('X-Studio') != srv.key):
            return self.reply(403)
        if self.path == '/input':
            if (not srv.signals or self.headers.get('Content-Length') != '0' or
                    'Transfer-Encoding' in self.headers):
                return self.reply(403)
            return self.reply(200, srv.signals.snapshot(), 'application/json')
        if not srv.target:
            return self.reply(403)
        n = 2 + 2*srv.size[0]*srv.size[1]
        if (self.headers.get('Content-Length') != str(n) or 'Transfer-Encoding' in self.headers or
                self.headers.get('Content-Type') != 'application/octet-stream'):
            return self.reply(400)
        try:
            status = srv.deliver(self.rfile.read(n))
        except OSError:
            status = 503
        self.reply(status)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    source = cli.add_mutually_exclusive_group()
    source.add_argument('--stdin', action='store_true', help='Снимки датчиков по строке из stdin')
    source.add_argument('--serial', help='Порт платы измерений, 115200 бод, нужен pyserial')
    cli.add_argument('--lamp')
    cli.add_argument('--size', type=int, nargs=2, metavar=('WIDTH', 'HEIGHT'))
    cli.add_argument('--brightness', type=int, default=3)
    cli.add_argument('--apply', action='store_true', help='Разрешить живую передачу DDP из вкладки')
    args = cli.parse_args()
    if not (args.apply or args.serial or args.stdin):
        cli.error('Для макета откройте HTML. Для показаний используйте --stdin или --serial.')
    if len({bool(args.lamp), bool(args.size), args.apply}) != 1:
        cli.error('Для DDP задавайте вместе --lamp --size --apply')
    try:
        with ExitStack() as stack:
            udp = stack.enter_context(socket.socket(socket.AF_INET, socket.SOCK_DGRAM)) if args.apply else None
            signals = Signals() if args.stdin or args.serial else None
            with Studio(args.lamp, *(args.size or (0, 0)), args.brightness,
                        udp.sendto if udp else None, signals) as server:
                if signals:
                    source = os.fdopen(os.dup(sys.stdin.fileno()), "rb", buffering=0) if args.stdin else None
                    if args.serial:
                        import serial
                        source = stack.enter_context(serial.Serial(args.serial, 115200))
                    threading.Thread(target=signals.read, args=(source,), daemon=True).start()
                print(f'http://{server.address}/   Откройте на этом компьютере. Остановка Ctrl+C.', flush=True)
                server.serve_forever()
    except (ImportError, OSError, ValueError) as error:
        cli.error(str(error))
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
