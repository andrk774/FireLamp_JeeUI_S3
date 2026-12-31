"""Create an isolated, optional PlatformIO project without local credentials."""
from pathlib import Path
import argparse
import gzip
import json
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
FEATURES = {
    'lamp': {'PWRLIMIT', 'REALTIME'},
    'clock': {'PWRLIMIT'},
    'audio': {'PWRLIMIT', 'MIC'},
}
BOARDS = ['esp32S3_16MiB', 'esp32', 'esp32_lite']

def config(source, revisions, board, mode):
    def lock(match):
        rev = revisions[match[2]]
        if not re.fullmatch('[a-f0-9]{40}', rev):
            raise ValueError('Bad Git revision')
        return match[1] + match[2] + '#' + rev
    data, count = re.subn(r'(?m)^([ \t]+)(https://github\.com/[^#\s]+)(?:#\S+)?$', lock, source)
    if not count:
        raise ValueError('Dependency list has changed')
    if mode != 'full':
        if board == 'esp32_lite' and mode not in ('clock',):
            raise ValueError('Lite does not include audio or network streams')
        data = re.sub(r'(?m)^[ \t]+-DLAMP_FEATURE_(\w+)[ \t]*$', lambda m: m[0] if m[1] in FEATURES[mode] else '', data)
    return re.sub(r'(?m)^default_envs = .*$', 'default_envs = '+board, data)

def localized(raw, lang, menu=False):
    info = json.loads(raw)
    if menu:
        out = [row for row in info if row['value']==lang]
        if len(out)!=1:
            raise ValueError('Unexpected language list')
    else:
        out = {lang:info[lang]}
    return json.dumps(out, ensure_ascii=False, separators=(',',':')).encode()

def prepare(dest, board, mode, lang, driver):
    if dest.exists() or dest.resolve().is_relative_to(ROOT):
        raise ValueError('Select a new directory outside this repository')
    cfg = config((ROOT/'platformio.ini').read_text(),json.loads((ROOT/'profiles/revisions.json').read_text()),board,mode)
    dest.mkdir(parents=True)
    inputs = ['lib','src','data','resources','boards','include','extra','licenses','profiles']
    if board == 'esp32S3_16MiB':
        inputs.append('vendor/esp_audio_codec')
    for name in inputs:
        if (ROOT/name).is_dir():
            shutil.copytree(ROOT/name, dest/name, ignore=shutil.ignore_patterns('user_config.h', 'user_cfg*','__pycache__','*.pyc','.git'))
    # Keep the strip and panel renderer in sync even in isolated builds.
    shared = Path('firmware/mini8266/src/balance.hpp')
    (dest/shared).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT/shared, dest/shared)
    for name in ['LICENSE','LICENSE-MIT','ci_envs.ini']:
        shutil.copyfile(ROOT/name, dest/name)
    (dest/'platformio.ini').write_text(cfg)
    if driver != 'both':
        display = dest/'src/display.cpp'
        code = display.read_text()
        # Fail closed even when a saved configuration requests the other engine.
        disable = ['_start_hub75'] if driver=='rmt' else ['_start_rmt','_start_rmt_engine']
        for function in disable:
            code, n = re.subn(r'(bool LEDDisplay::'+function+r'\([^)]*\)\{).*?^\}',r'\1\n    return false;\n}',code,flags=re.M|re.S)
            if n!=1:
                raise ValueError('Unknown display engine implementation')
        display.write_text(code)
    if lang!='all':
        for name in ['ui.i18n.json','ui_embui.i18n.json.gz','ui_embui.lang.json.gz']:
            path=dest/'resources/html/js'/name
            gz=name.endswith('.gz')
            raw=gzip.decompress(path.read_bytes()) if gz else path.read_bytes()
            result=localized(raw,lang,'lang.' in name)
            path.write_bytes(gzip.compress(result,mtime=0) if gz else result)
    (dest/'selection.json').write_text(json.dumps(dict(board=board,mode=mode,language=lang,driver=driver),indent=2)+'\n')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('dest',type=Path)
    p.add_argument('--board',choices=BOARDS,default=BOARDS[0])
    p.add_argument('--mode',choices=['full', *FEATURES],default='full')
    p.add_argument('--driver',choices=['both','hub75','rmt'],default='both')
    p.add_argument('--lang',choices=['ru','en','all'],default='all')
    p.add_argument('--build',action='store_true')
    args=p.parse_args()
    prepare(args.dest,args.board,args.mode,args.lang,args.driver)
    if args.build:
        for target in [[],['-t','buildfs']]:
            subprocess.run(['pio','run','-e',args.board,*target],check=True,cwd=args.dest)
