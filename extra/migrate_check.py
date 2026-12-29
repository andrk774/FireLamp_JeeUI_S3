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


def graph(data,profiles):
    """Read the explicit project map. The firmware backup alone cannot describe phone buttons."""
    errors=[]
    scenes=data.get('scenes',{})
    bindings=data.get('buttons',{})
    if not all(type(t) is dict and len(t)<=512 and all(NAME.fullmatch(k) for k in t)
               for t in (scenes,bindings)):
        raise ValueError('invalid scene map')
    for key,value in scenes.items():
        if not isinstance(value,dict) or set(value)-{'preset','next','clip','colors'}:
            errors.append('scenes.'+key)
            continue
        preset=value.get('preset')
        if preset is not None and (type(preset) is not list or len(preset)!=2 or
                                   not isinstance(preset[0],str) or type(preset[1]) is not int or
                                   not 0<=preset[1]<profiles.get(preset[0],0)):
            errors.append(f'scenes.{key}.preset')
        if 'clip' in value and not (type(value['clip']) is str and CLIP.fullmatch(value['clip'])):
            errors.append(f'scenes.{key}.clip')
        if 'colors' in value:
            colors=value['colors']
            if not isinstance(colors,list) or not 1<=len(colors)<=256:
                errors.append(f'scenes.{key}.colors')
            else:
                for n,c in enumerate(colors):
                    if not isinstance(c,str) or not re.fullmatch('#[0-9a-fA-F]{6}',c):
                        errors.append(f'scenes.{key}.colors[{n}]')
    for source,target in [*(('buttons.'+k,v) for k,v in bindings.items()),*(('scenes.'+k,k) for k in scenes)]:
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


def audit(archive,links,directory):
    files=portable.files_of(archive)
    effects=portable.effect_index()
    controls=portable.load(portable.MANIFEST)
    errors=[]
    used=set()
    missing=[]
    profiles={}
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
    errors.extend(graph(links,profiles))
    for text in walk(links):
        used.update(CLIP.findall(text))
    clips={p.name:p for p in directory.iterdir() if not p.is_symlink() and p.is_file() and CLIP.fullmatch(p.name)}
    for name in used:
        if name not in clips:
            missing.append(name)
            continue
        path=clips[name]
        if path.stat().st_size>33554433:
            errors.append(name+' size')
            continue
        try:
            inspect(path.read_bytes(),path.suffix[1:])
        except ValueError:
            errors.append(name+' size')
    # Unknown files, disabled schedules and unmatched bindings must not be auto-deleted.
    skipped=len(archive.get('skipped',[]))
    return dict(errors=errors,missing=sorted(missing),referenced=sorted(used),skipped=skipped,
                candidates=[] if errors or missing or skipped else sorted(set(clips)-used))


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
