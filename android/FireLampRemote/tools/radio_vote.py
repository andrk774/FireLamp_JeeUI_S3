"""Local, temporary FireLamp vote. This server never fetches or serves station URLs."""
import argparse
import html
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
from pathlib import Path
import re
import secrets
from threading import Lock
from urllib.parse import urlsplit


def local_address(text):
    ip = ipaddress.IPv4Address(text)
    if not any(ip in ipaddress.ip_network(s) for s in
               ('127.0.0.1/32', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
        raise ValueError('Укажите частный адрес своего компьютера')
    return str(ip)


def labels(data):
    if len(data) > 65536:
        raise ValueError('Плейлист больше 64 КиБ')
    result, title = [], ''
    for row in data.decode('utf-8-sig').splitlines():
        row = row.strip()
        if row.startswith('#EXTINF:'):
            title = row.partition(',')[2].strip()
        elif row and not row.startswith('#'):
            parsed = urlsplit(row)
            if (not title or len(title) > 48 or '://' in title or parsed.scheme not in ('https', 'http')
                    or not parsed.hostname or parsed.username or parsed.password):
                raise ValueError('Используйте файл M3U, выгруженный из FireLamp Remote')
            result.append(title)
            title = ''
    if not 2 <= len(result) <= 12:
        raise ValueError('Для голосования выберите от 2 до 12 станций')
    return result


class Ballot:
    def __init__(self, names):
        self.names = names
        self.lock = Lock()
        self.votes = {}
        self.path = '/' + secrets.token_urlsafe(18)

    def vote(self, user, payload):
        if not re.fullmatch(rb's=[0-9]{1,2}', payload):
            return False
        choice = int(payload[2:])
        with self.lock:
            if choice >= len(self.names) or (user not in self.votes and len(self.votes) >= 128):
                return False
            self.votes[user] = choice
            return True

    def page(self, user):
        with self.lock:
            totals = list(self.votes.values())
            mine = self.votes.get(user)
        buttons = ''.join(
            f'<button name="s" value="{i}" aria-pressed="{str(mine == i).lower()}">'
            f'{i+1}. {html.escape(name)} <b>{totals.count(i)}</b></button>'
            for i, name in enumerate(self.names))
        return f"""<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>FireLamp · Выбор станции</title>
<style>body{{margin:2rem auto;max-width:32rem;background:#101821;color:#edf4ff;font:16px/1.5 system-ui;padding:0 1rem}}
button{{padding:1rem;margin:.4rem 0;width:100%;background:#203344;border:0;border-radius:14px;font:inherit;color:inherit;text-align:left;overflow-wrap:anywhere}}
b{{float:right}}a{{color:#6eebc8}}[aria-pressed=true]{{background:#6eebc8;color:#101821}}</style>
<h1>Что послушаем?</h1><p>Выберите станцию. Повторное нажатие на другую станцию переносит ваш голос.</p>
<form method="post">{buttons}</form><p>Голосов · {len(totals)} / 128</p><a href="{self.path}">Обновить результаты</a></html>""".encode()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Never log browser addresses, voting links or request bodies.

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def handle_ballot(self, submit):
        room = self.server.room
        if self.path != room.path or self.headers.get('Host') != self.server.host:
            return self.send_error(404)
        try:
            cookies = SimpleCookie(self.headers.get('Cookie', ''))
        except CookieError:
            return self.send_error(400)
        token = cookies['voter'].value if 'voter' in cookies else ''
        if not re.fullmatch('[a-zA-Z0-9_-]{32}', token):
            if submit:
                return self.send_error(403)
            token = secrets.token_urlsafe(24)
        if submit:
            length = self.headers.get('Content-Length', '')
            if (self.headers.get('Origin') != 'http://' + self.server.host
                    or self.headers.get_content_type() != 'application/x-www-form-urlencoded'
                    or not re.fullmatch('[34]', length) or self.headers.get('Transfer-Encoding')):
                return self.send_error(403)
            if not room.vote(token, self.rfile.read(int(length))):
                return self.send_error(400)
            self.send_response(303)
            self.send_header('Location', room.path)
            body = b''
        else:
            body = room.page(token)
            self.send_response(200)
            self.send_header('Set-Cookie', f'voter={token}; Path={room.path}; HttpOnly; SameSite=Strict')
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy',
                         "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.handle_ballot(False)

    def do_POST(self):
        self.handle_ballot(True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('playlist', type=Path)
    parser.add_argument('--listen', type=local_address, default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8787)
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error('Допустимы порты 1024–65535')
    try:
        with args.playlist.open('rb') as source:
            room = Ballot(labels(source.read(65537)))
        with ThreadingHTTPServer((args.listen, args.port), Handler) as server:
            server.room = room
            server.host = f'{args.listen}:{args.port}'
            print('Временная ссылка для участников в доверенной сети')
            print('http://' + server.host + room.path, flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (ValueError, OSError):
        parser.error('Проверьте локальный адрес, порт и файл M3U с 2–12 станциями.')


if __name__ == '__main__':
    main()
