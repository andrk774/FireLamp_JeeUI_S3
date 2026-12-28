"""Optional local input bridge for FireLamp Pro. Offline trace is always read-only."""
import argparse
import http.client
import json
import math
from pathlib import Path
import queue
import re
import sys
import threading
import time

from fleet import local


def require(value, message):
    if not value:
        raise ValueError(message)


def number(n, low, high, integer=False):
    require(type(n) in ((int,) if integer else (int, float)) and low <= n <= high, 'Число вне диапазона')
    return n


def label(value):
    require(isinstance(value, str) and re.fullmatch(r'[a-zA-Z0-9_-]{1,32}', value), 'Недопустимое имя источника')
    return value


def ir_key(event):
    remote = label(event['remote'])
    if event['protocol'] == 'RC5':
        # 14 bits after Manchester decoding: S, field, toggle, AAAAA, CCCCCC.
        frame = number(event['code'], 8192, 16383, True)
        address = frame >> 6 & 31
        command = (frame & 63) | (0 if frame & 4096 else 64)
        return remote, f'RC5:{address}:{command}', (frame >> 11) & 1
    require(event['protocol'] == 'NEC', 'Поддерживаются NEC и RC5')
    frame = number(event['code'], 1, 0xffffffff, True)
    require((frame >> 24) ^ (frame >> 16 & 255) == 255, 'Неверное дополнение команды NEC')
    return remote, f'NEC:{frame:08X}', None


def pixel_frame(level, speed, scale, now):
    """Volume changes the radius; output channel intensity is fixed."""
    radius = min(7., .6 + level * scale)
    center = 7.5 + math.sin(now * speed) * (7.5-radius)
    return b''.join(b'\x08\x20\x18' if (x-center)**2 + (y-7.5)**2 <= radius**2 else bytes(3)
                    for y in range(16) for x in range(16))


def rain_frame(minutes):
    require(isinstance(minutes, list) and len(minutes) == 60, 'Нужны 60 вероятностей осадков')
    values = [number(v, 0, 100) for v in minutes]
    bars = [max(values[i:i+5]) for i in range(0, 60, 5)]
    return b''.join(b'\x04\x12\x20' if math.ceil(n*8/100) > y else bytes(3)
                    for y in range(7, -1, -1) for n in bars)


ACTIONS = {'night', 'off', 'hold', 'tap', 'sound', 'snooze', *(str(i) for i in range(10))}


def parse_config(config):
    require(isinstance(config, dict), 'Ожидается объект настроек')
    for key, default, lo, hi in [('delay', 90, 5, 3600), ('night', 5, 1, 15),
                                 ('snooze', 5, 1, 30), ('psuLimit', 65, 35, 100)]:
        number(config.get(key, default), lo, hi, True)
    for group in ('remotes', 'favorites'):
        require(isinstance(config.get(group, {}), dict), 'Ошибка таблицы '+group)
    for source, mapping in config.get('remotes', {}).items():
        label(source)
        require(isinstance(mapping, dict) and all(a in ACTIONS for a in mapping.values()), 'Ошибка действия')
    for digit, fav in config.get('favorites', {}).items():
        require(len(digit) == 1 and digit in '0123456789' and isinstance(fav, dict), 'Некорректная кнопка')
        number(fav['id'], 1, 65535, True)
        number(fav['percent'], 1, 20, True)
        require(isinstance(fav['name'], str) and bool(fav['name']), 'Нет имени эффекта')
    order = config.get('psuSources', ['psu'])
    require(isinstance(order, list) and 1 <= len(order) <= 8, 'Проверьте приоритет датчиков')
    require(len(set(map(label, order))) == len(order), 'Повтор источника')
    return config


