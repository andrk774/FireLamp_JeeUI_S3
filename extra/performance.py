"""Read-only FireLamp Pro sampler and offline report tools."""
import argparse
import json
import math
from pathlib import Path
import statistics
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent / 'tests'))
import bench
from pixel_movie import pack, unpack


def deadlines(lines, budget):
    if not 1 <= budget <= 1000000000:
        raise ValueError('Нужен положительный бюджет кадра в мкс')
    count = late = worst = streak = longest = 0
    for line in lines:
        raw = line.strip()
        if not raw:
            continue
        if not raw.isascii() or not raw.isdecimal() or len(raw) > 10:
            raise ValueError('Ожидается одна длительность кадра в мкс на строку')
        us = int(raw)
        count += 1
        worst = max(worst, us)
        if us > budget:
            late += 1
            streak += 1
            longest = max(longest, streak)
        else:
            streak = 0
    if not count:
        raise ValueError('Нет кадров')
    return dict(budgetUs=budget, frames=count, late=late, latePercent=100*late/count,
                longestLateRun=longest, worstUs=worst)


def palette(stream, mode, output=None):
    """Decode one row at a time. Measure an exact and a lossy palette."""
    header = stream.read(3)
    if len(header) != 3 or not all(header) or mode not in ('332', '565'):
        raise ValueError('Неверный заголовок или формат ролика')
    w, h, count = header
    row = w * (1 if mode == '332' else 2)
    colors = set()
    quantized = set()
    error = maximum = 0
    if output is not None:
        output.write(header)
    for _ in range(h * count):
        data = stream.read(row)
        if len(data) != row:
            raise ValueError('Оборванная строка ролика')
        codes = pack(unpack(data, mode), '332')
        if output is not None:
            output.write(codes)
        quantized.update(codes)
        for rgb, reduced in zip(unpack(data, mode), unpack(codes, '332')):
            for a, b in zip(rgb, reduced):
                delta = abs(a-b)
                error += delta
                maximum = max(maximum, delta)
            if len(colors) <= 256:
                colors.add(rgb)
    if stream.read(1):
        raise ValueError('Лишние данные после ролика')
    pixels = w*h*count
    cost = 5 + 3*len(colors) + pixels if len(colors) <= 256 else None
    source = 3 + row*h*count
    return dict(width=w, height=h, frames=count, rowBytes=row, encodedBytes=source,
                rgb888Bytes=3+3*pixels, uniqueColors=len(colors) if cost else '>256',
                indexedBytes=cost, savedBytes=source-cost if cost else None,
                exactMaxError=0 if cost else None,
                reduced=dict(indexedBytes=5+3*len(quantized)+pixels, colors=len(quantized),
                             direct332Bytes=3+pixels, meanChannelError=error/(pixels*3),
                             maxChannelError=maximum))


METRICS = ('medianFps', 'maxWindowP95Us', 'minHeap', 'minBlock', 'minLoopStack',
           'minHttpStack', 'minDmaFree', 'minDmaBlock')


def sample(get, label, samples, period, wait=time.sleep, ir_task=None):
    if not label.strip() or len(label) > 100 or not (2 <= samples <= 3600 and 1 <= period <= 60):
        raise ValueError('Проверьте сценарий, интервал и число измерений')
    rows, stacks = [], {}
    build = scenario = None
    uptime = -1
    for i in range(samples):
        if i:
            wait(period)
        s = bench.verify(get('/state'), build)
        bench.guard(s, 255)
        build = s['elf']
        gear = get('/api/gear')
        if (not isinstance(gear, dict) or type(gear.get('hub')) is not bool
                or s.get('hub75') is not gear['hub'] or gear.get('test')):
            raise bench.Failure('Нет данных о дисплее')
        values = {k: bench.integer(s, k) for k in ('width', 'height', 'effect', 'engine_bri')}
        values.update(label=label, samples=samples, periodSec=period, hub=gear['hub'],
                      chip=s['chip'], profile=s['profile'])
        if (scenario is not None and values != scenario) or s['uptime_s'] < uptime:
            raise bench.Failure('Смена сценария или перезагрузка')
        scenario, uptime = values, s['uptime_s']
        if (not values['width'] or not values['height'] or type(s['fps']) is bool
                or not bench.integer(s, 'frameSamples') or bench.integer(s, 'frameEffect') != s['effect']):
            raise bench.Failure('Нет достоверных данных текущего эффекта')
        tasks = s.get('taskStacks', {})
        if not isinstance(tasks, dict):
            raise bench.Failure('Ошибка таблицы задач')
        for key in tasks:
            if not key.isascii() or not key.isdecimal():
                raise bench.Failure('Ошибка номера задачи')
            stacks.setdefault(key, []).append(bench.integer(tasks, key))
        free, block = (bench.integer(gear, k) for k in ('dmaFree', 'dmaBlock'))
        rows.append((s['fps'], bench.integer(s, 'frameP95Us'), s['heap_now'],
                     bench.integer(s, 'heap_block'), bench.integer(s, 'loopStack'),
                     bench.integer(s, 'httpStack'), free, block))
    metrics = {key: fn(column) for key, fn, column in
               zip(METRICS, (statistics.median, max) + (min,)*6, zip(*rows))}
    if ir_task is not None and str(ir_task) not in stacks:
        raise bench.Failure('Указанная задача ИК отсутствует в замерах')
    return dict(schema=1, scenario=scenario, build=build, metrics=metrics,
                irTaskId=ir_task, irMinStack=min(stacks[str(ir_task)]) if ir_task is not None else None,
                tasks={key: dict(minStack=min(data), seen=len(data)) for key, data in stacks.items()},
                dmaPairs=[dict(free=r[-2], largest=r[-1], gapBytes=r[-2]-r[-1] if r[-2]>=r[-1] else None) for r in rows])


