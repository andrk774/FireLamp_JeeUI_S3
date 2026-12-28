"""Local scene adapter. Only explicit --apply sends commands. Shared state uses SQLite."""
import argparse
import json
import os
import sqlite3
import time
from contextlib import closing
from pathlib import Path
from urllib.parse import urlencode

from bridge import layout
from fleet import local, request


def integer(value, high):
    if type(value) is not int or not 0 <= value <= high:
        raise ValueError('Integer outside valid range')
    return value


def snapshot(state):
    fields=('profile','fw','width','height','pwr','bright','brtscale','effect','demo','sleep',
            'drawing','stream','playlist','rising')
    return {key:state[key] for key in fields if key in state}


def revision(db, host, state):
    db.execute('CREATE TABLE IF NOT EXISTS states (id TEXT PRIMARY KEY, rev INTEGER, value TEXT)')
    value=json.dumps(snapshot(state),sort_keys=True)
    db.execute('''INSERT INTO states(id,rev,value) VALUES(?,1,?) ON CONFLICT(id)
                  DO UPDATE SET rev=rev+(value<>excluded.value),value=excluded.value''',(host,value))
    return db.execute('SELECT rev FROM states WHERE id=?',(host,)).fetchone()[0]


def idle(state):
    if any(state.get(f) for f in ('stream','drawing','playlist','rising','demo')):
        raise ValueError('Stop demo, stream, playlist and overlays first')


def load(host, fetch):
    return json.loads(fetch(host,'/state'))


def transition(before, target, tenths):
    integer(before,255)
    integer(target,255)
    steps=max(1,integer(tenths,100))
    return [round(before+(target-before)*i/steps) for i in range(1,steps+1)]


def convert(data, state):
    """Translate one brightness transition OR two RGB halves in the PC adapter."""
    if not isinstance(data,dict):
        raise ValueError('Expected an object')
    if 'bri' in data and not data.keys()-{'bri','transition'}:
        scale=integer(state['brtscale'],255)
        if not scale:
            raise ValueError('Zero brightness scale')
        target=round(integer(data['bri'],255)*scale/255)
        steps=transition(state['bright'],target,data.get('transition',0))
        return [('/cmd?bright='+str(b),None) for b in steps]
    if state['profile']!='FireLamp Pro' or set(data)!={'seg'} or state['width']<2:
        raise ValueError('Use bri/transition or two RGB segments on FireLamp Pro')
    zones=[]
    seg=data['seg']
    if not isinstance(seg,list) or len(seg)!=2:
        raise ValueError('Two segments required')
    for i,part in enumerate(seg):
        if not isinstance(part,dict) or part.keys()-{'id','col','sx','fx'} or integer(part['id'],1)!=i:
            raise ValueError('Use ordered segments with IDs 0 and 1')
        colors=part['col']
        if not isinstance(colors,list) or len(colors)!=1 or not isinstance(colors[0],list) or len(colors[0])!=3:
            raise ValueError('One RGB color per segment')
        zones.append(dict(rgb=bytes(integer(c,255) for c in colors[0]).hex(),
                          mode=integer(part.get('fx',0),2),
                          speed=1+integer(part.get('sx',128),255)*7//255))
    return [('/studio',json.dumps(dict(op='zones',zones=zones)).encode())]


def adjust(db,host,payload,expected,apply=False,fetch=request,sleep=time.sleep):
    # Serialize only PC clients using this DB. Other writers on the LAN remain independent.
    with db:
        db.execute('BEGIN IMMEDIATE')
        state=load(host,fetch)
        number=revision(db,host,state)
        idle(state)
        steps=convert(payload,state)
        if not apply:
            return dict(revision=number,commands=len(steps))
        if number!=expected:
            raise ValueError('Revision conflict. Read current state first.')
        for path,body in steps:
            if payload.get('transition'):
                sleep(.1)
            if body is None:
                fetch(host,path)
            else:
                fetch(host,path,body,{'Content-Type':'application/json'})
        # Invalidate peer plans now even if the lamp processes events asynchronously.
        db.execute('UPDATE states SET rev=rev+1 WHERE id=?',(host,))
        return dict(queued=len(steps),revision=number+1)


def save_group(rows, path, fetch=request):
    devices=[]
    for row in rows:
        state=load(row['host'],fetch)
        idle(state)
        devices.append(dict(host=row['host'],state=snapshot(state)))
    raw=json.dumps(dict(schema=1,at=int(time.time()),devices=devices),ensure_ascii=False).encode()
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_BINARY',0),0o600)
    with os.fdopen(fd,'wb') as f:
        f.write(raw)


def compare_group(rows, file, apply=False, fetch=request, sleep=time.sleep):
    if file.get('schema')!=1 or [r['host'] for r in rows]!=[p['host'] for p in file['devices']]:
        raise ValueError('Specify exactly the original group in the same order')
    changes=[]
    for saved in file['devices']:
        host=local(saved['host'])
        cur=load(host,fetch)
        idle(cur)
        prev=saved['state']
        idle(prev)
        if any(prev[k]!=cur[k] for k in ('profile','fw','width','height','brtscale')):
            raise ValueError('Different panel configuration')
        if type(prev['pwr']) is not bool or prev['effect'] not in {
                item['id'] for item in json.loads(fetch(host,'/catalog'))}:
            raise ValueError('Catalog or power mismatch')
        sleepmin=integer(prev['sleep'],1440)
        elapsed=max(0,int(time.time())-int(file['at']))//60
        target=dict(effect=integer(prev['effect'],65535),
                    bright=integer(prev['bright'],integer(cur['brtscale'],255)),
                    on=int(prev['pwr'] and not (sleepmin and elapsed>=sleepmin)),
                    sleep=max(0,sleepmin-elapsed))
        def current(s):
            return dict(effect=s['effect'],bright=s['bright'],on=int(s['pwr']),sleep=s['sleep'])
        if current(cur)!=target:
            changes.append((host,target))
    if apply:
        for host,target in changes:
            fetch(host,'/cmd?'+urlencode(target))
            for _ in range(10):
                sleep(.3)
                if current(load(host,fetch))==target:
                    break
            else:
                raise TimeoutError('State not confirmed, stopped before next device')
    return changes


def bands(state):
    values=state.get('bands',[])
    if not state.get('mic') or not isinstance(values,list) or len(values)!=16:
        raise ValueError('No active sixteen-band analyzer')
    return [integer(v,255) for v in values]


def main():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest='op',required=True)
    for cmd in ('save','restore'):
        parser=sub.add_parser(cmd)
        parser.add_argument('group',type=Path)
        parser.add_argument('file',type=Path)
        if cmd=='restore':
            parser.add_argument('--apply',action='store_true')
    change=sub.add_parser('adjust')
    change.add_argument('host',type=local)
    change.add_argument('payload',type=json.loads)
    change.add_argument('--db',type=Path,required=True)
    change.add_argument('--expected',type=int)
    change.add_argument('--apply',action='store_true')
    a=p.parse_args()
    if a.op=='adjust':
        with closing(sqlite3.connect(a.db,timeout=20)) as db:
            result=adjust(db,a.host,a.payload,a.expected,a.apply)
    else:
        rows=layout(json.loads(a.group.read_text(encoding='utf8')))
        if a.op=='save':
            save_group(rows,a.file)
            return
        result=compare_group(rows,json.loads(a.file.read_text(encoding='utf8')),a.apply)
    print(json.dumps(result,ensure_ascii=False))


if __name__=='__main__':
    main()
