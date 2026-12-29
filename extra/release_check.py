"""Offline preflight. Never flashes or uploads an image."""
import argparse
import csv
import hashlib
import json
import re
import struct
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRO = "esp32S3_16MiB"
TARGETS = {PRO: (9, 16, 0, 'default_16MB'), 'esp32': (0, 4, 4096, 'esp32_4MiB'), 'esp32_lite': (0, 4, 4096, 'esp32_4MiB')}

def table(rows, blob, capacity):
    spans = {}
    for row in csv.reader(rows, skipinitialspace=True):
        if not row or row[0].strip().startswith('#'):
            continue
        name, kind, subtype, off, size = (s.strip() for s in row[:5])
        at, length = int(off, 0), int(size, 0)
        if at < 0x9000 or at + length > capacity or length <= 0 or name in spans:
            raise ValueError('Invalid partition ' + name)
        if any(at < b+n and b < at+length for b, n in spans.values()):
            raise ValueError('Overlapping partition ' + name)
        spans[name] = (at, length)
    parsed = {}
    for pos in range(0, len(blob)-31, 32):
        magic, kind, sub, at, size, label, flags = struct.unpack_from('<HBBII16sI', blob, pos)
        if magic != 0x50AA:
            break
        name = label.rstrip(b'\0').decode('ascii')
        if name in parsed or (name in ('app0','app1') and (kind != 0 or sub != 16 + int(name[-1]))):
            raise ValueError('Unexpected OTA layout')
        parsed[name] = (at, size)
    if parsed != spans:
        raise ValueError('partitions.bin does not match the selected board')
    return spans

def parts_by_module(path):
    sizes = Counter()
    active = False
    for line in path.read_text(errors='replace').splitlines():
        if line.startswith('.'):
            active = line.startswith(('.flash.text ', '.flash.rodata ', '.iram0.text ', '.dram0.data '))
        if not active:
            continue
        m = re.search(r'\s0x[0-9a-f]+\s+0x([0-9a-f]+)\s+(.+?\.o\)?)$',line)
        if not m:
            continue
        name = m[2].split('(')[0].split('/')[-1]
        if ".ltrans" in name: name = "LTO combined"
        sizes[name] += int(m[1],16)
    return dict(sizes.most_common())

def project_functions(home, elf):
    """Count distinct linked text symbols by first source line, including LTO functions."""
    prefix = home / 'packages/toolchain-xtensa-esp-elf/bin/xtensa-esp-elf-'
    listing = subprocess.check_output([str(prefix)+'nm', '-S', '--defined-only', elf],text=True)
    addresses = {}
    for line in listing.splitlines():
        fields=line.split(None,3)
        if len(fields)!=4 or fields[2] not in ('T','t') or fields[3] in ('_stext','_etext'):
            continue
        addresses[fields[0]]=max(int(fields[1],16), addresses.get(fields[0],0))
    if not addresses:
        raise ValueError('Empty text symbol table')
    locations = subprocess.check_output([str(prefix)+'addr2line','-e',elf],
                  input='\n'.join(addresses)+'\n',text=True).splitlines()
    if len(locations)!=len(addresses):
        raise ValueError('ELF line mapping incomplete')
    groups=Counter()
    for length,location in zip(addresses.values(),locations):
        path=Path(location.split(':',1)[0])
        try:
            parts=path.relative_to(ROOT/'src').parts if path.is_absolute() else path.relative_to('src').parts
        except ValueError:
            continue
        if not parts or '..' in parts:
            continue
        name='/'.join(parts[:2]) if parts[0]=='modules' else parts[0]
        groups[name]+=length
    return dict(sorted(groups.items()))


def ui_revision(root=ROOT):
    """Validate UI/firmware compatibility before compiling or inspecting an image."""
    version=(root/'data/ui-version.txt').read_text(encoding='utf-8').strip()
    if not version.isdecimal() or 'uiVersion='+version+';' not in (root/'src/health.hpp').read_text(encoding='utf-8') or "firelamp-ui-"+version+"'" not in (root/'data/lamp-sw.js').read_text(encoding='utf-8'):
        raise ValueError('Firmware and UI revisions disagree')
    return int(version)


