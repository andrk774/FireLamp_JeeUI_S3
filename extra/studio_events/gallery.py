"""Optional shared album for Studio #238. Use on a trusted local network only."""
import argparse
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address, IPv4Network
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3

PAGE = Path(__file__).resolve().parents[2] / "doc/balcony/FireLamp-Studio.html"
NETWORKS = tuple(map(IPv4Network, ("127.0.0.0/8", "192.168.0.0/16", "172.16.0.0/12", "10.0.0.0/8")))
STROKE = re.compile(rb"c[0-5] (?:[0-9]|1[0-5]),(?:[0-9]|1[01])(?: (?:[0-9]|1[0-5])[,/](?:[0-9]|1[01])){1,49}")


def valid_stroke(data):
    if not STROKE.fullmatch(data):
        return False
    return len({tuple(re.split(rb"[,/]", point)) for point in data.split()[1:]}) > 1


def album(db, stroke=None):
    with closing(sqlite3.connect(db)) as conn, conn:
        if stroke:
            conn.execute("BEGIN IMMEDIATE")
        entries = [row[0] for row in conn.execute("SELECT drawing FROM album ORDER BY rowid")]
        if not stroke or stroke in entries:
            return 200, entries
        if len(entries) >= 120:
            return 409, []
        conn.execute("INSERT INTO album VALUES (?)", (stroke,))
        return 201, entries + [stroke]


class Handler(BaseHTTPRequestHandler):
    timeout = 6

    def log_message(self, *_):
        pass  # Keep guest addresses and request data out of logs.

    def reply(self, status, data=b"", mime="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "connect-src 'self'; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.reply(403)
        if self.path == "/" and self.command == "GET":
            return self.reply(200, self.server.page, "text/html")
        if self.path != "/album":
            return self.reply(404)
        auth = self.headers.get("Authorization", "").encode("latin-1")
        if not secrets.compare_digest(auth, self.server.authorization):
            return self.reply(403)
        stroke = None
        if self.command == "POST":
            if self.headers.get("Origin") != "http://" + self.server.host:
                return self.reply(403)
            size = self.headers.get("Content-Length", "")
            if ("Transfer-Encoding" in self.headers or not re.fullmatch("[0-9]{1,3}", size)
                    or not 1 <= int(size) <= 302 or self.headers.get_content_type() != "text/plain"):
                return self.reply(400)
            body = self.rfile.read(int(size))
            if len(body) != int(size) or not valid_stroke(body):
                return self.reply(400)
            stroke = body.decode("ascii")
        try:
            code, entries = album(self.server.db, stroke)
        except sqlite3.Error:
            return self.reply(503)
        self.reply(code, json.dumps(entries).encode())

    do_POST = do_GET


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listen", default="127.0.0.1", type=IPv4Address)
    parser.add_argument("--port", default=0, type=int)
    parser.add_argument("--db", type=Path, default=Path.home() / ".firelamp" / "studio-gallery.sqlite")
    args = parser.parse_args()
    if not any(args.listen in net for net in NETWORKS) or not 0 <= args.port <= 65535:
        parser.error("Укажите локальный IPv4-адрес и порт от 0 до 65535.")
    os.umask(0o077)
    args.db.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(sqlite3.connect(args.db)) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS album (drawing TEXT NOT NULL UNIQUE)")
    page = PAGE.read_bytes()
    if page.count(b"const galleryMode=false;") != 1:
        parser.error("Проверьте версию Studio.")
    token = secrets.token_urlsafe(32)
    with ThreadingHTTPServer((str(args.listen), args.port), Handler) as server:
        server.host = "%s:%d" % server.server_address
        server.page = page.replace(b"const galleryMode=false;", b"const galleryMode=true;")
        server.authorization = ("Bearer " + token).encode()
        server.db = args.db
        print(f"http://{server.host}/#album={token}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
