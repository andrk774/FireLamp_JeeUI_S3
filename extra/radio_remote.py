#!/usr/bin/env python3
"""Linux one-shot radio scheduler and per-remote station rings for FireLamp Pro."""
import argparse
from datetime import datetime, timezone
import fcntl
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPDigestAuthHandler, HTTPRedirectHandler, ProxyHandler, Request, build_opener
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import fleet


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    row = {}
    for key, value in pairs:
        require(key not in row, 'Повтор ключа в JSON')
        row[key] = value
    return row


def document(raw):
    require(len(raw) <= 65536, 'Слишком большой JSON')
    return json.loads(raw, object_pairs_hook=unique)


def load(path):
    with path.open('rb') as stream:
        return document(stream.read(65537))


def alias(label):
    return isinstance(label, str) and re.fullmatch(r'[\w-]{1,40}', label)


def selector(value):
    require(isinstance(value, str) and 0 < len(value) <= 96 and value.strip() == value,
            'Нужно точное имя или uuid станции')
    if value.startswith('uuid:'):
        uuid = value[5:].lower()
        require(re.fullmatch('[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', uuid)
                and uuid.replace('-', '').strip('0'), 'Некорректный UUID Radio Browser')
        return 'uuid', uuid
    return 'name', value


class Profile:
    def __init__(self, data):
        require(isinstance(data, dict) and set(data) == {'host', 'timezone', 'stations', 'remotes', 'shows'},
                'Проверьте поля host, timezone, stations, remotes, shows')
        require(isinstance(data['host'], str) and isinstance(data['timezone'], str), 'Нужны адрес и часовой пояс')
        self.host = fleet.local(data['host'])
        self.zone = ZoneInfo(data['timezone'])
        stations = data['stations']
        require(isinstance(stations, dict) and 1 <= len(stations) <= 12 and all(map(alias, stations)),
                'Укажите от 1 до 12 коротких обозначений станций')
        self.keys = {name: selector(key) for name, key in stations.items()}
        require(len(set(self.keys.values())) == len(stations), 'Одна станция указана дважды')
        self.rings = data['remotes']
        require(isinstance(self.rings, dict) and all(map(alias, self.rings)), 'Проверьте имена пультов')
        for ring in self.rings.values():
            require(isinstance(ring, list) and ring and all(alias(x) and x in stations for x in ring)
                    and len(set(ring)) == len(ring), 'Нужен непустой порядок станций без повторов')
        self.shows = {}
        require(isinstance(data['shows'], list), 'shows должен быть списком')
        for show in data['shows']:
            require(isinstance(show, dict) and set(show) == {'days', 'time', 'station'},
                    'У передачи нужны days, time и station')
            days, clock, station = show['days'], show['time'], show['station']
            require(alias(station) and station in stations, 'Неизвестная станция передачи')
            require(isinstance(clock, str) and re.fullmatch(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]', clock),
                    'Время задаётся в формате ЧЧ:ММ')
            require(isinstance(days, list) and days, 'Укажите дни недели')
            for day in days:
                require(type(day) is int and 1 <= day <= 7, 'Дни недели от 1 до 7')
                require((day, clock) not in self.shows, 'Две передачи назначены на одну минуту')
                self.shows[day, clock] = station

    def slot(self, instant):
        require(instant.utcoffset() is not None, 'Укажите смещение относительно UTC')
        local = instant.astimezone(self.zone)
        # Deliberately omit UTC offset. Repeated local minutes in autumn count once.
        return local.strftime('%Y-%m-%dT%H:%M'), self.shows.get((local.isoweekday(), local.strftime('%H:%M')))

    def index(self, rows, key):
        field, target = self.keys[key]
        matches = [i for i, row in enumerate(rows) if
                   (str(row.get('uuid', '')).lower() if field == 'uuid' else row.get('name')) == target]
        require(len(matches) == 1, f'Станция {key} отсутствует или неоднозначна')
        return matches[0]

    def choose(self, rows, current, remote, direction):
        order = self.rings[remote]
        positions = [self.index(rows, key) for key in order]
        require(len(set(positions)) == len(order), 'В пульте совпадают станции по имени и UUID')
        if current not in positions:
            selected = 0 if direction == 'next' else -1
        else:
            selected = (positions.index(current) + (1 if direction == 'next' else -1)) % len(order)
        return order[selected], positions[selected]


def status(fetch):
    data = fetch()
    require(isinstance(data, dict), 'Некорректный статус')
    rows, index = data.get('stations'), data.get('index')
    require(isinstance(rows, list) and len(rows) <= 12 and
            all(isinstance(r, dict) and isinstance(r.get('name'), str)
                and isinstance(r.get('url'), str) and r['url'] for r in rows)
            and type(index) is int and -1 <= index < len(rows), 'Неизвестный формат каталога лампы')
    return data, rows, index