class Controller:
    def __init__(self, config, output, *, power=False, thermal=False):
        self.cfg = parse_config(config)
        self.emit = output
        self.can_start = power
        self.thermal = thermal
        self.state = {}
        self.catalog = {}
        self.last_ir = {}
        self.sources = {}
        self.sensor = None
        self.hot = self.locked = self.sound = False
        self.speed, self.scale = 1, 6
        self.step = 0
        self.unlock_until = self.off_at = self.wake_at = None
        self.arm_timer = self.owns_night = False
        self.sleep_clock = None
        self.last_frame = -100
        self.sent_live = False
        self.last_input = -100
        self.last_click = -100

    def message(self, text):
        self.emit({'info': text})

    def cmd(self, value):
        self.emit({'cmd': value})

    def release(self):
        self.sound = False
        if self.sent_live:
            self.sent_live = False
            self.emit({'studio': {'op': 'release'}})

    def stop(self):
        # /cmd?off also cancels Studio. A second HTTP request here would
        # introduce an unnecessary failure point before a safety shutdown.
        self.cmd('off')
        self.sound = self.sent_live = False
        self.off_at = self.wake_at = self.sleep_clock = None
        self.arm_timer = self.owns_night = False
        self.state['pwr'] = False

    def free(self):
        return (not self.state.get('stream') and not self.state.get('rising') and not self.state.get('demo')
                and self.state.get('source', 'effect') in (('effect', 'live') if self.sent_live else ('effect',)))

    def start_night(self, now, manual=False):
        if self.locked or self.hot or not self.free():
            return
        if self.state.get('pwr'):
            if manual:
                self.stop()
            elif self.owns_night and self.off_at is not None:
                self.off_at = now+self.cfg.get('delay', 90)
                self.arm_timer = True
            return
        if not self.can_start:
            return self.message('Включение заблокировано. Нужен флаг --allow-power-on')
        fallback = math.ceil(self.cfg.get('delay', 90)/60)
        self.cmd(f"brtpct={self.cfg.get('night', 5)}&on&sleep={fallback}")
        self.state['pwr'] = True
        self.off_at = now+self.cfg.get('delay', 90)
        self.arm_timer = self.owns_night = True

    def observe(self, state, now):
        previous = self.state
        uptime = number(state['uptime_s'], 0, 2**63, True)
        restart = uptime < previous.get('uptime_s', 0)
        self.state = state.copy()
        if restart:
            self.sent_live = self.sound = False
            if self.sleep_clock is not None:
                rtc = state.get('clock_s', 0)
                if not state.get('pwr') or rtc < 1600000000:
                    self.message('Не восстановлен таймер. Проверьте питание и часы')
                    self.sleep_clock = self.off_at = None
                    self.arm_timer = self.owns_night = False
                else:
                    remaining = min(self.sleep_clock-rtc, (self.off_at or now)-now)
                    if remaining <= 0:
                        self.stop()
                    else:
                        self.off_at = now+remaining
                        self.arm_timer = True
        if not state.get('pwr'):
            self.sound = self.sent_live = False
            self.off_at = self.sleep_clock = None
            self.arm_timer = False
        elif self.arm_timer and self.off_at is not None:
            if self.off_at <= now:
                self.stop()
            else:
                minutes = min(180, max(1, math.ceil((self.off_at-now)/60)))
                self.cmd('sleep='+str(minutes))
                self.arm_timer = False
                if state.get('clock_s', 0) >= 1600000000:
                    self.sleep_clock = state['clock_s'] + self.off_at-now
        elif self.off_at is not None and (not self.free() or state.get('sleep') == 0):
            # A manual cancellation or active playback takes precedence.
            self.off_at = self.sleep_clock = None
        if self.sound and not self.free():
            self.release()

    def select_sensor(self, now):
        reading = None
        for name in self.cfg.get('psuSources', ['psu']):
            if name in self.sources and now-self.sources[name][0] <= 30:
                reading = name, self.sources[name][1]
                break
        if reading != self.sensor:
            self.sensor = reading
            if not reading:
                self.message('Показания блока питания устарели')
                return
            self.message(f'Блок питания {reading[0]} · {reading[1]:.1f} °C')
            self.hot = reading[1] >= self.cfg.get('psuLimit', 65) - (4 if self.hot else 0)
        if self.hot and self.thermal and self.state.get('pwr'):
            self.stop()
            self.message('Превышен предел температуры БП. Отправлена команда выключения')

    def tick(self, now):
        self.select_sensor(now)
        if self.off_at is not None and now >= self.off_at:
            self.stop()
        if self.wake_at is not None and now >= self.wake_at:
            late = now-self.wake_at
            self.wake_at = None
            if late < 5 and not self.state.get('pwr'):
                self.start_night(now)
        if self.unlock_until is not None and now >= self.unlock_until:
            self.step = 0
            self.unlock_until = None
            self.message('Блокировка остаётся включённой')
        if self.sound and now-self.last_input > 5:
            self.release()
            self.message('Нет свежих звуковых данных. Обработка остановлена')

    def button(self, action, now):
        require(action in ACTIONS, 'Неизвестное действие')
        if action == 'off':
            return self.stop()
        if self.locked:
            if action == 'tap':
                self.step = (self.step % 2)+1
                self.unlock_until = now+4
                self.message('Снятие блокировки · '+str(self.step)+'/3')
            elif action == 'hold' and self.step == 2 and now < self.unlock_until:
                self.locked = False
                self.step = 0
                self.unlock_until = None
                self.message('Блокировка снята')
            else:
                self.step = 0
                self.message('Заблокировано. Дважды нажмите и удерживайте')
            return
        if action == 'hold':
            self.locked = True
            self.wake_at = None
            self.release()
            self.message('Блокировка включена. Для выхода нажмите дважды и удерживайте')
        elif action in ('night', 'tap'):
            if now-self.last_click >= .35:
                self.last_click = now
                self.start_night(now, True)
        elif action == 'snooze':
            if self.state.get('rising') and self.can_start:
                self.stop()
                self.wake_at = now+60*self.cfg.get('snooze', 5)
                self.message('Рассвет отложен. После паузы включится мягкий свет')
        elif action == 'sound':
            if self.sound:
                self.release()
            elif self.state.get('pwr') and self.free() and not self.hot:
                self.sound = True
                self.last_input = now
        elif action.isdigit():
            fav = self.cfg.get('favorites', {}).get(action)
            if not fav or self.catalog.get(fav['id']) != fav['name']:
                return self.message('Назначение не совпадает с каталогом')
            if self.state.get('pwr') and self.free() and not self.hot:
                self.release()
                self.cmd(f'brtpct={fav["percent"]}&effect={fav["id"]}')

    def frame(self, now, w, h, data):
        if not self.state.get('pwr') or not self.free() or self.hot or self.locked:
            return
        if now-self.last_frame < .1:
            return
        self.emit({'studio': {'op': 'live', 'w': w, 'h': h, 'rgb': data.hex()}})
        self.sent_live = True
        self.last_frame = now

    def event(self, e, now):
        self.tick(now)
        kind = e['event']
        if kind == 'psu':
            name = label(e['source'])
            require(name in self.cfg.get('psuSources', ['psu']), 'Неизвестный датчик БП')
            self.sources[name] = now, number(e['celsius'], -50, 150)
            self.select_sensor(now)
        elif kind == 'timer':
            minutes = number(e['minutes'], 0, 180, True)
            if self.state.get('pwr') and not self.locked and self.free():
                self.cmd('sleep='+str(minutes))
                self.owns_night = self.arm_timer = False
                self.off_at = now+minutes*60 if minutes else None
                rtc = self.state.get('clock_s', 0)
                self.sleep_clock = rtc+minutes*60 if minutes and rtc >= 1600000000 else None
        elif kind == 'button':
            self.button(e['action'], now)
        elif kind == 'ir':
            name, key, toggle = ir_key(e)
            if name not in self.cfg.get('remotes', {}):
                return
            old = self.last_ir.get(name)
            self.last_ir[name] = key, toggle, now
            if e.get('repeat') or old and old[:2] == (key, toggle) and now-old[2] < .3:
                return
            action = self.cfg['remotes'][name].get(key)
            if action:
                self.button(action, now)
        elif kind in ('motion', 'door'):
            if e['active'] is True:
                self.start_night(now)
        elif kind == 'encoder':
            if e.get('gesture') == 'hold':
                return self.button('snooze', now)
            if self.locked:
                return
            dial = number(e['id'], 1, 2, True)
            step = number(e['delta'], -10, 10, True)
            if dial == 1:
                self.speed = max(1, min(8, self.speed+step))
            else:
                self.scale = max(1, min(8, self.scale+step))
            self.message(f'Скорость {self.speed} · размер {self.scale}')
        elif kind == 'rain':
            bars = rain_frame(e['minutes'])
            self.message('Осадки на час · '+''.join('▁▂▃▄▅▆▇█'[round(max(e['minutes'][i:i+5])*7/100)]
                                                    for i in range(0, 60, 5)))
            self.frame(now, 12, 8, bars)
        elif kind == 'audio':
            if not self.sound:
                return
            samples = e['pcm']
            require(isinstance(samples, list) and 1 <= len(samples) <= 256, 'Ожидается блок PCM')
            rms = math.sqrt(sum(number(v,-32768,32767,True)**2 for v in samples)/len(samples))/32768
            self.last_input = now
            self.frame(now, 16, 16, pixel_frame(min(1., rms*2), self.speed, self.scale, now))
        elif kind != 'tick':
            raise ValueError('Неизвестное событие')


