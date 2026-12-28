"""Opt-in, local FireLamp Pro bench. Importing this file does not open any connection."""
import argparse
from http.client import HTTPConnection, HTTPException
import ipaddress
import json
import math
import statistics
import sys
import time


class Failure(Exception):
    pass


def address(value):
    ip = ipaddress.IPv4Address(value)
    if not any(ip in ipaddress.ip_network(net) for net in
               ('192.168.0.0/16', '172.16.0.0/12', '10.0.0.0/8')):
        raise ValueError('Только частный адрес IPv4')
    return str(ip)


def unique(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise Failure('Повтор поля JSON')
        result[k] = v
    return result


def decode(payload):
    # Strict UTF-8 catches partial multibyte characters at a response boundary.
    return json.loads(payload.decode('utf-8'), object_pairs_hook=unique)


def local(host):
    host = address(host)

    def get(path):
        conn = HTTPConnection(host, 80, timeout=4)
        try:
            conn.request('GET', path, headers={'Connection': 'close', 'Cache-Control': 'no-cache'})
            r = conn.getresponse()
            if r.status != 200:
                raise Failure('HTTP ' + str(r.status))
            body = r.read(131073)
            if len(body) > 131072:
                raise Failure('Слишком большой ответ')
            if r.length is not None and r.length != 0:
                raise Failure('Неполный ответ')
            return body if path == '/frame' else decode(body)
        finally:
            conn.close()

    return get


def usb_reset(port, serial_number, module=None, ports=None, wait=time.sleep):
    """Single RTS pulse on a specifically identified UART bridge with EN wired to RTS."""
    if module is None:
        import serial as module
        from serial.tools.list_ports import comports
        ports = comports()
    found = [p for p in ports if p.device == port and p.serial_number == serial_number]
    if len(found) != 1 or not serial_number:
        raise Failure('Не удалось подтвердить USB-переходник по имени и серийному номеру')
    # DTR remains deasserted, enabling a normal boot instead of download mode.
    uart = module.Serial(port=None, baudrate=115200, timeout=.5)
    uart.port = port
    uart.dtr = False
    uart.rts = False
    try:
        uart.open()
        uart.rts = True
        wait(.12)
        uart.rts = False
    finally:
        uart.close()


def integer(data, key):
    if not isinstance(data, dict) or type(data.get(key)) is not int or data[key] < 0:
        raise Failure('Некорректное поле ' + key)
    return data[key]


def verify(s, identity=None):
    if not isinstance(s, dict) or s.get('profile') != 'FireLamp Pro' or s.get('chip') != 'ESP32-S3':
        raise Failure('Ожидалась FireLamp Pro ESP32-S3')
    if not isinstance(s.get('elf'), str) or not s['elf']:
        raise Failure('Нет идентификатора прошивки')
    if identity is not None and identity != s['elf']:
        raise Failure('Сменилась сборка устройства')
    for key in ('uptime_s', 'effect', 'heap_now', 'engine_bri'):
        integer(s, key)
    if not isinstance(s.get('fps'), (int, float)) or not math.isfinite(s['fps']) or s['fps'] < 0:
        raise Failure('Некорректный FPS')
    return s


def frame(body):
    if not body:
        return False
    if len(body) < 2 or not (1 <= body[0] <= 32 and 1 <= body[1] <= 32) or len(body) != 2+3*body[0]*body[1]:
        raise Failure('Повреждено превью')
    return True


def reboot(get, reset, clock=time, timeout=90):
    before = verify(get('/state'))
    if before['uptime_s'] < 10:
        raise Failure('Сначала дождитесь устойчивой загрузки')
    started = clock.monotonic()
    reset()
    ready = None
    while clock.monotonic() - started < timeout:
        clock.sleep(.5)
        try:
            state = verify(get('/state'), before['elf'])
            if ready is None:
                if state['uptime_s'] >= before['uptime_s']:
                    continue
                ready = clock.monotonic() - started
            if state.get('pwr') and frame(get('/frame')):
                return {'fw': state.get('fw'), 'elf': state['elf'],
                        'http_seconds': ready, 'first_preview_seconds': clock.monotonic()-started,
                        'reset_reason': state.get('reset_reason')}
        except (HTTPException, OSError):
            continue
    raise Failure('Нет первого кадра' if ready is not None else 'Перезапуск не подтверждён')


def guard(s, maximum):
    if s.get('pwr') is not True or s.get('stream') or s.get('demo') or s.get('sleep') or s.get('source') != 'effect':
        raise Failure('Требуется включённая лампа с одиночным эффектом без таймеров и внешнего потока')
    if integer(s, 'engine_bri') > maximum:
        raise Failure('Превышен согласованный уровень выхода')


def measure(get, seconds=60, period=5, *, cycle=False, max_output=32, max_loss=8192,
            endurance=False, clock=time):
    """Read-only by default. A cycle changes effects but never powers on a lamp."""
    if not (1 <= seconds <= 86400 and 1 <= period <= 300 and 1 <= max_output <= 255 and max_loss >= 0):
        raise ValueError('Недопустимые параметры стенда')
    if endurance and seconds != 86400:
        raise ValueError('Суточный прогон требует 86400 с')
    original = verify(get('/state'))
    tag = original['elf']
    ids = []
    if cycle:
        guard(original, max_output)
        ids = [integer(row, 'id') for row in get('/catalog')]
        if original['effect'] not in ids or len(ids) < 2 or len(ids) != len(set(ids)):
            raise Failure('Неполный каталог')
        index = ids.index(original['effect'])
        ids = ids[index+1:] + ids[:index+1]
        if seconds < len(ids)*2*period:
            raise Failure('Нужны хотя бы два полных прохода каталога')
    start = clock.monotonic()
    uptime = original['uptime_s']
    previous = original['effect']
    samples = []
    effects = {}
    fps_by_effect = {}
    changes = 0
    last_change = start
    commanded = None
    try:
        while clock.monotonic() - start < seconds:
            if cycle:
                command = ids[len(samples) % len(ids)]
                commanded = command
                get('/cmd?effect=' + str(command))
            clock.sleep(min(period, max(0, seconds-(clock.monotonic()-start))))
            s = verify(get('/state'), tag)
            if s['uptime_s'] < uptime:
                raise Failure('Обнаружен сброс устройства')
            uptime = s['uptime_s']
            effect = s['effect']
            if cycle:
                guard(s, max_output)
                if effect != commanded:
                    raise Failure('Смена эффекта не подтверждена')
            if effect != previous:
                changes += 1
                previous = effect
                last_change = clock.monotonic()
            if endurance and (not s.get('pwr') or clock.monotonic() - last_change > max(120, 3*period)):
                raise Failure('Смена сцен прекратилась')
            samples.append(s['fps'])
            fps_by_effect.setdefault(str(effect), []).append(s['fps'])
            effects.setdefault(effect, []).append(s['heap_now'])
            if cycle and len(effects[effect]) >= 2 and effects[effect][0]-s['heap_now'] > max_loss:
                raise Failure('Потеря свободной памяти выше порога у эффекта '+str(effect))
    finally:
        # Never override an operator, a timer or a new firmware session.
        if cycle and commanded is not None and commanded != original['effect']:
            last = verify(get('/state'), tag)
            if last['uptime_s'] >= uptime and last['effect'] == commanded:
                guard(last, max_output)
                get('/cmd?effect=' + str(original['effect']))
    if cycle and any(len(effects.get(i, [])) < 2 for i in ids):
        raise Failure('За отведённое время не выполнены два полных прохода')
    if not samples or endurance and not changes:
        raise Failure('Недостаточно измерений')
    return {'fw': original.get('fw'), 'elf': tag, 'seconds': clock.monotonic()-start,
            'samples': len(samples), 'fps_min': min(samples),
            'fps_median': statistics.median(samples), 'fps_max': max(samples),
            'fps_by_effect': fps_by_effect,
            'changes': changes, 'effects': len(effects),
            'heap_delta_bytes': {str(i): values[-1]-values[0] for i, values in effects.items()}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['observe', 'endurance', 'restart'])
    parser.add_argument('--host', required=True, type=address)
    parser.add_argument('--seconds', type=int, default=60)
    parser.add_argument('--period', type=int, default=5)
    parser.add_argument('--allow-effect-changes', action='store_true')
    parser.add_argument('--max-output', type=int, default=32)
    parser.add_argument('--max-loss', type=int, default=8192)
    parser.add_argument('--reset-port')
    parser.add_argument('--usb-serial')
    args = parser.parse_args()
    get = local(args.host)
    if args.mode == 'restart':
        if not args.reset_port or not args.usb_serial or args.allow_effect_changes:
            parser.error('Укажите --reset-port и --usb-serial для явно разрешённого сброса')
        result = reboot(get, lambda: usb_reset(args.reset_port, args.usb_serial))
    else:
        if args.reset_port or args.usb_serial:
            parser.error('USB доступен только в режиме restart')
        day = args.mode == 'endurance'
        result = measure(get, 86400 if day else args.seconds, args.period,
                         cycle=args.allow_effect_changes, max_output=args.max_output,
                         max_loss=args.max_loss, endurance=day)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (Failure, HTTPException, ImportError, OSError, ValueError) as exc:
        sys.exit('Стенд прерван. ' + str(exc))
