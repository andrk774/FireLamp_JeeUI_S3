"""Повтор датчиков и таймеров FireLamp на Linux без сети и управления лампой.

Быстрый пример из корня проекта
  python3 extra/time_trace.py --example rules > rules.json
  python3 extra/time_trace.py --example trace > trace.jsonl
  python3 extra/time_trace.py rules.json trace.jsonl
  python3 extra/time_trace.py rules.json trace.jsonl --compare other.json
  python3 extra/time_trace.py rules.json extra/automation/peripherals.trace.jsonl --peripherals

Для существующего журнала automation_bridge параметр --peripherals сохраняет
замеры sample и трактует door и motion как входы датчиков. Остальные типы
только продвигают время. Для отсчёта игрового таймера отдельно нужен presence,
так как отсутствие движения не обязательно означает пустую комнату.

Скопируйте rules.json в other.json и измените duration у первой сцены.
Сравнение показывает добавленные и исчезнувшие действия с точным временем.

Настройки JSON
  scenes  Таблица сцен. Укажите effect и level как в timeplan либо off=true.
          clock выбирает таймер, duration задаёт секунды до завершения.
          macro расходует монотонное время, lit учитывает только свечение,
          present требует присутствия, event завершается только входом finish
          и не использует duration. Внутри сцены поддерживаются pause и resume.
          Необязательные then и after ставят следующую сцену в очередь
          после завершения текущей. После последней сцены команда выключения
          не подразумевается. Для выключения добавьте сцену с off=true.
  sensors Таблица имён датчиков и запускаемых ими сцен.

Журнал JSONL
  Каждая строка содержит at в монотонных секундах с точностью до миллисекунд
  и event. Одинаковые отметки разрешены. Последняя строка ограничивает прогон.
  start      Явный выбор сцены scene. Заменяет прежний таймер и очередь.
  sensor     Имя name и логическое active. Только активный вход запускает сцену.
  presence   Логическое active. При старте комната считается пустой.
  sample     Объект state с pwr, bright и необязательной отметкой clock_s
             из /state. До подтверждения свечение считается нулевым. Состояние
             между замерами постоянно. Команда запуска не заменяет замер.
  pause      Остановить отсчёт до resume. Пауза не меняет питание.
  finish     Подтверждённый конец текущей scene. Чужой сигнал игнорируется.
  manualOff  Выключить, очистить очередь, запретить автоматические пуски
             до следующего периода. Имеет приоритет на общей отметке времени.
  period     Уникальный id нового разрешённого периода и необязательная scene.
             Повтор уже виденного id не снимает блокировку.
  tick       Только продвинуть время. Можно передать clock_s для имитации
             коррекции часов. Коррекция влияет лишь на подписи в журнале.

Время отсчитывается внутри одного непрерывного сеанса. Для следующего запуска
контроллера нужен отдельный журнал. Неизвестные поля замера не копируются.
Проверка из корня проекта
  python3 extra/tests/time_trace_test.py
"""
import argparse
from collections import Counter
from decimal import Decimal
from itertools import groupby
import json
from pathlib import Path
import re

import timeplan


RULES = {
    'scenes': {
        'warm': dict(effect=2, level=30, clock='lit', duration=12, then='turn', after=3),
        'turn': dict(effect=4, level=10, clock='present', duration=15, then='end'),
        'end': dict(off=True, clock='macro', duration=1)
    },
    'sensors': {'door': 'warm'}
}
TRACE = [
    dict(at=0, event='period', id='morning'),
    dict(at=1, event='sensor', name='door', active=True),
    dict(at=2, event='sample', state=dict(pwr=True, bright=32, clock_s=1800000000)),
    dict(at=5, event='pause'),
    dict(at=10, event='resume'),
    dict(at=11, event='sample', state=dict(bright=0)),
    dict(at=13, event='sample', state=dict(bright=25)),
    dict(at=20, event='tick', clock_s=1799990000),
    dict(at=25, event='presence', active=True),
    dict(at=30, event='presence', active=False),
    dict(at=40, event='presence', active=True),
    dict(at=55, event='manualOff'),
    dict(at=58, event='sensor', name='door', active=True),
    dict(at=65, event='period', id='evening'),
    dict(at=68, event='sensor', name='door', active=True),
    dict(at=70, event='tick')
]


def check(condition, message):
    if not condition:
        raise ValueError(message)


def name(value):
    check(isinstance(value, str) and re.fullmatch(r'[\w-]{1,48}', value), 'Некорректное имя')
    return value


def milliseconds(value):
    check(type(value) in (int, float) and 0 <= value <= 366*86400, 'Нужны секунды за один год')
    ms = Decimal(str(value))*1000
    check(ms == int(ms), 'Разрешены только целые миллисекунды')
    return int(ms)