class Lamp:
    def __init__(self, host):
        self.host = local(host)
        self.elf = None
        self.pending = {}

    def get(self, path, body=None):
        conn = http.client.HTTPConnection(self.host, 80, timeout=2)
        try:
            raw = None if body is None else json.dumps(body).encode()
            conn.request('GET' if raw is None else 'POST', path, raw,
                         {'Content-Type': 'application/json', 'Connection': 'close', 'Cache-Control': 'no-cache'})
            response = conn.getresponse()
            require(response.status == 200, f'Ответ лампы {response.status}')
            data = response.read(65537)
            require(len(data) <= 65536, 'Слишком большой ответ')
            return data if path == '/frame' else json.loads(data.decode('utf-8'))
        finally:
            conn.close()

    def state(self):
        s = self.get('/state')
        require(isinstance(s,dict) and s.get('profile') == 'FireLamp Pro' and s.get('elf')
                and type(s.get('pwr')) is bool, 'Нужна парная прошивка Pro')
        require(self.elf is None or s['elf'] == self.elf, 'Сменилось ПО лампы')
        self.elf = s['elf']
        for key, (expected, deadline) in list(self.pending.items()):
            if s.get(key) == expected:
                print('Лампа подтвердила', key, expected, flush=True)
                del self.pending[key]
            elif time.monotonic() >= deadline:
                print('Нет подтверждения для', key, expected, file=sys.stderr)
                del self.pending[key]
        return s

    def send(self, output):
        # Only locally assembled fields. Neither serial data nor mappings can supply URLs.
        if 'cmd' in output:
            self.get('/cmd?'+output['cmd'])
            # Firmware queues commands. An HTTP success can contain the *prior*
            # state, so defer verification to the independent /state poll.
            for part in output['cmd'].split('&'):
                key, _, value = part.partition('=')
                deadline = time.monotonic() + 3
                if key in ('on','off'):
                    self.pending['pwr'] = key == 'on', deadline
                    if key == 'off':
                        self.pending.pop('sleep', None)
                elif key in ('effect','sleep'):
                    self.pending[key] = int(value), deadline
        elif 'studio' in output:
            self.get('/studio', output['studio'])
        else:
            print(output['info'], flush=True)


