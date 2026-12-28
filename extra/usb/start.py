"""Serve the bundled flasher on loopback only. No shell, upload or directory listing."""
import http.server
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BOARDS = ['esp32S3_16MiB','esp32','esp32_lite']
FILES = {'/':'index.html','/usb.js':'usb.js','/bundle.js':'bundle.js','/images.json':'images.json'}
FILES.update({f'/{board}.bin':f'../{board}/factory.bin' for board in BOARDS})

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Host')!='127.0.0.1:8791' or self.path not in FILES:
            return self.send_error(404)
        path=ROOT/FILES[self.path]
        if not path.is_file():
            return self.send_error(404)
        data=path.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type',{'.html':'text/html; charset=utf-8','.js':'application/javascript','.json':'application/json'}.get(path.suffix,'application/octet-stream'))
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

if __name__=='__main__':
    with http.server.HTTPServer(('127.0.0.1',8791),Handler) as httpd:
        print('http://127.0.0.1:8791/   Ctrl+C для выхода',flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
