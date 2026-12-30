"""Offline FireLamp package verification, resumable local staging and migration rehearsal."""
import argparse
import csv
import gzip
import hashlib
import html
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit

HERE=Path(__file__).resolve().parent
PROFILES={'esp32S3_16MiB':'default_16MB','esp32':'esp32_4MiB','esp32_lite':'esp32_4MiB'}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files=set()

    def handle_starttag(self,tag,attributes):
        attrs=dict(attributes)
        value=attrs.get('src') if tag=='script' else attrs.get('href') if tag=='link' and attrs.get('rel')=='stylesheet' else None
        if value:
            item=urlsplit(value)
            if item.scheme or item.netloc:
                raise ValueError('external dependency '+value)
            self.files.add(item.path.removeprefix('/').removeprefix('./'))


def bundle(folder):
    files={}
    refs={}
    for p in sorted(folder.iterdir()):
        if not p.is_file() or p.is_symlink() or not re.fullmatch(r'[A-Za-z0-9_-]+\.(?:js(?:\.gz)?|html|css|svg|webmanifest)|ui-version\.txt',p.name):
            continue
        logical=p.name.removesuffix('.gz')
        if logical in files:
            raise ValueError('duplicate '+logical)
        if p.name.endswith('.gz'):
            with gzip.open(p,'rb') as f:
                if len(f.read(2**21+1))>2**21:
                    raise ValueError('oversize '+logical)
        if logical.endswith('.html'):
            parser=Assets()
            parser.feed(p.read_text(encoding='utf-8'))
            parser.close()
            refs[logical]=sorted(parser.files)
        files[logical]={'name':p.name,'size':p.stat().st_size,'sha256':digest(p)}
    if 'pro.html' not in refs or 'ui-version.txt' not in files or not (folder/'ui-version.txt').read_text().strip().isdecimal():
        raise ValueError('missing main page or version')
    for page,deps in refs.items():
        missing=set(deps)-files.keys()
        if missing:
            raise ValueError(f'{page} requires '+', '.join(sorted(missing)))
    return files,refs


def transfer(source,target,pages=(),apply=False):
    """Only prepare a local staging directory. Never touch hardware or settings."""
    files,refs=bundle(source)
    if target.resolve()==source.resolve() or target.is_symlink():
        raise ValueError('select a separate staging folder')
    include=set(files)
    if pages:
        include=set()
        for page in pages:
            if page not in refs:
                raise ValueError('unknown page '+page)
            include.update([page,*refs[page]])
    changes=[]
    for logical in sorted(include,key=lambda k:(k=='ui-version.txt',k.endswith('.html'),k)):
        entry=files[logical]
        name=entry['name']
        out=target/name
        twin=target/(logical if name.endswith('.gz') else logical+'.gz')
        if out.is_symlink() or twin.is_symlink() or (logical.endswith('.js') and twin.exists()):
            raise ValueError('resolve duplicate or symlink '+logical)
        if not out.is_file() or digest(out)!=entry['sha256']:
            changes.append(entry)
    if apply:
        target.mkdir(parents=True,exist_ok=True)
        for entry in changes:
            name=entry['name']
            with tempfile.NamedTemporaryFile(dir=target,delete=False) as f:
                tmp=Path(f.name)
                f.write((source/name).read_bytes())
            try:
                if digest(tmp)!=entry['sha256']:
                    raise ValueError('source changed '+name)
                tmp.replace(target/name)
            finally:
                tmp.unlink(missing_ok=True)
    return {'bytes':sum(x['size'] for x in changes),'files':changes,'partial':bool(pages)}


def layout(file):
    items=[]
    with file.open(encoding='utf-8') as stream:
        for fields in csv.reader(line for line in stream if line.strip() and not line.lstrip().startswith('#')):
            name,_,_,address,size,*_=[x.strip() for x in fields]
            start=int(address,0)
            end=start+int(size,0)
            if end<=start or start<0 or any(start<b and a<end for _,a,b in items):
                raise ValueError('invalid layout')
            items.append((name,start,end))
    return items