def boolean(value):
    check(type(value) is bool, 'Ожидается true или false')
    return value


def parse(config):
    check(isinstance(config, dict) and not config.keys()-{'scenes', 'sensors'}, 'Проверьте настройки')
    scenes, sensors = config['scenes'], config.get('sensors', {})
    check(isinstance(scenes, dict) and 1 <= len(scenes) <= 100, 'Нужны 1–100 сцен')
    check(isinstance(sensors, dict) and len(sensors) <= 100, 'Слишком много датчиков')
    for sensor, scene in sensors.items():
        name(sensor)
        check(name(scene) in scenes, 'Нет сцены датчика')
    result = {}
    for key, item in scenes.items():
        name(key)
        check(isinstance(item, dict) and not item.keys()-{
            'effect', 'level', 'off', 'then', 'after', 'duration', 'clock'}, 'Проверьте поля сцены')
        mode = item['clock']
        check(mode in ('lit', 'present', 'macro', 'event'), 'Неизвестный тип таймера')
        if mode == 'event':
            check('duration' not in item, 'Событийное завершение не требует duration')
            duration = None
        else:
            duration = milliseconds(item['duration'])
            check(duration > 0, 'Нулевая длительность')
        if 'off' in item:
            check(item['off'] is True and not {'effect', 'level'} & item.keys(), 'Проверьте off')
        if 'then' in item:
            check(name(item['then']) in scenes, 'Неизвестная следующая сцена')
        else:
            check('after' not in item, 'Для after нужна следующая сцена')
        result[key] = dict(mode=mode, duration=duration, cmd=timeplan.commands(item)[0][1],
                           then=item.get('then'), after=milliseconds(item.get('after', 0)))
    # Acyclic chains bound the work even on long gaps between sensor samples.
    for key in result:
        seen = set()
        while key:
            check(key not in seen, 'Циклическая последовательность')
            seen.add(key)
            key = result[key]['then']
    return result, sensors


class Runtime:
    """Discrete-event simulation. All deadlines are integer monotonic milliseconds."""
    def __init__(self, config):
        self.scenes, self.sensors = parse(config)
        self.at = 0
        self.wall_offset = None
        self.events = []
        self.periods = set()
        self.active = self.remaining = self.pending = None
        self.blocked = self.paused = self.present = self.power = False
        self.bright = 0

    def emit(self, event, **fields):
        check(len(self.events) < 100000, 'Слишком много выходных событий')
        record = dict(at=self.at/1000, event=event, **fields)
        if self.wall_offset is not None:
            record['clock_s'] = (self.at+self.wall_offset)/1000
        self.events.append(record)

    def clear(self):
        self.active = self.remaining = self.pending = None
        self.paused = False

    def start(self, key, origin):
        check(name(key) in self.scenes, 'Нет такой сцены')
        if self.blocked and origin != 'start' and self.scenes[key]['cmd'] != 'off':
            self.emit('blocked', scene=key, origin=origin)
            return
        self.clear()
        self.active = key
        self.remaining = self.scenes[key]['duration']
        self.emit('command', scene=key, origin=origin, cmd=self.scenes[key]['cmd'])

    def finish(self, reason):
        key = self.active
        self.emit('finished', scene=key, reason=reason)
        self.clear()
        rule = self.scenes[key]
        if rule['then']:
            self.pending = self.at+rule['after'], rule['then']

    def running(self):
        if self.paused or self.active is None or self.remaining is None:
            return False
        mode = self.scenes[self.active]['mode']
        return (mode == 'macro' or (mode == 'lit' and self.power and self.bright > 0)
                or (mode == 'present' and self.present))

    def advance(self, target, suppress_boundary=False):
        check(target >= self.at, 'Монотонное время пошло назад')
        while True:
            counting = self.running()
            due = self.pending[0] if self.pending else self.at+self.remaining if counting else None
            if due is None or due > target or (due == target and suppress_boundary):
                if counting:
                    self.remaining -= target-self.at
                self.at = target
                return
            self.at = due
            if self.pending:
                _, key = self.pending
                self.pending = None
                self.start(key, 'then')
            else:
                self.finish('timer')

    def handle(self, row):
        event = row['event']
        state = row['state'] if event == 'sample' else row
        check(isinstance(state, dict), 'Ожидается объект state')
        if 'clock_s' in state:
            wall = timeplan.number(state['clock_s'], 0, 10**11)
            self.wall_offset = wall*1000-self.at
        if event == 'tick':
            return
        if event == 'sample':
            if 'pwr' in state:
                self.power = boolean(state['pwr'])
            if 'bright' in state:
                self.bright = timeplan.number(state['bright'], 0, 255)
        elif event == 'presence':
            self.present = boolean(row['active'])
        elif event == 'start':
            self.start(row['scene'], event)
        elif event == 'sensor':
            key = self.sensors.get(name(row['name']))
            if boolean(row['active']) and key:
                self.start(key, event)
        elif event == 'period':
            key = name(row['id'])
            if key not in self.periods:
                self.periods.add(key)
                self.blocked = False
                if 'scene' in row:
                    self.start(row['scene'], event)
        elif event in ('pause', 'resume'):
            if self.active:
                self.paused = event == 'pause'
        elif event == 'finish':
            if name(row['scene']) == self.active:
                self.finish('signal')
        elif event == 'manualOff':
            self.clear()
            self.power = False
            self.blocked = True
            self.emit('command', scene=None, origin=event, cmd='off')
        else:
            raise ValueError('Неизвестное событие')

    def snapshot(self):
        return dict(at=self.at/1000, active=self.active, paused=self.paused, locked=self.blocked,
                    remaining=None if self.remaining is None else self.remaining/1000,
                    pending=None if not self.pending else dict(scene=self.pending[1], at=self.pending[0]/1000))


