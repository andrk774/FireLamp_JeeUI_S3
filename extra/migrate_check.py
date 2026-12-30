"""Offline audit of a FireLamp backup, optional scene links, and animation files. Never deletes files."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import hashlib

import portable
from pixel_movie import inspect

CLIP=re.compile(r'(?<![A-Za-z0-9_.-])(?:/animations/)?([A-Za-z0-9_-]{1,90}\.(?:332|565))(?!\w)')
NAME=re.compile(r'^[a-zA-Z0-9_-]{1,48}$')


def walk(item):
    if isinstance(item,dict):
        for v in item.values():
            yield from walk(v)
    elif isinstance(item,list):
        for v in item:
            yield from walk(v)
    elif isinstance(item,str):
        yield item


def graph(data,profiles,events=0):
    """Read the explicit project map. The firmware backup alone cannot describe phone buttons."""
    errors=[]
    scenes=data.get('scenes',{})
    bindings=data.get('buttons',{})
    if not all(type(t) is dict and len(t)<=512 and all(NAME.fullmatch(k) for k in t)
               for t in (scenes,bindings)):
        raise ValueError('invalid scene map')
    for key,value in scenes.items():
        if not isinstance(value,dict) or set(value)-{'preset','next','clip','colors','schedule'}:
            errors.append('scenes.'+key)
            continue
        preset=value.get('preset')
        if preset is not None and (type(preset) is not list or len(preset)!=2 or
                                   not isinstance(preset[0],str) or type(preset[1]) is not int or
                                   not 0<=preset[1]<profiles.get(preset[0],0)):
            errors.append(f'scenes.{key}.preset')
        if 'clip' in value and not (type(value['clip']) is str and CLIP.fullmatch(value['clip'])):
            errors.append(f'scenes.{key}.clip')
        if 'schedule' in value:
            n=value['schedule']
            if type(n) is not int or not 0<=n<events:
                errors.append(f'scenes.{key}.schedule')
        if 'colors' in value:
            colors=value['colors']
            if not isinstance(colors,list) or not 1<=len(colors)<=256:
                errors.append(f'scenes.{key}.colors')
            else:
                for n,c in enumerate(colors):
                    if not isinstance(c,str) or not re.fullmatch('#[0-9a-fA-F]{6}',c):
                        errors.append(f'scenes.{key}.colors[{n}]')
    for source,target in [*(('buttons.'+k,v) for k,v in bindings.items()),*(('scenes.'+k,k) for k in scenes)]:
        if target is None:
            errors.append(source+' invalid target')
            continue
        chain=[]
        while target is not None:
            if type(target) is not str or not NAME.fullmatch(target):
                errors.append(source+' invalid target')
                break
            if target in chain:
                errors.append(source+' cycle '+target)
                break
            if target not in scenes:
                errors.append(source+' missing '+target)
                break
            chain.append(target)
            row=scenes[target]
            if not isinstance(row,dict):
                break
            target=row.get('next')
    return errors


def audit(archive,links,directory,*,capture=None,capacity=0):
    files=portable.files_of(archive)
    effects=portable.effect_index()
    controls=portable.load(portable.MANIFEST)
    errors=[]
    used=set()
    missing=[]
    profiles={}
    event_count=0
    for index,(path,raw) in enumerate(files.items()):
        try:
            value=portable.loads(raw) if isinstance(raw,str) else raw
            if not isinstance(value,(dict,list)):
                raise ValueError()
        except (TypeError,ValueError):
            errors.append(f'files[{index}] invalid JSON')
            continue
        for text in walk(value):
            used.update(CLIP.findall(text))
        if path=='/omnicron.json':
            events=value.get('event') if type(value) is dict else None
            if type(events) is not list or len(events)>512:
                errors.append(path+'.event')
                continue
            event_count=len(events)
            for i,e in enumerate(events):
                try:
                    portable.schedule({'event':[e]},None,effects,{'disabled_events':0})
                except (TypeError,ValueError,KeyError):
                    errors.append(f'{path}.event[{i}]')
        match=portable.PROFILE_PATH.fullmatch(path)
        if not match or path=='/eff/controls.json':
            continue
        effect=match[1]
        presets=value.get('profiles') if type(value) is dict else None
        if effect not in controls or not isinstance(presets,list):
            errors.append(path+'.profiles')
            continue
        profiles[effect]=len(presets)
        for i,preset in enumerate(presets):
            field=f'{path}.profiles[{i}].ctrls'
            if not isinstance(preset,dict) or not isinstance(preset.get('ctrls'),dict):
                errors.append(field)
                continue
            for c in controls[effect]['ctrls']:
                key=c.get('label')
                if c.get('type')!='palette' or key not in preset['ctrls']:
                    continue
                selected=preset['ctrls'][key]
                if type(selected) is not int or not c.get('min',0)<=selected<=c.get('max',255):
                    errors.append(field+'.'+key)
    errors.extend(graph(links,profiles,event_count))
    for text in walk(links):
        used.update(CLIP.findall(text))
    entries=directory.iterdir() if directory.is_dir() and not directory.is_symlink() else ()
    clips={p.name:p for p in entries if not p.is_symlink() and p.is_file() and CLIP.fullmatch(p.name)}
    for name in used:
        if name not in clips:
            missing.append(name)
            continue
        path=clips[name]
        if path.stat().st_size>33554433:
            errors.append(name+' size')
            continue
        try:
            if capture is not None and path.stat().st_size>capacity:
                errors.append(name+' capacity')
                continue
            data=path.read_bytes()
            inspect(data,path.suffix[1:])
            if capture is not None:
                capture['/animations/'+name]=data
                capacity-=len(data)
        except ValueError:
            errors.append(name+' size')
    # Unknown files, disabled schedules and unmatched bindings must not be auto-deleted.
    skipped=len(archive.get('skipped',[]))
    return dict(errors=errors,missing=sorted(missing),referenced=sorted(used),skipped=skipped,
                candidates=[] if errors or missing or skipped else sorted(set(clips)-used))


# A portable project may also carry a local resource tree. File names are
# relative to its root, never to the current directory or the original board.
SETTING=re.compile(r'/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.json')
RESOURCE=re.compile(r'(?:[\w-]+/)*[\w-]+(?:\.[\w-]+)*')
FILE_REF=re.compile(r'(?i)(?:^|[\s=,;])(/?(?:[\w-]+/)*[\w.-]+\.(?:json|mp3|wav|ogg|bin|dat|txt|gif|png|jpg|bmp|ttf|otf|fnt|csv|js|css|html|svg|raw))(?=$|[\s,;])')
NETWORK=re.compile(r'(?i)\b[a-z][a-z0-9+.-]*://|^//')
FILE_FIELDS={'file','filename','path','asset','src','url','uri','clip','include','resource','link','href'}


def portable_plan(archive,links,root,capacity):
    """Collect all bytes before formatting the disposable filesystem. Never fetch URLs."""
    files=portable.files_of(archive)
    if root.is_symlink() or not root.is_dir() or (root/'animations').is_symlink():
        raise ValueError('unsafe resource folder')
    if not isinstance(archive.get('skipped',[]),list):
        raise ValueError('invalid skipped list')
    payload={}
    report=audit(archive,links,root/'animations',capture=payload,capacity=capacity)
    errors=report['errors']
    missing=set(report['missing'])
    required=set()
    scope=archive.get('scope','full')
    if scope not in ('full','presets') or not files:
        errors.append('invalid scope or empty backup')
    if scope=='full' and portable.SCHEDULE not in files:
        missing.add(portable.SCHEDULE)
    if set(links)-{'buttons','scenes','resources'}:
        errors.append('unknown link section')
    scenes=links.get('scenes',{})

    def need(name):
        if not isinstance(name,str) or NETWORK.search(name):
            errors.append('network or invalid resource')
            return
        name=name.removeprefix('/').removeprefix('./')
        if not RESOURCE.fullmatch(name) or len(name.encode())>190 or name.endswith(('.stage','.prior')):
            errors.append('unsafe resource path')
            return
        if CLIP.fullmatch(name):
            name='animations/'+name
        if name.endswith(('.332','.565')) and not CLIP.fullmatch('/'+name):
            errors.append('unsafe clip path')
            return
        if len(required)>=1024:
            raise ValueError('too many dependencies')
        required.add('/'+name)

    def scan(value,field=''):
        if isinstance(value,dict):
            for k,v in value.items():
                scan(v,k.lower())
        elif isinstance(value,list):
            for item in value:
                scan(item,field)
        elif isinstance(value,str) and value.strip():
            value=value.strip()
            if NETWORK.search(value):
                errors.append('network dependency')
            elif field in FILE_FIELDS or value.startswith(('/', './','../')) or '\\' in value:
                need(value)
            else:
                for name in FILE_REF.findall(value):
                    need(name)
                for clip in CLIP.findall(value):
                    need(clip)

    for i,(key,raw) in enumerate(files.items()):
        if (not SETTING.fullmatch(key) or len(key)>190 or key=='/eff/controls.json' or
                (scope=='presets' and not portable.PROFILE_PATH.fullmatch(key))):
            errors.append(f'files[{i}] unsafe destination')
            continue
        if not isinstance(raw,str) or len(raw.encode())>portable.FILE_LIMIT:
            errors.append(f'files[{i}] invalid size or encoding')
            continue
        try:
            value=portable.loads(raw)
        except ValueError:
            continue  # audit already reported malformed JSON
        payload[key]=raw.encode()
        scan(value)
        if key==portable.SCHEDULE and isinstance(value,dict) and isinstance(value.get('event'),list):
            for n,event in enumerate(value['event']):
                if isinstance(event,dict) and 'scene' in event:
                    target=event['scene']
                    if not isinstance(target,str) or target not in scenes:
                        errors.append(f'{key}.event[{n}].scene')
    scan(archive.get('nvs',{}))
    scan(scenes)
    resources=links.get('resources',{})
    if not isinstance(resources,dict):
        raise ValueError('resources must map local paths to SHA-256')
    for name,checksum in resources.items():
        if not isinstance(checksum,str) or not re.fullmatch('[a-f0-9]{64}',checksum) or not name.startswith('/'):
            errors.append('invalid resource manifest')
            continue
        need(name)

    # A JSON resource can itself refer to more assets. Track processed paths
    # independently of existence to terminate cycles and repeated references.
    seen=set()
    total=sum(map(len,payload.values()))
    while pending:=required-seen:
        for name in sorted(pending):
            seen.add(name)
            if name in payload:
                continue
            file=root
            for part in name[1:].split('/'):
                file=file/part
                if file.is_symlink():
                    errors.append('unsafe resource link')
                    break
            else:
                if not file.is_file():
                    missing.add(file.name if CLIP.fullmatch(name) else name)
                    continue
                if file.stat().st_size>capacity-total:
                    errors.append('resource capacity exceeded')
                    continue
                with file.open('rb') as stream:
                    data=stream.read(capacity-total+1)
                if not data or len(data)>capacity-total:
                    errors.append('invalid resource size')
                    continue
                if name.endswith('.json'):
                    try:
                        scan(portable.loads(data.decode('utf-8-sig')))
                    except ValueError:
                        errors.append('invalid JSON resource '+name)
                elif CLIP.fullmatch(name):
                    try:
                        inspect(data,file.suffix[1:])
                    except ValueError:
                        errors.append(name+' size')
                payload[name]=data
                total+=len(data)
    for name,expected in resources.items():
        if name in payload and hashlib.sha256(payload[name]).hexdigest()!=expected:
            errors.append('resource checksum '+name)
    if total>capacity:
        errors.append('archive capacity exceeded')
    if any(str(parent) in payload for name in payload for parent in Path(name).parents):
        errors.append('a file masks a required directory')
    report['referenced']=sorted(set(report['referenced'])|{Path(name).name for name in required if CLIP.fullmatch(name)})
    report.update(resources=sorted(payload.keys()-files.keys()),missing=sorted(missing),candidates=[])
    report['ready']=not (errors or missing or report['skipped'])
    return report,payload if report['ready'] else {}


def serial_id(port,execute=subprocess.run):
    """Read an ESP identifier with esptool. The port must be chosen explicitly."""
    if not re.fullmatch(r'(?:COM[1-9][0-9]*|/dev/(?:tty[A-Za-z0-9_.-]+|cu\.[A-Za-z0-9_.-]+))',port):
        raise ValueError('select a single serial port')
    result=execute([sys.executable,'-m','esptool','--port',port,'read_mac'],capture_output=True,
                   text=True,timeout=35)
    address=re.search(r'(?im)^\s*(?:base\s+)?MAC:\s*((?:[a-f0-9]{2}:){5}[a-f0-9]{2})\b',result.stdout)
    if result.returncode or not address:
        raise ValueError('ESP identity not confirmed')
    return hashlib.sha256(address[1].lower().encode()).hexdigest()


def match(port,file,register=False,read=serial_id):
    token=read(port)
    if register:
        with file.open('x',encoding='ascii') as stream:
            stream.write(token+'\n')
    elif file.read_text(encoding='ascii').strip()!=token:
        raise ValueError('Different board. Re-identify the device before programming.')
    return {'matched':True}


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    actions=cli.add_subparsers(dest='op',required=True)
    check=actions.add_parser('audit')
    check.add_argument('backup',type=Path)
    check.add_argument('animations',type=Path)
    check.add_argument('--links',type=Path)
    usb=actions.add_parser('identity')
    usb.add_argument('port')
    usb.add_argument('file',type=Path)
    usb.add_argument('--register',action='store_true')
    args=cli.parse_args()
    if args.op=='identity':
        print(json.dumps(match(args.port,args.file,args.register)))
    else:
        data=audit(portable.load(args.backup),portable.load(args.links) if args.links else {},args.animations)
        print(json.dumps(data,indent=2))
        if data['errors'] or data['missing'] or data['skipped']:
            raise SystemExit(2)
