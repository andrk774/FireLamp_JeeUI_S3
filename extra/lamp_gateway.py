"""Optional Linux adapter for local MQTT events. Default mode stays offline."""
import argparse
import http.client
import os
import sys
from getpass import getpass
import json
import re
import sqlite3
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlencode

from fleet import request, local
from integration import integer, idle

SENSORS = {
    'energy': dict(name='Энергия', device_class='energy', unit_of_measurement='Wh',
                   state_class='total_increasing'),
    'channel': dict(name='Канал команды'),
    'washer': dict(name='Стирка'),
    'grid': dict(name='Баланс сети', unit_of_measurement='W', device_class='power'),
    'queue': dict(name='Очередь зарядки'),
    'tasks': dict(name='Открытые задачи'),
    'hold': dict(name='Удержание ИК', event_types=['start', 'end']),
}
CHANNELS = ('mqtt', 'ha', 'ir', 'knob', 'zigbee', 'blynk', 'matter')
METRICS = ('on', 'bri', 'fx', 'energy', 'grid', 'tasks', 'queue', 'errors')


def require(value):
    if not value:
        raise ValueError('Invalid event')


def token(value):
    require(isinstance(value, str) and re.fullmatch('[a-z0-9_-]{1,32}', value))
    return value


def pins(data, reverse=False):
    if reverse:
        return {'V0': int(data['on']), 'V1': round(data['bri']*100/255)}
    require(data and not data.keys()-{'V0', 'V1'})
    scene = {}
    if 'V0' in data:
        scene['on'] = bool(integer(data['V0'], 1))
    if 'V1' in data:
        scene['bri'] = round(integer(data['V1'], 100)*255/100)
    return scene


def missing(rules, status):
    return [name for name, fields in rules.items()
            if not all(status.get(field) for field in fields)]


def metrics(values, name):
    return ''.join(f'firelamp_{key}{{lamp="{token(name)}"}} {int(values[key])}\n'
                   for key in METRICS if key in values)


def serve(read):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path != '/metrics':
                self.send_error(404)
                return
            body = read().encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; version=0.0.4')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(('127.0.0.1', 9814), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    return server