def peripheral_rows(rows):
    """Extract only recorded sensor edges and state samples from automation_bridge JSONL."""
    result = []
    for row in rows:
        check(isinstance(row, dict), 'Ожидается объект журнала')
        event = row['event']
        if event == 'sample':
            result.append(dict(at=row['at'], event='sample', state=row['state']))
        elif event in ('door', 'motion'):
            result.append(dict(at=row['at'], event='sensor', name=event, active=row['active']))
        else:
            result.append(dict(at=row['at'], event='tick'))
    return result


def replay(config, rows):
    engine = Runtime(config)
    check(isinstance(rows, list) and 1 <= len(rows) <= 50000, 'Нужно от 1 до 50 000 записей')
    check(all(isinstance(row, dict) for row in rows), 'Ожидаются объекты JSONL')
    for at, group in groupby(rows, key=lambda row: milliseconds(row['at'])):
        samples = list(group)
        off = any(row['event'] == 'manualOff' for row in samples)
        engine.advance(at, suppress_boundary=off)
        if off:
            # Apply sensor observations but never re-arm on the same instant as a manual stop.
            for row in samples:
                if row['event'] in ('sample', 'presence', 'tick'):
                    engine.handle(row)
                elif row['event'] == 'period':
                    engine.periods.add(name(row['id']))
            engine.handle({'event': 'manualOff'})
        else:
            for row in samples:
                engine.handle(row)
                engine.advance(at)
    return dict(events=engine.events, state=engine.snapshot())


def changes(before, after):
    def commands(sim):
        slots = Counter()
        actions = Counter()
        for e in sim['events']:
            if e['event'] == 'command':
                slots[e['at']] += 1
                actions[(e['at'], slots[e['at']], e['scene'], e['origin'], e['cmd'])] += 1
        return actions

    def output(diff):
        return [dict(at=at, order=order, scene=key, origin=origin, cmd=cmd)
                for at, order, key, origin, cmd in diff.elements()]

    a, b = commands(before), commands(after)
    return dict(removed=output(a-b), added=output(b-a),
                before=before['state'], after=after['state'])


def read(path):
    check(path.stat().st_size <= 8*1024*1024, 'Файл больше 8 МиБ')
    return path.read_text(encoding='utf8')


def main():
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    cli.add_argument('rules', type=Path, nargs='?')
    cli.add_argument('trace', type=Path, nargs='?')
    cli.add_argument('--compare', type=Path)
    cli.add_argument('--peripherals', action='store_true')
    cli.add_argument('--example', choices=['rules', 'trace'])
    args = cli.parse_args()
    if args.example:
        if args.rules or args.trace or args.compare or args.peripherals:
            cli.error('Сначала сохраните пример отдельно')
        if args.example == 'rules':
            print(json.dumps(RULES, indent=2))
        else:
            for row in TRACE:
                print(json.dumps(row))
        return
    if not (args.rules and args.trace):
        cli.error('Укажите настройки и журнал')
    try:
        rows = [json.loads(line) for line in read(args.trace).splitlines() if line.strip()]
        if args.peripherals:
            rows = peripheral_rows(rows)
        result = replay(json.loads(read(args.rules)), rows)
        if args.compare:
            result = changes(result, replay(json.loads(read(args.compare)), rows))
        print(json.dumps(result, indent=2, ensure_ascii=False))
    except (ValueError, KeyError, OSError, TypeError, RecursionError) as exc:
        cli.error(str(exc))


if __name__ == '__main__':
    main()