def compare(a, b):
    for item in (a, b):
        if not isinstance(item, dict) or item.get('schema') != 1 or not isinstance(item.get('scenario'), dict):
            raise ValueError('Неверный формат отчёта')
        scenario = item['scenario']
        if (scenario.get('chip') != 'ESP32-S3' or scenario.get('profile') != 'FireLamp Pro'
                or not isinstance(scenario.get('label'), str) or not scenario['label'].strip()
                or type(scenario.get('hub')) is not bool):
            raise ValueError('Неверный сценарий')
        for key in ('samples', 'periodSec', 'width', 'height', 'effect', 'engine_bri'):
            bench.integer(scenario, key)
        if (not isinstance(item.get('build'), str) or not item['build']
                or not isinstance(item.get('metrics'), dict)):
            raise ValueError('Нет данных сборки')
        for k in METRICS:
            x = item['metrics'].get(k)
            if type(x) not in (int, float) or x < 0 or not math.isfinite(x):
                raise ValueError('Неверный показатель ' + k)
    if a['scenario'] != b['scenario']:
        raise ValueError('Сценарии различаются')
    return dict(before=a['build'], after=b['build'], scenario=a['scenario'],
                delta={k: b['metrics'][k]-a['metrics'][k] for k in METRICS})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cmd = parser.add_subparsers(dest='mode', required=True)
    p = cmd.add_parser('sample')
    p.add_argument('--host', type=bench.address, required=True)
    p.add_argument('--label', required=True)
    p.add_argument('--ir-task', type=int)
    p.add_argument('--samples', type=int, default=20)
    p.add_argument('--period', type=int, default=3)
    p = cmd.add_parser('compare')
    p.add_argument('reports', type=Path, nargs=2)
    p = cmd.add_parser('deadlines')
    p.add_argument('trace', type=Path)
    p.add_argument('--budget-us', type=int, required=True)
    p = cmd.add_parser('palette')
    p.add_argument('movie', type=Path)
    p.add_argument('--to332', type=Path)
    a = parser.parse_args()
    try:
        if a.mode == 'sample':
            if a.host.endswith(('.0', '.255')):
                raise ValueError('Укажите адрес конкретной лампы')
            result = sample(bench.local(a.host), a.label, a.samples, a.period, ir_task=a.ir_task)
        elif a.mode == 'compare':
            result = compare(*(bench.decode(path.read_bytes()) for path in a.reports))
        elif a.mode == 'deadlines':
            with a.trace.open(encoding='utf-8') as f:
                result = deadlines(f, a.budget_us)
        else:
            with a.movie.open('rb') as f:
                if a.to332 is None:
                    result = palette(f, a.movie.suffix[1:])
                else:
                    if a.to332.suffix != '.332':
                        raise ValueError('Выберите выходной файл .332')
                    with a.to332.open('xb') as out:
                        try:
                            result = palette(f, a.movie.suffix[1:], out)
                            out.flush()
                        except BaseException:
                            out.close()
                            a.to332.unlink()
                            raise
        print(json.dumps(result, indent=2, ensure_ascii=False, allow_nan=False))
    except (OSError, bench.Failure, bench.HTTPException, ValueError, OverflowError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