class Gateway:
    def __init__(self, config, db, publish, fetch=request):
        self.name = token(config['id'])
        self.base = 'flgw/'+self.name+'/'
        self.host = local(config['lamp'])
        self.fetch = fetch
        self.publish = publish
        self.groups = set(config['entities'])
        require(self.groups <= SENSORS.keys())
        self.buttons = config.get('buttons', {})
        self.db = db
        db.execute('CREATE TABLE IF NOT EXISTS seen(k TEXT PRIMARY KEY,t INTEGER,result TEXT)')
        db.execute('CREATE TABLE IF NOT EXISTS meter(name TEXT PRIMARY KEY,raw INTEGER,total INTEGER,t INTEGER)')
        db.execute('CREATE INDEX IF NOT EXISTS seen_time ON seen(t)')
        self.values = dict(errors=0)
        self.hold = self.media = self.low = self.high = self.sample = None
        self.values['washer'] = 'idle'
        self.obs = {'stream': False, 'record': False}

    def send(self, suffix, data, retain=False):
        self.publish(self.base+suffix, json.dumps(data, separators=(',', ':')), retain)

    def announce(self):
        for sensor, fields in SENSORS.items():
            uid = 'flgw_'+self.name+'_'+sensor
            domain = 'event' if sensor == 'hold' else 'sensor'
            cfg = dict(unique_id=uid, state_topic=self.base+sensor, **fields)
            if domain == 'sensor':
                cfg['value_template'] = '{{ value_json }}'
            self.publish('homeassistant/'+domain+'/'+uid+'/config',
                         json.dumps(cfg) if sensor in self.groups else '', True)

    def tick(self, now):
        if self.hold and now-self.hold[1] >= 2:
            self.send('hold', dict(event_type='end', key=self.hold[0]))
            self.hold = None

    def status(self):
        return json.loads(self.fetch(self.host, '/state'))

    def preflight(self, rules):
        state = self.status()
        info = json.loads(self.fetch(self.host, '/bridge/info'))
        flags = {key: state.get(key) for key in ('mic', 'studio', 'hub75')}
        flags.update(text=info.get('text'), realtime=info.get('realtime'))
        flags.update({field: True for field in info['writes']})
        return missing(rules, flags)

    def current(self):
        s = json.loads(self.fetch(self.host, '/json/state'))
        require(type(s['on']) is bool)
        return dict(on=s['on'], bri=integer(s['bri'], 255), fx=integer(s['seg'][0]['fx'], 65535))

    def write(self, path, obj):
        self.fetch(self.host, path, json.dumps(obj).encode(), {'Content-Type': 'application/json'})

    def scene(self, d):
        require(d and not d.keys()-{'on', 'bri', 'fx', 'next'})
        require(type(d.get('on', False)) is bool)
        target = dict(d)
        body = {'v': False}
        if 'on' in d:
            body['on'] = d['on']
        if 'bri' in d:
            body['bri'] = integer(d['bri'], 255)
        if 'fx' in d or 'next' in d:
            n = len(json.loads(self.fetch(self.host, '/json/eff')))
            require(n)
            if 'next' in d:
                require(target.pop('next') is True and 'fx' not in d)
                target['fx'] = (self.current()['fx']+1) % n
            body['seg'] = [{'fx': integer(target['fx'], n-1)}]
        self.write('/json/state', body)
        # Firmware queues effects. Never publish the optimistic response as the final scene.
        for _ in range(8):
            s = self.current()
            if all(abs(s[k]-v) <= (1 if k == 'bri' else 0) for k, v in target.items()):
                self.values.update(s)
                return s
            time.sleep(.1)
        raise RuntimeError('unconfirmed')

    def note(self, text):
        self.fetch(self.host, '/cmd?'+urlencode({'msg': text}))

    def sensor(self, name, value):
        self.values[name] = value
        self.send(name, value, True)

    def solid(self, color):
        self.write('/studio', dict(op='show', mode=7, variant=0, period=100,
                                   hold=10, reverse=False, color=color))
        s = self.status()
        if s.get('show12') != 7 or s.get('showRGB') != int(color, 16):
            raise RuntimeError('Color not confirmed')

    def event(self, kind, data, ts, now):
        if kind == 'energy':
            raw = integer(data['wh'], 10**12)
            with self.db:
                old = self.db.execute('SELECT raw,total,t FROM meter WHERE name=?', (self.name,)).fetchone()
                if old:
                    require(ts > old[2] or (ts == old[2] and raw == old[0]))
                total = raw if not old else old[1]+(raw-old[0] if raw >= old[0] else raw)
                self.db.execute('REPLACE INTO meter VALUES(?,?,?,?)', (self.name, raw, total, ts))
            self.sensor('energy', total)
        elif kind == 'hold':
            key = token(data['key'])
            if not self.hold or self.hold[0] != key:
                if self.hold:
                    self.send('hold', dict(event_type='end', key=self.hold[0]))
                self.send('hold', dict(event_type='start', key=key))
            self.hold = key, now
        elif kind == 'washer':
            watts = integer(data['watts'], 100000)
            if self.sample is not None and now-self.sample > 65:
                self.low = self.high = None
            self.sample = now
            if watts >= 10:
                self.low = None
                self.high = now if self.high is None else self.high
                if now-self.high >= 30:
                    self.sensor('washer', 'running')
            else:
                self.high = None
                self.low = now if self.low is None else self.low
                if self.values['washer'] == 'running' and now-self.low >= 180:
                    self.sensor('washer', 'done')
                    self.note('Стирка завершена')
        elif kind in ('queue', 'tasks'):
            count = integer(data['count'], 9999)
            if count != self.values.get(kind):
                self.note(('Зарядка ' if kind == 'queue' else 'Задач ')+str(count))
                self.sensor(kind, count)
        elif kind == 'grid':
            watts = data['watts']
            require(type(watts) is int and abs(watts) <= 1000000)
            color = '00bb66' if watts < 0 else 'ff9900' if watts > 0 else '555555'
            current = self.status()
            require(current.get('studio'))
            if current.get('show12') != 7 or current.get('showRGB') != int(color, 16):
                self.solid(color)
            self.sensor('grid', watts)
        elif kind == 'obs':
            key = data['output']
            require(key in self.obs and type(data['active']) is bool)
            self.obs[key] = data['active']
            self.note(('> LIVE ' if self.obs['stream'] else '')+
                      ('* REC' if self.obs['record'] else '') or 'STOP')
        elif kind == 'print':
            self.note({'PrintStarted': 'Печать', 'PrintPaused': 'Пауза', 'PrintResumed': 'Печать',
                       'PrintDone': 'Готово', 'PrintCancelled': 'Отмена',
                       'PrintFailed': 'Ошибка'}[data['event']])
        elif kind == 'ntfy':
            self.note({'bell': '* * *', 'mail': '@', 'alert': '!!!'}[data['topic']])
        elif kind == 'media':
            require(data['state'] in ('playing', 'paused', 'idle'))
            current = self.current()
            if data['state'] == 'playing':
                if not self.media and current['on'] and current['bri'] > 45:
                    result = self.scene(dict(bri=45))
                    self.media = current['bri'], result
                    return result
            elif self.media:
                before, expected = self.media
                self.media = None
                if current == expected:
                    return self.scene(dict(bri=before))
        elif kind == 'matter':
            # The external Matter controller supplies a normalized Color Light command.
            require(data and not data.keys()-{'on', 'level', 'rgb'})
            target = {}
            if 'on' in data:
                target['on'] = data['on']
            if 'level' in data:
                target['bri'] = round(integer(data['level'], 254)*255/254)
            if 'rgb' in data:
                require(self.status().get('studio') and target.get('on') is not False)
                require(type(data['rgb']) is list and len(data['rgb']) == 3)
                color = bytes(integer(c, 255) for c in data['rgb']).hex()
            s = self.scene(target) if target else self.current()
            if 'rgb' in data:
                require(s['on'])
                self.solid(color)
                s['rgb'] = data['rgb']
            return s
        elif kind == 'scene':
            return self.scene(data)
        elif kind == 'zigbee':
            return self.scene(self.buttons[data['device']][data['action']])
        elif kind == 'blynk':
            return self.scene(pins(data))
        else:
            raise ValueError('Unknown adapter')

    def accept(self, kind, raw, retained=False, now=None):
        now = int(time.time()) if now is None else now
        receipt = dict(clock='system' if now >= 1700000000 else 'invalid')
        client = 'invalid'
        k = None
        try:
            require(len(raw) <= 4096)
            event = json.loads(raw)
            client = token(event['client'])
            receipt['id'] = token(event['id'])
            ts = integer(event['ts'], 10**11)
            ttl = integer(event.get('ttl', 30), 300)
            receipt['age'] = now-ts
            require(kind in ('energy', 'hold', 'washer', 'queue', 'tasks', 'grid', 'obs',
                             'print', 'ntfy', 'media', 'matter', 'scene', 'zigbee', 'blynk'))
            via = event.get('via', [])
            require(type(via) is list and len(via) < 8 and all(token(v) for v in via))
            require(isinstance(event['data'], dict))
            source = kind if kind in CHANNELS else event.get('source', 'mqtt')
            require(source in CHANNELS)
            if retained:
                result = 'retained'
            elif self.name in via:
                result = 'loop'
            elif receipt['clock'] == 'invalid' or not 0 <= now-ts <= ttl:
                result = 'expired'
            else:
                key = '/'.join((self.name, client, receipt['id']))
                with self.db:
                    self.db.execute('DELETE FROM seen WHERE t < ?', (now-3600,))
                    old = self.db.execute('SELECT result FROM seen WHERE k=?', (key,)).fetchone()
                    if not old:
                        self.db.execute('INSERT INTO seen VALUES (?,?,?)', (key, now, 'uncertain'))
                if old:
                    receipt['duplicate'] = True
                    result = old[0]
                else:
                    k = key
                    if kind not in ('energy', 'hold'):
                        status = self.status()
                        if status.get('show12') == 7:
                            status['drawing'] = False
                        idle(status)
                    s = self.event(kind, event['data'], ts, now)
                    if s:
                        self.send('state', dict(data=s, source=source, via=via+[self.name],
                                                client=client, id=receipt['id'], pins=pins(s, True)), True)
                    if s or kind == 'grid':
                        self.sensor('channel', source)
                    result = 'confirmed' if s else 'accepted'
        except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError):
            result = 'invalid'
        except (OSError, RuntimeError, http.client.HTTPException):
            result = 'uncertain'
        if k:
            with self.db:
                self.db.execute('UPDATE seen SET result=? WHERE k=?', (result, k))
        receipt['result'] = result
        if result not in ('confirmed', 'accepted'):
            self.values['errors'] += 1
            self.send('errors', receipt)
        self.send('ack/'+client, receipt)
        return receipt


