"""Offline analysis of one balanced GPIO/RMT serial run, or explicit USB capture."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import statistics
import sys
import time

ORDER = ('quiet', 'radio', 'gpio', 'rmt', 'rmt', 'gpio', 'radio', 'quiet')
MAX_SIZE = 8192


def no_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Повтор поля ' + key)
        result[key] = value
    return result


def parse(data):
    if len(data) > MAX_SIZE:
        raise ValueError('Слишком большой отчёт')
    return json.loads(data.decode('utf-8'), object_pairs_hook=no_duplicates)


def integer(item, key, low=0, high=0xffffffff):
    x = item.get(key)
    if type(x) is not int or not low <= x <= high:
        raise ValueError('Неверное значение поля ' + key)
    return x


def summarize(data):
    if not isinstance(data, dict) or integer(data, 'irBench') != 1:
        raise ValueError('Нужен отчёт IrBench версии 1')
    n = integer(data, 'n', 10, 100)
    cpu = integer(data, 'cpuMHz', 1, 400)
    volume = integer(data, 'volume')
    interval = integer(data, 'periodUs')
    if volume not in (0, 8) or interval != 110000:
        raise ValueError('Неизвестный профиль воспроизведения')
    runs = data.get('runs')
    if not isinstance(runs, list) or len(runs) != len(ORDER):
        raise ValueError('Нужен полный цикл из восьми серий')
    rates, audio = [], []
    for row, expected in zip(runs, ORDER):
        if not isinstance(row, dict) or row.get('method') != expected:
            raise ValueError('Нарушен порядок контрольных и измерительных серий')
        elapsed = integer(row, 'elapsedUs', 1)
        low = integer(row, 'minUs', 90000)
        high = integer(row, 'maxUs', low)
        if not n*low <= elapsed <= n*high+50000:
            raise ValueError('Длительность серии не соответствует периодам')
        idle = row.get('idle')
        if not isinstance(idle, list) or len(idle)!=2 or any(
                type(x) is not int or not 0 < x <= 0xffffffff for x in idle):
            raise ValueError('Некорректная контрольная выборка CPU')
        rates.append([x*1e6/elapsed for x in idle])
        fed = integer(row, 'fedBytes')
        if (expected=='quiet') != (fed==0):
            raise ValueError('Нарушена подача локального MP3')
        if fed:
            audio.append(fed*1e6/elapsed)
        trace = row.get('trace')
        if integer(row,'sent')!=n or not isinstance(trace,str) or len(trace)!=n:
            raise ValueError('Число отправленных команд не совпадает с журналом')
        if expected in ('gpio','rmt'):
            if set(trace)-set('KNXBW') or trace.count('K') != integer(row,'ok') or (
                    n-trace.count('K') != integer(row,'lost')):
                raise ValueError('Нарушена статистика приёма')
        elif trace != '-'*n:
            raise ValueError('Контрольная серия не должна использовать приёмник')

    baseline = [(a+b)/2 for a,b in zip(rates[0], rates[-1])]
    drift = [100*abs(a-b)/ref for a,b,ref in zip(rates[0],rates[-1],baseline)]
    cores = [[100*(1-rate/ref) for rate,ref in zip(pair,baseline)] for pair in rates]
    loads = list(map(statistics.mean, cores))
    for value, row in zip(loads, runs):
        printed = row.get('loadPct')
        if type(printed) not in (float,int) or not math.isfinite(printed) or abs(printed-value)>.0001:
            raise ValueError('Оценка нагрузки не соответствует сырым счётчикам')

    controls = statistics.mean((loads[1], loads[6]))
    def method(name):
        indices = [i for i,kind in enumerate(ORDER) if kind==name]
        trace = Counter(''.join(runs[i]['trace'] for i in indices))
        lost = 2*n-trace['K']
        avg = statistics.mean(loads[i] for i in indices)
        return dict(sent=2*n, lost=lost, lossPct=100*lost/(2*n), missing=trace['N'],
                    malformed=trace['B'], overflow=trace['X'], wrongCommand=trace['W'],
                    loadPct=round(avg,4), overRadioPoints=round(avg-controls,4),
                    perCorePct=[round(statistics.mean(cores[i][c] for i in indices),4) for c in (0,1)])

    gpio, rmt = method('gpio'), method('rmt')
    paired = []
    for g,r in ((2,3),(5,4)):
        same = list(zip(runs[g]['trace'],runs[r]['trace']))
        paired.append(dict(first=ORDER[min(g,r)], rmtMinusGpioPoints=round(loads[r]-loads[g],4),
                           onlyGpioLost=[i+1 for i,(a,b) in enumerate(same) if a!='K' and b=='K'],
                           onlyRmtLost=[i+1 for i,(a,b) in enumerate(same) if a=='K' and b!='K'],
                           bothLost=[i+1 for i,(a,b) in enumerate(same) if a!='K' and b!='K']))
    warnings = []
    if max(drift)>2:
        warnings.append('Дрейф фоновой загрузки превышает 2 %. Повторите опыт на стабильном питании.')
    if any(abs(rate-16000)>3200 for rate in audio):
        warnings.append('Скорость наполнения FIFO отличается от 16 кБ/с более чем на 20 %. Проверьте аудиотракт.')
    if any(r['maxUs']>interval+5000 or r['minUs']<interval-5000 for r in runs):
        warnings.append('Нестабильный интервал передачи. Сравните результаты после повторного запуска.')
    if (paired[0]['rmtMinusGpioPoints']*paired[1]['rmtMinusGpioPoints']<=0
            or abs(gpio['loadPct']-rmt['loadPct'])<=max(drift)):
        warnings.append('Разница нагрузки меняет знак или сравнима с дрейфом. Преимущество по CPU не подтверждено.')
    return dict(cpuMHz=cpu, volume=volume, gpio=gpio, rmt=rmt,
                rmtMinusGpioLost=rmt['lost']-gpio['lost'],
                rmtMinusGpioPoints=round(rmt['loadPct']-gpio['loadPct'],4),
                radioOnlyPct=round(controls,4), driftPct=[round(d,4) for d in drift],
                fedBytesPerSecond=[round(rate) for rate in audio], pairs=paired, warnings=warnings)


def group(records):
    """Aggregate only validated runs made with the same exposed settings."""
    if len(records)<2:
        raise ValueError('Для сводки нужны как минимум два запуска')
    results = [summarize(data) for data in records]
    profiles = {(r['n'],r['cpuMHz'],r['volume'],r['periodUs']) for r in records}
    if len(profiles)!=1:
        raise ValueError('Изменились настройки опыта. Сравнивайте запуски с одинаковой конфигурацией')
    n, cpu, volume, interval = profiles.pop()
    deltas = [r['rmtMinusGpioPoints'] for r in results]
    def distribution(numbers):
        return dict(min=min(numbers),median=round(statistics.median(numbers),4),max=max(numbers))

    def receiver(name):
        sent = sum(r[name]['sent'] for r in results)
        lost = sum(r[name]['lost'] for r in results)
        return dict(sent=sent,lost=lost,lossPct=100*lost/sent,
                    overRadioPoints=distribution([r[name]['overRadioPoints'] for r in results]))

    issues = {str(i):r['warnings'] for i,r in enumerate(results,1) if r['warnings']}
    return dict(repeats=len(records),n=n,cpuMHz=cpu,volume=volume,periodUs=interval,
                gpio=receiver('gpio'),rmt=receiver('rmt'),
                rmtMinusGpioPoints=distribution(deltas),
                loadDirectionConsistent=min(deltas)>0 or max(deltas)<0,
                warningsByRun=issues)


def read_report(path):
    with path.open('rb') as source:
        return parse(source.read(MAX_SIZE+1))


def receive(link, timeout):
    deadline = time.monotonic()+timeout
    data = bytearray()
    while time.monotonic()<deadline:
        data.extend(link.read_until(b'\n', MAX_SIZE+1-len(data)))
        if len(data)>MAX_SIZE:
            raise ValueError('Слишком длинная строка устройства')
        if data.endswith(b'\n'):
            if data.startswith(b'ERR'):
                raise ValueError(data.decode('utf-8','replace').strip())
            return bytes(data)
    raise TimeoutError('Плата не вернула отчёт вовремя')


def capture(link, count, audible):
    link.write(b'?\n')
    info = parse(receive(link, 3))
    if (not isinstance(info,dict) or integer(info,'irBench')!=1 or info.get('ready') is not True
            or integer(info,'psramBytes') < 1048576):
        raise ValueError('Ожидалась готовая к запуску плата IrBench с PSRAM')
    if not 10<=count<=100:
        raise ValueError('Выберите 10–100 передач на серию')
    try:
        link.write((b'PLAY ' if audible else b'TEST ')+str(count).encode()+b'\n')
        raw = receive(link, 20+count*.95)
        data = parse(raw)
        result = summarize(data)
        if data['n']!=count or data['volume']!=(8 if audible else 0):
            raise ValueError('Отчёт относится к другому запуску')
        return raw, result
    except (KeyboardInterrupt, OSError, ValueError):
        try:
            link.write(b'!\n')
        except OSError:
            pass
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action', required=True)
    commands.add_parser('read').add_argument('report', type=Path)
    commands.add_parser('group').add_argument('reports',type=Path,nargs='+')
    get = commands.add_parser('capture')
    get.add_argument('--port', required=True)
    get.add_argument('--count', type=int, default=20)
    get.add_argument('--audible', action='store_true')
    get.add_argument('--save', type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.action=='read':
            result = summarize(read_report(args.report))
        elif args.action=='group':
            paths = [p.resolve() for p in args.reports]
            if len(set(paths))!=len(paths):
                raise ValueError('Одна и та же запись указана повторно')
            result = group([read_report(p) for p in paths])
        else:
            import serial
            if args.save.exists() or not args.save.parent.is_dir():
                raise ValueError('Выберите новое имя файла в существующей папке')
            if not 10<=args.count<=100:
                raise ValueError('Выберите 10–100 передач на серию')
            with serial.Serial(args.port,115200,timeout=.4,write_timeout=1) as link:
                time.sleep(2)
                link.reset_input_buffer()
                raw, result = capture(link,args.count,args.audible)
            with args.save.open('xb') as destination:
                destination.write(raw)
        print(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False))
    except (ValueError, OSError, OverflowError, RecursionError) as exc:
        parser.error(str(exc))


if __name__=='__main__':
    main()