def compare(old,new):
    left,right=layout(old),layout(new)
    width=max(b for _,_,b in left+right)
    lines=['<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="360" viewBox="0 0 1100 360">',
           '<rect width="1100" height="360" fill="#102036"/>',
           '<g font-family="sans-serif" font-size="16" fill="white">']
    def coord(n):return round(1000*n/width,2)
    def label(y,text):lines.append(f'<text x="38" y="{y}">{html.escape(text)}</text>')
    for i,items in enumerate((left,right)):
        y=52+i*104
        label(y-15,('Старая' if not i else 'Новая')+' разметка · '+', '.join(f'{name} от {a:#x}' for name,a,b in items))
        for j,(name,a,b) in enumerate(items):
            color='#f7bd63' if name in ('nvs','spiffs') else ['#2cbea0','#3584b9'][j%2]
            lines.append(f'<rect x="{38+coord(a)}" y="{y}" width="{max(1,coord(b-a))}" height="42" fill="{color}"/>')
    lost=[]
    for n,a,b in left:
        if n not in ('nvs','spiffs') or (n,a,b) in right:
            continue
        lost.append(n)
        for tag,c,d in right+[('вне памяти',max(end for _,_,end in right),width)]:
            x,y=max(a,c),min(b,d)
            if x<y:
                lines.append(f'<rect x="{38+coord(x)}" y="222" width="{max(1,coord(y-x))}" height="24" fill="#ff6666"><title>{html.escape(n+" → "+tag)} · {x:#x}…{y-1:#x}</title></rect>')
    label(280,'Жёлтым отмечены данные. Красным отмечен риск при смене разметки · '+(', '.join(lost) or 'совпадение границ'))
    label(315,'Заводской образ перезаписывает память даже при совпадающей разметке. Проверьте чип и сохраните копию.')
    return '\n'.join(lines+['</g></svg>'])


def _stage(fs,size,files):
    """Apply a complete, validated plan only inside a disposable LittleFS copy."""
    def exists(name):
        folder,_,basename=name.rpartition('/')
        return basename in fs.listdir(folder or '/')
    free=lambda:size-fs.used_block_count*4096
    initial=free()
    for folder in sorted({name.rpartition('/')[0] for name in files}-{''}):
        fs.makedirs(folder,exist_ok=True)
    if any(exists(key+suffix) for key in files for suffix in ('.prior','.stage')):
        raise ValueError('previous recovery files')
    for key,value in files.items():
        with fs.open(key+'.stage','wb') as f:
            f.write(value)
        with fs.open(key+'.stage','rb') as f:
            if f.read()!=value:
                raise ValueError('readback failed')
    staged=free()
    for key in files:
        if exists(key):
            fs.rename(key,key+'.prior')
        fs.rename(key+'.stage',key)
    committed=free()
    for key in files:
        if exists(key+'.prior'):
            fs.remove(key+'.prior')
    # Unmount and read committed names again to verify directory metadata too.
    fs.unmount()
    fs.mount()
    for key,expected in files.items():
        with fs.open(key,'rb') as f:
            if f.read()!=expected:
                raise ValueError('committed readback failed')
    return {'files':len(files),'verified':len(files),'initialFree':initial,'stagingFree':staged,
            'commitFree':committed,'finalFree':free()}