def run(profile, action, remote, fetch, *, clock=lambda: datetime.now(timezone.utc),
        send=None, journal=None, wait=0):
    require(action in ('tick', 'next', 'prev', 'check'), 'Неизвестная команда')
    require(type(wait) is int and 0 <= wait <= 30, 'Ожидание от 0 до 30 секунд')
    if action in ('next', 'prev'):
        require(remote in profile.rings, 'Выберите пульт параметром --remote')
    else:
        require(remote is None, 'Пульт применим только к next и prev')
    if action == 'tick':
        slot, key = profile.slot(clock())
        if not key:
            return {'result': 'idle'}
        if journal and journal.execute('SELECT 1 FROM sent WHERE slot=?', (slot,)).fetchone():
            return {'result': 'duplicate', 'slot': slot}
    _, rows, current = status(fetch)
    if action == 'check':
        matched = {k: profile.index(rows, k) for k in profile.keys}
        require(len(set(matched.values())) == len(matched), 'Проверьте повторные привязки к одной станции')
        return {'result': 'checked', 'indexes': matched}
    if action == 'tick':
        index = profile.index(rows, key)
    else:
        key, index = profile.choose(rows, current, remote, action)
    plan = {'station': key, 'index': index}
    if send is None:
        return dict(result='preview', **plan)
    if action == 'tick':
        require(journal is not None, 'Нужен журнал срабатываний')
        require(profile.slot(clock())[0] == slot, 'Окно запуска прошло')
        # Persist first. A lost HTTP acknowledgement must not retrigger this show.
        with journal:
            claimed = journal.execute('INSERT OR IGNORE INTO sent(slot) VALUES (?)', (slot,)).rowcount
        if not claimed:
            return {'result': 'duplicate', 'slot': slot}
    reply = send({'op': 'play', 'index': index})
    require(isinstance(reply, dict) and reply.get('ok') is True, 'Лампа не подтвердила команду')
    until = time.monotonic() + wait
    while True:
        data, updated, active = status(fetch)
        require(active == profile.index(updated, key) and rows[index]['url'] == updated[active]['url']
                and not data.get('prebuffering'), 'Станция изменилась. Проверьте пульт')
        state = data.get('state')
        require(state in ('connecting', 'playing'), 'Нет подтверждения воспроизведения')
        if state == 'playing' or time.monotonic() >= until:
            return dict(result=state, station=key, index=active)
        time.sleep(.5)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError('Перенаправления запрещены')


class Lamp:
    def __init__(self, host):
        self.base = 'http://' + fleet.local(host)
        handlers = [ProxyHandler({}), NoRedirect()]
        password = os.environ.get('FIRELAMP_OWNER')
        if password:
            digest = HTTPDigestAuthHandler()
            digest.add_password('FireLamp', self.base + '/', 'owner', password)
            handlers.append(digest)
        self.client = build_opener(*handlers)

    def call(self, body=None):
        if body is None:
            request = Request(self.base + '/radio/status', headers={'Cache-Control': 'no-store'})
        else:
            request = Request(self.base + '/radio', data=json.dumps(body).encode(),
                              headers={'Content-Type': 'application/json'})
        try:
            with self.client.open(request, timeout=4) as response:
                require(response.status == 200, 'Неожиданный ответ лампы')
                return document(response.read(65537))
        except HTTPError as exc:
            raise ValueError(f'Лампа вернула HTTP {exc.code}') from None
        except (HTTPException, URLError):
            raise ValueError('Нет соединения с лампой') from None


def dispatch(profile, action, remote, transport, directory, wait):
    # Linux serializes independent cron/irexec processes for this lamp.
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (directory / (profile.host + '.lock')).open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        journal = sqlite3.connect(directory / (profile.host + '.db'))
        try:
            journal.execute('CREATE TABLE IF NOT EXISTS sent(slot TEXT PRIMARY KEY)')
            return run(profile, action, remote, transport, send=transport, journal=journal, wait=wait)
        finally:
            journal.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile', type=Path)
    parser.add_argument('action', choices=['check', 'tick', 'next', 'prev'])
    parser.add_argument('--remote')
    parser.add_argument('--at', help='ISO 8601 со смещением UTC, только для просмотра')
    parser.add_argument('--wait', type=int, default=0, help='0–30 с ожидания состояния playing')
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--snapshot', type=Path, help='JSON со статусом, без сети')
    mode.add_argument('--read', action='store_true', help='Прочитать лампу без команд')
    mode.add_argument('--apply', action='store_true', help='Разрешить запуск выбранной станции')
    args = parser.parse_args(argv)
    if args.apply and (args.at is not None or args.action == 'check'):
        parser.error('Искусственное время и check несовместимы с --apply')
    if args.at is not None and args.action != 'tick':
        parser.error('--at предназначен только для tick')
    if not 0 <= args.wait <= 30 or (args.wait and not args.apply):
        parser.error('--wait требует --apply и значение от 0 до 30')
    try:
        profile = Profile(load(args.profile))
        if args.apply:
            result = dispatch(profile, args.action, args.remote, Lamp(profile.host).call,
                              Path.home() / '.local/state/firelamp-radio', args.wait)
        else:
            if args.snapshot:
                snapshot = load(args.snapshot)
                fetch = lambda: snapshot
            else:
                fetch = Lamp(profile.host).call
            clock = {} if args.at is None else {'clock': lambda: datetime.fromisoformat(args.at)}
            result = run(profile, args.action, args.remote, fetch, **clock)
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (ValueError, ZoneInfoNotFoundError, OSError, sqlite3.Error, RecursionError) as exc:
        print(f'Ошибка · {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
