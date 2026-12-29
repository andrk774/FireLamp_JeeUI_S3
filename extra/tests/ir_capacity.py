"""Opt-in write/restart/read test for a dedicated S3 bench. No writes on import."""
import argparse
from http.client import HTTPConnection
import json
from pathlib import Path
import bench


def profiles(data):
    return {k:data[k] for k in ('keys','layout')}


def full():
    # 48-bit identifiers exercise all bytes of each slot. No power actions.
    return {'layout':[44]*3,
            'keys':[[i,8,f'AABBCC{i:06X}']+[42]*9 for i in range(132)]}


def write(host, body):
    conn=HTTPConnection(bench.address(host),80,timeout=8)
    try:
        conn.request('POST','/api/ir',json.dumps(body,separators=(',',':')),
                     {'Content-Type':'application/json','Connection':'close'})
        response=conn.getresponse()
        if response.status!=200:
            raise bench.Failure('Запись профиля вернула HTTP '+str(response.status))
        return bench.decode(response.read(2048))
    finally:
        conn.close()


def run(get,post,restart,backup):
    state=bench.verify(get('/state'))
    if state['uptime_s']<10:
        raise bench.Failure('Дождитесь запуска платы')
    before=get('/api/ir')
    if before.get('armed'):
        raise bench.Failure('Идёт обучение')
    original=profiles(before)
    with backup.open('x',encoding='utf-8') as f:
        json.dump(original,f,separators=(',',':'))
    sample=full()
    if original==sample:
        raise bench.Failure('Набор уже записан. Проверьте резервную копию')
    try:
        post(dict(sample,version=before['version']))
        if profiles(get('/api/ir'))!=sample:
            raise bench.Failure('Ошибка чтения перед сбросом')
        result=restart()
        if profiles(get('/api/ir'))!=sample:
            raise bench.Failure('Ошибка чтения после перезапуска')
        return result
    finally:
        # An HTTP timeout can happen even when a write has actually succeeded.
        bench.verify(get('/state'),state['elf'])
        now=get('/api/ir')
        if profiles(now)==sample:
            post(dict(original,version=now['version']))
        if profiles(get('/api/ir'))!=original:
            raise bench.Failure('Обнаружены другие привязки. Проверьте резервную копию '+str(backup))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('ip',type=bench.address)
    p.add_argument('--backup',type=Path,required=True)
    p.add_argument('--reset-port',required=True)
    p.add_argument('--usb-serial',required=True)
    p.add_argument('--allow-temporary-write-and-reset',action='store_true',required=True)
    args=p.parse_args()
    get=bench.local(args.ip)
    reset=lambda: bench.usb_reset(args.reset_port,args.usb_serial)
    print(run(get,lambda body:write(args.ip,body),lambda:bench.reboot(get,reset),args.backup))
    print('Проверены 132 назначения, исходные профили восстановлены')