def mqtt_client(args, gateway):
    import paho.mqtt.client as mqtt
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id='flgw_'+gateway.name)
    if args.tls_ca:
        client.tls_set(ca_certs=args.tls_ca)
    if args.user:
        if not args.tls_ca or not sys.stdin.isatty():
            raise ValueError('TLS and a terminal required for authentication')
        client.username_pw_set(args.user, getpass('MQTT password: '))
    client.max_queued_messages_set(64)
    def publish(topic, payload, retained):
        result = client.publish(topic, payload, qos=1, retain=retained)
        if result.rc != mqtt.MQTT_ERR_SUCCESS:
            raise RuntimeError('MQTT output unavailable')

    gateway.publish = publish

    def connected(c, _, flags, reason, properties):
        if reason.is_failure:
            raise RuntimeError('Broker rejected connection')
        c.subscribe([(gateway.base+'in/+', 1), ('homeassistant/status', 1)])
        gateway.announce()

    def incoming(c, _, msg):
        if msg.topic == 'homeassistant/status':
            if msg.payload == b'online':
                gateway.announce()
            return
        if msg.topic.startswith(gateway.base+'in/'):
            gateway.accept(msg.topic.split('/')[-1], msg.payload, msg.retain)

    client.on_connect = connected
    client.on_message = incoming
    return client