def check(lamp, duration=5, clock=time):
    first = lamp.state()
    summary = {'profile': first['profile'], 'preview': False, 'mic': False,
               'encoder': False, 'button': False}
    start = clock.monotonic()
    baseline = lamp.get('/api/gear?input=1')
    while clock.monotonic()-start < duration:
        state = lamp.state()
        if state['pwr'] and not summary['preview']:
            jpeg = lamp.get('/frame')
            if len(jpeg) >= 2:
                w, h = jpeg[:2]
                summary['preview'] = 1 <= w <= 32 and 1 <= h <= 32 and len(jpeg) == 2+3*w*h
        summary['mic'] |= state.get('mic') is True
        event = lamp.get('/api/gear?input=1')
        summary['encoder'] |= event.get('encoderMs', 0) != baseline.get('encoderMs', 0)
        summary['button'] |= event.get('clickMs', 0) != baseline.get('clickMs', 0)
        clock.sleep(.5)
    return summary


def learned(config, event, action):
    require(event.get('event')=='ir' and not event.get('repeat'), 'Нужен полный ИК-кадр')
    require(action in ACTIONS, 'Неизвестное действие')
    remote, code, _ = ir_key(event)
    result = json.loads(json.dumps(config))
    existing = result.setdefault('remotes', {}).setdefault(remote, {})
    require(code not in existing or existing[code] == action, 'Эта кнопка уже занята')
    existing[code] = action
    return parse_config(result)


def trace(ctrl, lines):
    previous = 0
    for line in lines:
        if not line.strip():
            continue
        require(len(line)<=4096,'Слишком длинная запись')
        event = json.loads(line)
        now = number(event['at'], previous, 2**32)
        previous = now
        if event['event'] == 'sample':
            ctrl.catalog = {r['id']:r['name'] for r in event.get('catalog', [])} or ctrl.catalog
            ctrl.observe(event['state'],now)
            ctrl.tick(now)
        else:
            ctrl.event(event,now)


