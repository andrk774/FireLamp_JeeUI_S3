"""Summarize workflow dispatch gates without treating omitted jobs as passed."""
import json
import os


def report(results,event,ref,requested):
    def row(name,job,reason=''):
        status=results[job]['result']
        if reason:
            return f'| {name} | skipped | {reason} |'
        if status=='skipped':
            why='Пропуск из-за зависимости или остановки запуска'
        elif status=='success':
            why='Завершено'
        else:
            why='Проверить журнал задания'
        return f'| {name} | {status} | {why} |'
    return [
        '| Проверка | Статус задания | Причина |','|---|---|---|',
        row('Публикация','release','Нет тега v*' if not ref.startswith('refs/tags/v') else ''),
        row('Обновление Remote','remote_upgrade','Не выбрано при ручном запуске' if not requested else ''),
        row('Сравнение профилей','build','Сравнение только в pull request' if event!='pull_request' else ''),
        row('Таймер Lite','compatibility'),
        '| Таймер остальных профилей | skipped | Проверяется только на esp32_lite |'
    ]


if __name__=='__main__':
    print('\n'.join(report(json.loads(os.environ['JOB_RESULTS']),os.environ['GITHUB_EVENT_NAME'],
                           os.environ['GITHUB_REF'],os.environ.get('UPGRADE_REQUESTED')=='true')))