def restore(image,backup):
    import portable
    from migrate_check import SETTING
    from littlefs import LittleFS
    size=image.stat().st_size
    if size%4096 or not 16384<=size<=16*1024*1024 or backup.stat().st_size>portable.MAX_SIZE:
        raise ValueError('invalid size')
    files=portable.files_of(portable.load(backup))
    if not files:
        raise ValueError('invalid backup')
    for key,value in files.items():
        if not SETTING.fullmatch(key) or key=='/eff/controls.json' or len(key)>190:
            raise ValueError('invalid destination')
        if not isinstance(value,str) or len(value.encode())>portable.FILE_LIMIT or not isinstance(portable.loads(value),(dict,list)):
            raise ValueError('invalid setting')
    fs=LittleFS(block_size=4096,block_count=size//4096,read_size=256,prog_size=256,cache_size=256,mount=False)
    fs.context.buffer[:]=image.read_bytes()
    fs.mount()
    try:
        return _stage(fs,size,{key:value.encode() for key,value in files.items()})
    finally:
        fs.unmount()


def rehearse(backup,resources,links,profile):
    """Test a blank partition, with no dependency on a connected or installed lamp."""
    import portable
    from migrate_check import portable_plan
    from littlefs import LittleFS,LittleFSError
    if profile not in PROFILES:
        raise ValueError('unknown profile')
    size=next(b-a for n,a,b in layout(HERE/(PROFILES[profile]+'.csv')) if n=='spiffs')
    try:
        if backup.is_symlink() or not backup.is_file() or backup.stat().st_size>portable.MAX_SIZE:
            raise ValueError('invalid backup')
        if links.is_symlink() or not links.is_file():
            raise ValueError('missing scene links')
        report,payload=portable_plan(portable.load(backup),portable.load(links),resources,size)
    except (OSError,ValueError,RecursionError):
        return {'ready':False,'errors':['invalid or inaccessible archive, link map or resources'],'missing':[]}
    report.update(profile=profile,capacity=size)
    if report['ready']:
        fs=LittleFS(block_size=4096,block_count=size//4096,read_size=256,prog_size=256,cache_size=256)
        try:
            report['image']=_stage(fs,size,payload)
        except (ValueError,OSError,LittleFSError):
            report['ready']=False
            report['errors'].append('LittleFS capacity or readback failure')
        finally:
            fs.unmount()
    return report


def verify(folder,profile):
    if profile not in PROFILES:
        raise ValueError('unknown profile')
    base=folder/profile
    report=json.loads((base/'report.json').read_text())
    program=base/'firmware.bin'
    fs=base/'littlefs.bin'
    image=base/'factory.bin'
    if report['env']!=profile or report['app_sha256']!=digest(program):
        raise ValueError('wrong report or application')
    parts={n:(a,b) for n,a,b in layout(HERE/(PROFILES[profile]+'.csv'))}
    a,b=parts['app0']
    c,d=parts['spiffs']
    raw=image.read_bytes()
    if len(raw)!=d or len(raw)!=report['flash'] or program.stat().st_size>b-a or raw[a:a+program.stat().st_size]!=program.read_bytes() or raw[c:d]!=fs.read_bytes():
        raise ValueError('inconsistent factory image')
    ui,refs=bundle(folder/'ui')
    from littlefs import LittleFS
    memory=LittleFS(block_size=4096,block_count=(d-c)//4096,read_size=256,prog_size=256,cache_size=256,mount=False)
    memory.context.buffer[:]=raw[c:d]
    memory.mount()
    try:
        for item in ui.values():
            with memory.open('/'+item['name'],'rb') as data:
                if hashlib.sha256(data.read()).hexdigest()!=item['sha256']:
                    raise ValueError('ui mismatched '+item['name'])
        if any(name.endswith('.html') and name not in refs for name in memory.listdir('/')):
            raise ValueError('incomplete UI')
    finally:
        memory.unmount()
    return {'profile':profile,'images':{p.name:digest(p) for p in (program,image,fs)},'ui':ui,'dependencies':refs}


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    sub=cli.add_subparsers(dest='task',required=True)
    for key,fields in [('ui',['source','target']),('flash-map',['old','new']),('restore',['image','backup']),('verify',['folder'])]:
        cmd=sub.add_parser(key)
        for field in fields:
            cmd.add_argument(field,type=Path)
        if key=='ui':
            cmd.add_argument('--copy',action='store_true')
            cmd.add_argument('--page',action='append',default=[])
        elif key=='verify':
            cmd.add_argument('profile',choices=sorted(PROFILES))
    trial=sub.add_parser('rehearse',help='Check dependencies, stage on a blank in-memory volume and verify',
                         description='Эмуляция в памяти. Полной копии нужен /omnicron.json. '
                         'Укажите корень локальных файлов с подкаталогом animations и карту связей из '
                         'profiles/scene-links.json или {} без назначений. В сцене поле schedule задаёт '
                         'номер события с нуля. Для внешних данных можно добавить в карту объект resources '
                         'с ключами вида /fonts/face.bin и значениями SHA-256 в нижнем регистре. '
                         'Сетевые ресурсы считаются недоступными. Проверка не моделирует NVS и GPIO.')
    trial.add_argument('backup',type=Path)
    trial.add_argument('resources',type=Path,help='Local asset tree, including animations/')
    trial.add_argument('--links',type=Path,required=True,help='Project scene map or {} if no external bindings')
    trial.add_argument('--profile',choices=sorted(PROFILES),default='esp32S3_16MiB')
    args=cli.parse_args()
    if args.task=='ui':
        data=transfer(args.source,args.target,args.page,args.copy)
    elif args.task=='flash-map':
        print(compare(args.old,args.new))
        raise SystemExit(0)
    elif args.task=='rehearse':
        data=rehearse(args.backup,args.resources,args.links,args.profile)
    elif args.task=='verify':
        data=verify(args.folder,args.profile)
    else:
        data=restore(args.image,args.backup)
    print(json.dumps(data,indent=2,ensure_ascii=False))
    if args.task=='rehearse' and not data['ready']:
        raise SystemExit(2)