def run(config, args, gateway):
    import paho.mqtt.client as mqtt
    client = mqtt_client(args, gateway)
    server = serve(lambda: metrics(gateway.values.copy(), gateway.name)) if args.metrics else None
    try:
        client.connect(local(config['broker']), 8883 if args.tls_ca else 1883)
        while True:
            if client.loop(timeout=.25) != mqtt.MQTT_ERR_SUCCESS:
                raise RuntimeError('MQTT connection lost')
            gateway.tick(int(time.time()))
    finally:
        client.disconnect()
        if server:
            server.shutdown()
            server.server_close()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('config', type=Path)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true')
    mode.add_argument('--probe', action='store_true')
    p.add_argument('--db', type=Path)
    p.add_argument('--tls-ca')
    p.add_argument('--user')
    p.add_argument('--metrics', action='store_true')
    args = p.parse_args()
    config = json.loads(args.config.read_text(encoding='utf8'))
    local(config['broker'])
    if args.apply and not args.db:
        p.error('Use --db with a persistent path for deduplication and energy state')
    os.umask(0o077)
    db = sqlite3.connect(args.db if args.apply else ':memory:')
    try:
        gateway = Gateway(config, db, lambda *_: None)
        if not args.apply and not args.probe:
            print('Offline validation OK. Use --probe for read-only capability checks.')
            return
        unavailable = gateway.preflight(config['rules'])
        if unavailable:
            p.error('Unavailable rules: '+', '.join(unavailable))
        print('Capability checks passed')
        if args.apply:
            run(config, args, gateway)
    finally:
        db.close()


if __name__ == '__main__':
    main()