def filesystem(path):
    from littlefs import LittleFS
    data=path.read_bytes()
    fs=LittleFS(block_count=len(data)//4096, block_size=4096, read_size=256, prog_size=256, cache_size=256, mount=False)
    fs.context.buffer[:]=data
    fs.mount()
    try:
        import gzip
        files=set(fs.listdir("/"))
        ui_revision()
        for name in [p.name for p in (ROOT/'data').iterdir() if p.suffix in ('.js','.html','.css','.webp','.jpg','.txt','.svg','.webmanifest')]:
            compressed=name+'.gz' in files
            if compressed and name in files:
                raise ValueError('Ambiguous UI file '+name)
            with fs.open('/'+name+('.gz' if compressed else ''),'rb') as f:
                content=gzip.decompress(f.read()) if compressed else f.read()
                if content!=(ROOT/'data'/name).read_bytes():
                    raise ValueError('Stale UI file '+name)
        free=(fs.fs_stat().block_count-fs.used_block_count)*4096
        if free < 49152:
            raise ValueError('LittleFS needs 48 KiB for a 32 KiB restore and metadata')
        # Only touch this in-memory copy. Exercise the same block allocator
        # as a .json.stage write and keep the release image byte-for-byte intact.
        payload=b'"'+b'x'*32766+b'"'
        with fs.open('/release-probe.json.stage','wb') as f:
            if f.write(payload)!=len(payload):
                raise ValueError('Incomplete LittleFS staging write')
        with fs.open('/release-probe.json.stage','rb') as f:
            if f.read()!=payload:
                raise ValueError('Corrupt LittleFS staging readback')
        return free
    finally:
        fs.unmount()

def verify_revisions(libs, revisions):
    # Names in PlatformIO's dependency graph differ from Git repository names.
    aliases = {'ArduinoStreamUtils': 'StreamUtils', 'TM1637': 'TM1637 Driver'}
    for url, expected in revisions.items():
        name = url.rsplit('/', 1)[-1]
        alias = aliases.get(name, name)
        if not re.fullmatch('[0-9a-f]{40}', expected) or libs.get(alias) != expected:
            raise ValueError('Unpinned or missing Git dependency: '+name)


def tools(home,env):
    libs = {}
    for directory in sorted((ROOT/'.pio/libdeps'/env).glob('*')):
        if (directory/'.git').is_dir():
            libs[directory.name]=subprocess.check_output(['git','-C',str(directory),'rev-parse','HEAD'],text=True).strip()
        elif (directory/'.piopm').is_file():
            libs[directory.name]=json.loads((directory/'.piopm').read_text()).get('version')
    verify_revisions(libs, json.loads((ROOT/'profiles/revisions.json').read_text()))
    header=home/'packages/framework-arduinoespressif32/cores/esp32/esp_arduino_version.h'
    version='.'.join(re.findall(r'^#define ESP_ARDUINO_VERSION_(?:MAJOR|MINOR|PATCH) (\d+)',header.read_text(),re.M))
    platform=json.loads((home/'platforms/espressif32/platform.json').read_text())['version']
    return {'core':version,'platform':platform,'dependencies':libs}

def inspect(env,build,fs_path,factory=None,baseline=None):
    chip,mb,offset,csvname=TARGETS[env]
    capacity=mb*1024*1024
    binary=(build/'partitions.bin').read_bytes()
    slots=table((ROOT/'extra'/(csvname+'.csv')).read_text().splitlines(), binary, capacity)
    app=(build/'firmware.bin').read_bytes()
    if len(app)<288 or app[0]!=0xe9 or int.from_bytes(app[12:14],'little')!=chip:
        raise ValueError('Incorrect ESP app header or target')
    margin=min(slots[name][1] for name in ('app0','app1'))-len(app)
    if env=='esp32_lite' and margin*10<min(slots[name][1] for name in ('app0','app1')):
        raise ValueError('Lite OTA headroom below 10%')
    if margin<0 or fs_path.stat().st_size!=slots['spiffs'][1]:
        raise ValueError('Image exceeds slot or filesystem mismatch')
    if factory:
        raw=factory.read_bytes()
        for at,part in [(offset,(build/'bootloader.bin').read_bytes()),(0x8000,binary),(slots['app0'][0],app),(slots['spiffs'][0],fs_path.read_bytes())]:
            if len(raw)!=capacity or raw[at:at+len(part)]!=part:
                raise ValueError('Wrong factory content at '+hex(at))
    sizes=parts_by_module(build/'firmware.map')
    features=subprocess.check_output(['pio','project','config','--json-output'],cwd=ROOT,text=True)
    flags=dict(dict(json.loads(features))['env:'+env])['build_flags']
    if isinstance(flags,list):
        flags=' '.join(flags)
    report=dict(env=env,flash=capacity,application=len(app),ota_free=margin,fs_free=filesystem(fs_path),
                app_sha256=hashlib.sha256(app).hexdigest(),layout_sha256=hashlib.sha256(binary).hexdigest(),
                modules=sorted(set(re.findall(r'-D((?:LAMP_FEATURE_|FIRELAMP_)\w+)',flags))),linked=sizes)
    # A base commit alone cannot identify a build from a local workspace.
    # Bind each image to its exact digest, profile and a portable source fingerprint.
    paths=[p for folder in ('src','data','include','lib') for p in (ROOT/folder).rglob('*')
           if p.is_file() and not p.is_symlink() and '.git' not in p.parts and '__pycache__' not in p.parts]
    paths.extend([ROOT/'platformio.ini',*sorted((ROOT/'extra').glob('*.csv'))])
    source=hashlib.sha256()
    for path in sorted(set(paths)):
        source.update(path.relative_to(ROOT).as_posix().encode()+b'\0'+hashlib.sha256(path.read_bytes()).digest())
    git=lambda *a:subprocess.check_output(['git',*a],cwd=ROOT,stderr=subprocess.DEVNULL,text=True).strip()
    try:
        commit=git('rev-parse','HEAD')
        dirty=bool(git('status','--porcelain','--untracked-files=normal'))
    except (FileNotFoundError,subprocess.CalledProcessError):
        commit=dirty=None
    images={'firmware.bin':report['app_sha256'],'littlefs.bin':hashlib.sha256(fs_path.read_bytes()).hexdigest()}
    if factory:
        images['factory.bin']=hashlib.sha256(raw).hexdigest()
    report['source']={'base_revision':commit,'changed':dirty,'firmware_tree_sha256':source.hexdigest(),'images':images}
    if baseline:
        old=json.loads(baseline.read_text())
        if old['env']!=env:
            raise ValueError('Different environment')
        report['app_delta']=len(app)-old['application']
        report['delta']={k:sizes.get(k,0)-old['linked'].get(k,0) for k in sorted(set(sizes)|set(old['linked']))}
    return report

def main():
    p=argparse.ArgumentParser()
    p.add_argument('env',choices=TARGETS)
    p.add_argument('build',type=Path)
    p.add_argument('--fs',type=Path)
    p.add_argument('--factory',type=Path)
    p.add_argument('--baseline',type=Path)
    p.add_argument('--home',type=Path,default=Path.home()/'.platformio')
    p.add_argument('--out',type=Path,required=True)
    args=p.parse_args()
    report=inspect(args.env,args.build,args.fs or args.build/'littlefs.bin',args.factory,args.baseline)
    report.update(tools(args.home,args.env))
    report['source_text']=project_functions(args.home,args.build/'firmware.elf')
    args.out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    print(args.env,'application',report['application'],'OTA free',report['ota_free'],'LittleFS free',report['fs_free'])

if __name__=='__main__':
    main()
