"""Двухчасовой сценарий FireLamp с оператором. По умолчанию выводит план без сети."""
import argparse
from datetime import datetime, timezone
import json
import select
import sys
import time

import bench


PROFILES = {'pro': 'FireLamp Pro', 'esp32': 'FireLamp ESP32',
            'lite': 'FireLamp Lite', 's3': 'FireLamp S3'}
# Boundary readings belong to both adjacent intervals, before the next prompt.
STEPS = (
    (0, 10, 'light', 'Убедитесь, что эффект виден без сбоев.'),
    (10, 20, 'radio_on', 'Запустите станцию на лампе и проверьте звук.'),
    (20, 40, 'ir_effect', 'Нажмите на ИК-пульте «Следующий эффект» один раз. Проверьте смену.'),
    (40, 60, 'ir_dim', 'Один раз уменьшите яркость с ИК-пульта. Оставьте запас для ночного режима.'),
    (60, 70, 'radio_off', 'Остановите станцию на лампе и проверьте тишину.'),
    (70, 100, 'steady', 'Оставьте эффект и яркость без изменений. Проверьте стабильность света.'),
    (100, 120, 'night', 'Дождитесь ночного режима на 105-й минуте. Подтвердите видимое снижение яркости.'),
)


def plan(profile):
    steps = []
    for start, end, key, prompt in STEPS:
        supported = profile == 'pro' or not key.startswith('radio_')
        steps.append(dict(start_min=start, end_min=end, step=key, prompt=prompt,
                          status='pending' if supported else 'unsupported'))
    return steps


def snapshot(get, profile, previous):
    s = get('/state')
    if not isinstance(s, dict) or s.get('profile') != PROFILES[profile]:
        raise bench.Failure('Профиль платы не совпадает с выбранным')
    if profile == 'pro':
        bench.verify(s, previous['elf'] if previous else None)
    if not isinstance(s.get('fw'), str) or not s['fw']:
        raise bench.Failure('Нет версии прошивки')
    for key in ('uptime_s', 'effect', 'bright', 'engine_bri', 'heap_min'):
        bench.integer(s, key)
    if previous and (s['fw'] != previous['fw'] or not 30 <= s['uptime_s'] - previous['uptime_s'] <= 90):
        raise bench.Failure('Смена версии, сброс или разрыв минутных замеров')
    if s.get('pwr') is not True or s.get('demo') or s.get('stream') or s.get('sleep'):
        raise bench.Failure('Нужна включённая лампа без демо, внешнего потока и таймера сна')
    if s.get('current_limited') or s['engine_bri'] == 0:
        raise bench.Failure('Ограничение тока или нулевой выход мешает измерению яркости')
    return s


def compare(key, before, readings, get):
    after = readings[-1]
    if key.startswith('radio_'):
        radio = get('/radio/status')
        expected = 'playing' if key == 'radio_on' else 'stopped'
        return isinstance(radio, dict) and radio.get('state') == expected
    if key == 'ir_effect':
        return before['effect'] != after['effect']
    if key == 'ir_dim':
        return before['bright'] > after['bright'] > 0
    if key == 'steady':
        return all(before[k] == sample[k] for sample in readings
                   for k in ('effect', 'bright', 'engine_bri'))
    if key == 'night':
        # Allow HH:MM rounding and the firmware's 30 s scheduler around minute 105.
        return (all(r['bright'] == before['bright'] and r['effect'] == before['effect']
                    for r in readings)
                and all(r['engine_bri'] == before['engine_bri'] for r in readings[:3])
                and all(r['engine_bri'] < before['engine_bri'] for r in readings[6:]))
    return True


def terminal(timeout):
    if not select.select([sys.stdin], [], [], timeout)[0]:
        return None
    line = sys.stdin.readline()
    if not line:
        raise bench.Failure('Потерян терминал оператора')
    return line.strip().lower()


def notice(message):
    print(message, file=sys.stderr, flush=True)


def metrics(s):
    return {k: s[k] for k in ('effect', 'bright', 'engine_bri', 'uptime_s')}


def run(profile, get, read=terminal, notify=notice, clock=time):
    steps = plan(profile)
    report = dict(profile=PROFILES[profile], started=datetime.now(timezone.utc).isoformat(),
                  mode='assisted', steps=steps, samples=0, status='incomplete')
    start = clock.monotonic()
    try:
        s = snapshot(get, profile, None)
        report.update(samples=1, firmware=s['fw'], heap_min=s['heap_min'])
        for step in steps:
            key = step['step']
            begin, end = step['start_min'], step['end_min']
            before, readings = s, []
            step['start'] = metrics(s)
            if step['status'] == 'unsupported':
                notify(f'{begin} мин · На этой плате нет радио. Оставьте свет включённым.')
            else:
                notify(f"{begin}–{end} мин · {step['prompt']}  [ok / fail / skip]")
            for minute in range(begin+1, end+1):
                deadline = start + 60 * minute
                while clock.monotonic() < deadline:
                    reply = read(max(0, deadline - clock.monotonic()))
                    if reply is None or step['status'] == 'unsupported':
                        continue
                    if reply not in ('ok', 'fail', 'skip'):
                        notify('Введите ok, fail или skip.')
                    elif key == 'night' and reply == 'ok' and minute <= 105:
                        notify('Дождитесь 105-й минуты.')
                    else:
                        step['operator'] = reply
                        notify('Ответ записан. Следующий этап по расписанию.')
                if clock.monotonic() - deadline >= 60:
                    raise bench.Failure('Пропущен минутный замер')
                s = snapshot(get, profile, s)
                readings.append(metrics(s))
                report.update(samples=minute+1, heap_min=s['heap_min'])
            step['end'] = metrics(s)
            if step['status'] != 'unsupported':
                answer = step.setdefault('operator', 'timeout')
                if answer in ('ok', 'fail'):
                    step['measurement_ok'] = compare(key, before, readings, get)
                    passed = step['measurement_ok'] and answer == 'ok'
                    step['status'] = 'passed' if passed else 'failed'
                else:
                    step['status'] = 'skipped'
            notify(f"{end} мин · {key} · {step['status']}")
        states = {step['status'] for step in steps}
        if 'failed' in states:
            report['status'] = 'failed'
        elif states <= {'passed', 'unsupported'}:
            report['status'] = 'passed'
    except KeyboardInterrupt:
        report['error'] = 'Остановлено оператором'
    except (bench.Failure, bench.HTTPException, OSError, ValueError) as exc:
        report['error'] = str(exc) if isinstance(exc, bench.Failure) else type(exc).__name__
    report['elapsed_s'] = int(clock.monotonic() - start)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile', choices=PROFILES, default='pro')
    parser.add_argument('--host', type=bench.address)
    parser.add_argument('--run', action='store_true')
    args = parser.parse_args()
    if not args.run:
        print(json.dumps(dict(mode='plan', profile=PROFILES[args.profile], steps=plan(args.profile)),
                         indent=2, ensure_ascii=False))
        return 0
    if not args.host or not sys.stdin.isatty() or sys.platform == 'win32':
        parser.error('Для запуска нужны --host и интерактивный терминал Linux или macOS')
    report = run(args.profile, bench.local(args.host))
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0 if report['status'] == 'passed' else 1


if __name__ == '__main__':
    sys.exit(main())
