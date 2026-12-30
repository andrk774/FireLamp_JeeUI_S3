"""Loopback-only wizard. No shell, direct device access or file browsing."""
import http.server
import json
from pathlib import Path

import preserve

ROOT = Path(__file__).resolve().parent
HOST = '127.0.0.1:8791'
BOARDS = ['esp32S3_16MiB','esp32','esp32_lite']
FILES = {'/':'index.html','/usb.js':'usb.js','/bundle.js':'bundle.js','/images.json':'images.json'}
FILES.update({f'/{board}.bin':f'../{board}/factory.bin' for board in BOARDS})
BACKUPS = Path.home() / 'FireLamp-backups'


class Handler(http.server.BaseHTTPRequestHandler):
    timeout = 30

    def reply(self, data, mime, status=200, plan=None):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        if plan:
            self.send_header('X-FireLamp-Plan', json.dumps(plan))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get('Host') != HOST:
            return self.send_error(404)
        if self.path == '/ready':
            try:
                import littlefs
                ready = True
            except ImportError:
                ready = False
            return self.reply(json.dumps({'ready':ready}).encode(), 'application/json')
        if self.path not in FILES:
            return self.send_error(404)
        path = ROOT / FILES[self.path]
        if not path.is_file():
            return self.send_error(404)
        self.reply(path.read_bytes(), {'.html':'text/html; charset=utf-8','.js':'application/javascript',
                   '.json':'application/json'}.get(path.suffix, 'application/octet-stream'))

    def do_POST(self):
        if self.path != '/prepare':
            return self.send_error(404)
        target = self.headers.get('X-FireLamp-Profile')
        if (self.headers.get('Host') != HOST or self.headers.get('Origin') != 'http://'+HOST or
                self.headers.get('Content-Type') != 'application/octet-stream' or
                self.headers.get('Transfer-Encoding') or target not in BOARDS):
            return self.send_error(403)
        size = (16 if target == BOARDS[0] else 4)*1048576
        if self.headers.get('Content-Length') != str(size):
            return self.send_error(400)
        try:
            metadata, image = preserve.plan(ROOT.parent, target, self.rfile.read(size),
                                            self.headers.get('X-Flash-MD5'), BACKUPS)
        except preserve.Unsupported as exc:
            return self.reply(str(exc).encode(), 'text/plain; charset=utf-8', 422)
        except (OSError, KeyError, ValueError, TypeError):
            return self.reply('Проверьте комплект и место для резервной копии.'.encode(), 'text/plain; charset=utf-8', 422)
        self.reply(image, 'application/octet-stream', plan=metadata)


if __name__=='__main__':
    if not (ROOT / 'bundle.js').is_file() or not (ROOT / 'images.json').is_file():
        raise SystemExit('Запустите usb/start.py из распакованного комплекта прошивок ESP32.')
    with http.server.ThreadingHTTPServer(('127.0.0.1',8791),Handler) as httpd:
        print('http://127.0.0.1:8791/   Ctrl+C для выхода',flush=True)
        print('Папка личных копий', BACKUPS, flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