def read_lines(stream, pipe):
    try:
        while True:
            line = stream.readline(4097)
            if not line:
                break
            if len(line)>4096:
                pipe.put((None,'Слишком длинная строка'))
                return
            # Discard rather than queue old commands if the controller is overloaded.
            try:
                pipe.put_nowait((time.monotonic(),line))
            except queue.Full:
                pipe.put((None,'Входная очередь переполнена'))
                return
    finally:
        pipe.put((None,''))


def listen(ctrl, lamp, stream):
    pipe = queue.Queue(maxsize=16)
    threading.Thread(target=read_lines,args=(stream,pipe),daemon=True).start()
    next_poll = 0
    connected = False
    seen = False
    while True:
        now = time.monotonic()
        if now >= next_poll:
            try:
                state = lamp.state()
                if not seen:
                    ctrl.catalog = {r['id']:r['name'] for r in lamp.get('/catalog')}
                    seen = True
                ctrl.observe(state, now)
                connected = True
            except (OSError, http.client.HTTPException):
                connected = False
                ctrl.sent_live = ctrl.sound = False
                ctrl.wake_at = None
            next_poll = time.monotonic() + (1 if connected else 3)
        if connected:
            ctrl.tick(time.monotonic())
        try:
            at, line = pipe.get(timeout=.1)
        except queue.Empty:
            continue
        if at is None:
            if line:
                raise ValueError(line)
            return
        if not connected or time.monotonic()-at > 1:
            continue
        try:
            event = json.loads(line.decode('utf-8'))
            ctrl.event(event, time.monotonic())
        except (ValueError, TypeError, KeyError) as exc:
            print('Пропущена запись:',exc,file=sys.stderr)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    inputs = p.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--trace',type=Path)
    inputs.add_argument('--serial')
    inputs.add_argument('--stdin',action='store_true')
    inputs.add_argument('--check',action='store_true')
    p.add_argument('--host',type=local)
    p.add_argument('--config',type=Path)
    p.add_argument('--learn',choices=sorted(ACTIONS))
    p.add_argument('--send',action='store_true')
    p.add_argument('--allow-power-on',action='store_true')
    p.add_argument('--thermal-stop',action='store_true')
    args=p.parse_args()
    cfg=parse_config(json.loads(args.config.read_text(encoding='utf-8')) if args.config else {})
    if args.trace:
        if args.host or args.send:
            p.error('Файл воспроизводится только без подключения')
        with args.trace.open(encoding='utf-8') as rows:
            if args.learn:
                event=next((e for e in map(json.loads, rows) if e.get('event')=='ir' and not e.get('repeat')),None)
                require(event is not None, 'Запишите ИК-событие')
                print(json.dumps(learned(cfg,event,args.learn),ensure_ascii=False,indent=2))
            else:
                ctrl=Controller(cfg,lambda obj:print(json.dumps(obj,ensure_ascii=False)),
                                power=args.allow_power_on,thermal=args.thermal_stop)
                trace(ctrl,rows)
        return
    if not args.host or args.learn:
        p.error('Для стенда нужен --host. Обучение только по --trace')
    lamp=Lamp(args.host)
    if args.check:
        if args.send or args.allow_power_on or args.thermal_stop:
            p.error('Проверка не отправляет команд')
        print('Поверните энкодер и нажмите кнопку в течение 5 секунд',file=sys.stderr)
        print(json.dumps(check(lamp),ensure_ascii=False))
        return
    if not args.send:
        p.error('Для управления явно укажите --send')
    ctrl=Controller(cfg,lamp.send,power=args.allow_power_on,thermal=args.thermal_stop)
    if args.serial:
        import serial
        from serial.tools.list_ports import comports
        require(args.serial in {p.device for p in comports()},'Нужен локальный последовательный порт')
        with serial.Serial(args.serial,115200) as port:
            listen(ctrl,lamp,port)
    else:
        listen(ctrl,lamp,sys.stdin.buffer)


if __name__=='__main__':
    try:
        main()
    except (OSError,http.client.HTTPException,ValueError,KeyError,TypeError,ImportError) as exc:
        sys.exit('Ошибка ввода или связи. Проверьте состояние лампы. '+str(exc))
