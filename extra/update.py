"""Offline OTA preflight and sequential rehearsal for FireLamp. No network or flashing."""
import argparse
import hashlib
import json
import math
import os
import re
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from release_check import ROOT, TARGETS, table
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import load_pem_public_key

MIB = 1024 * 1024


class Refused(ValueError):
    """Ineligible release, unsafe installation window, or missing evidence."""


def require(ok, why):
    if not ok:
        raise Refused(why)


def version(text):
    require(isinstance(text, str) and re.fullmatch(r'v?\d{1,4}\.\d{1,4}\.\d{1,4}', text),
            'Нужна версия вида 4.3.0')
    return tuple(map(int, text.lstrip('v').split('.')))


def read(path, limit):
    with path.open('rb') as fp:
        data = fp.read(limit + 1)
    require(0 < len(data) <= limit, 'Пустой или слишком большой файл '+path.name)
    return data


def digest(data):
    return hashlib.sha256(data).hexdigest()


def secure_boot_check(image, pem, execute=subprocess.run):
    """Optional second check via Espressif espsecure 5.x, independent of the manifest."""
    with tempfile.TemporaryDirectory() as tmp:
        data, public = Path(tmp)/'firmware.bin', Path(tmp)/'public.pem'
        data.write_bytes(image)
        public.write_bytes(pem)
        try:
            result = execute(['espsecure', 'verify-signature', '--version', '2',
                              '--keyfile', str(public), str(data)], timeout=30,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise Refused('Проверка ESP Secure Boot не выполнена. Проверьте espsecure 5.x') from exc
        require(result.returncode == 0, 'Подпись ESP Secure Boot V2 не подтверждена')


def package(manifest, signature, key, image, ui, partitions, secure_key=None):
    try:
        public = load_pem_public_key(key)
        require(isinstance(public, Ed25519PublicKey), 'Ожидается открытый ключ Ed25519')
        public.verify(signature, manifest)
    except (ValueError, InvalidSignature) as exc:
        raise Refused('Подпись манифеста не подтверждена') from exc
    meta = json.loads(manifest)
    require(meta['schema'] == 1 and meta['channel'] in ('stable','test'), 'Неизвестный канал выпуска')
    require(version(meta['version']) == version(meta['ui_version']), 'Версии интерфейса и приложения различаются')
    require(isinstance(meta['changes'], list) and 0 < len(meta['changes']) <= 100 and
            all(isinstance(item,str) and 0 < len(item) <= 512 for item in meta['changes']),
            'Нет описания изменений')
    for item, content in [('app', image), ('ui', ui), ('layout', partitions)]:
        require(len(content)>0 and digest(content)==meta[item+'_sha256'], 'Не совпадает SHA-256 файла '+item)
    expected = {
        'esp32S3_16MiB': ('FireLamp Pro','ESP32-S3'),
        'esp32': ('FireLamp ESP32','ESP32'),
        'esp32_lite': ('FireLamp Lite','ESP32'),
    }
    require(meta['env'] in expected, 'Неизвестная плата')
    profile,chip = expected[meta['env']]
    image_id, size_mib, _, csvname = TARGETS[meta['env']]
    size=size_mib*MIB
    require((meta['flash'],meta['application']) == (size,len(image)), 'Неверный объём флеша или длина образа')
    layout = table((ROOT/'extra'/(csvname+'.csv')).read_text().splitlines(), partitions, size)
    require(len(ui)==layout['spiffs'][1], 'Размер LittleFS не совпадает с разделом')
    slots={'ota_'+str(n):dict(offset=layout['app'+str(n)][0],size=layout['app'+str(n)][1]) for n in [0,1]}
    require(288 <= len(image) <= min(slots[k]['size'] for k in ('ota_0','ota_1')),
            'Файл не помещается в раздел OTA')
    require(image[0] == 0xe9 and 1 <= image[1] <= 16 and int.from_bytes(image[12:14],'little')==image_id
            and image[32:36] == bytes.fromhex('3254cdab') and any(image[176:208]),
            'Нет корректного заголовка приложения для этой платы')
    require(image[3] >> 4 == int(math.log2(size // MIB)), 'Заголовок приложения рассчитан на другой размер флеша')
    if profile=='FireLamp Pro':
        require(b'FireLamp Pro' in image, 'Приложение не содержит метку Pro')
    if meta.get('secure_boot_v2') or secure_key is not None:
        require(secure_key, 'Для ESP Secure Boot нужен отдельный доверенный открытый ключ')
        secure_boot_check(image, secure_key)
    return dict(meta,profile=profile,chip=chip,flash_bytes=size,elf=image[176:208].hex(), bytes=len(image), slots=slots, ui_bytes=len(ui))


def minute(text):
    require(isinstance(text,str) and re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',text), 'Неверное время HH:MM')
    return int(text[:2])*60+int(text[3:])


def inside(now, zone, window):
    require(isinstance(window,list) and len(window)==2, 'Укажите окно установки')
    a,b = map(minute, window)
    t = now.astimezone(ZoneInfo(zone))
    point = t.hour*60+t.minute
    return a <= point < b if a < b else a != b and (point >= a or point < b)


def eligible(release, device, policy, now):
    require(release['channel']==policy.get('channel','stable'), 'Канал выпуска не выбран')
    require(all(version(v)!=version(release['version']) for v in policy.get('skip',[])),
            'Выпуск добавлен в список пропуска')
    require(version(device['fw']) < version(release['version']), 'Версия не новее установленной')
    for key in ('profile','chip','flash_bytes','layout_sha256'):
        require(device[key]==release[key], 'Не совпадает '+key)
    require(device.get('active_slot') in ('ota_0','ota_1'), 'Неизвестный активный раздел')
    next_slot = 'ota_1' if device['active_slot']=='ota_0' else 'ota_0'
    slot = release['slots'][next_slot]
    require((device['ota_offset'],device['ota_bytes']) == (slot['offset'],slot['size']),
            'Неверны адрес или ёмкость свободного раздела')
    require(device.get('backup_confirmed') is True, 'Сохраните резервную копию конфигурации и подтвердите её')
    require(all(device.get(k) in (False, 0) for k in ('stream','demo','drawing','rising','playlist')),
            'Завершите шоу, поток и расписание или укажите их состояние')
    require(inside(now,policy['timezone'],policy['window']), 'Наступление окна установки ожидается')
    volts=device.get('volts')
    if policy.get('require_meter',True) or volts is not None:
        nominal=policy.get('nominal_v',5.0)
        require(type(nominal) in (int,float) and 3 <= nominal <= 48, 'Проверьте номинал источника')
        require(isinstance(volts,list) and 5 <= len(volts) <= 120 and
                all(type(v) in (int,float) and abs(v-nominal) <= nominal*.05 for v in volts)
                and max(volts)-min(volts) <= nominal*.03, 'Нет серии замеров или нестабильное питание')
    return dict(name=device['name'],current=device['fw'],target=release['version'],slot=next_slot,
                image_bytes=release['bytes'],space_after=slot['size']-release['bytes'],
                ui_bytes=release['ui_bytes'],changes=release['changes'])


def rehearsal(release, inventory, now, journal, after=None):
    """Read snapshots only. A failed check blocks all, failed boot stops at that device."""
    devices=inventory['devices']
    require(isinstance(devices,list) and 1 <= len(devices) <= 64, 'Нужно от одной до 64 ламп')
    require(len({d['name'] for d in devices})==len(devices), 'Повтор имени устройства')
    previous=journal.setdefault('last_ok',{})
    failures=journal.setdefault('failures',{})
    history=journal.setdefault('history',[])
    result=[]
    for d in devices:
        name=d['name']
        plan=eligible(release,d,inventory['policy'],now)
        plan['previous_ok']=previous.get(name)
        plan['stages']=['Локальный пакет','Подпись и файлы проверены','Проверки устройства пройдены']
        result.append(plan)
        retry=failures.get(name,{}).get('retry')
        if retry:
            require(datetime.fromisoformat(retry)<=now,'Повтор для '+name+' разрешён после '+retry)
    for plan in result:
        name=plan['name']
        if after is not None:
            stage=plan['stages']
            stage.append('Сверка снимка после перезапуска')
            status=after.get(name,{})
            if not (status.get('elf')==release['elf'] and status.get('fw')==release['version'] and
                    status.get('ui_version')==release['ui_version'] and status.get('uptime_s',0)>=65 and
                    status.get('selftest') is True and status.get('active_slot')==plan['slot']):
                attempts=min(10,failures.get(name,{}).get('attempts',0)+1)
                retry=now+timedelta(seconds=min(3600,30*2**(attempts-1)))
                failures[name]=dict(attempts=attempts,retry=retry.isoformat())
                history.append([now.isoformat(),name,release['version'],'failed'])
                del history[:-32]
                raise Refused(name+': самотест не подтверждён. Группа остановлена до '+retry.isoformat())
            stage.append('Самотест подтверждён входным снимком')
            failures.pop(name,None)
        previous[name]=now.isoformat()
        history.append([now.isoformat(),name,release['version'],'check' if after is None else 'rehearsal'])
        del history[:-32]
    return result


def save(path, journal):
    require(not path.is_symlink(), 'Не записывайте журнал через ссылку')
    if path.exists():
        require(journal.get('format')=='firelamp-review-1','Укажите отдельный файл журнала')
    journal['format']='firelamp-review-1'
    if 'retention_days' in journal:
        if __package__:
            from .isolate import retention
        else:
            from isolate import retention
        journal=retention(journal,journal['retention_days'],datetime.now(timezone.utc))
    with tempfile.NamedTemporaryFile('w',dir=path.parent,encoding='utf8',delete=False) as fp:
        json.dump(journal,fp,ensure_ascii=False,indent=2)
    os.replace(fp.name,path)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    for key in ('manifest','signature','public','firmware','ui','layout','inventory'):
        cli.add_argument(key,type=Path)
    for key in ('secure-key','after','journal'):
        cli.add_argument('--'+key,type=Path)
    args=cli.parse_args()
    try:
        release=package(read(args.manifest,65536),read(args.signature,64),read(args.public,8192),
                        read(args.firmware,4*MIB),read(args.ui,16*MIB),read(args.layout,65536),
                        read(args.secure_key,8192) if args.secure_key else None)
        inventory=json.loads(read(args.inventory,MIB))
        after=json.loads(read(args.after,MIB)) if args.after else None
        journal={}
        if args.journal and args.journal.exists():
            journal=json.loads(read(args.journal,MIB))
            require(journal.get('format')=='firelamp-review-1','Файл журнала имеет другой формат')
        try:
            plans=rehearsal(release,inventory,datetime.now(timezone.utc),journal,after)
        finally:
            if args.journal:
                save(args.journal,journal)
        print(json.dumps(dict(offline=True,plans=plans),indent=2,ensure_ascii=False))
    except (OSError,KeyError,ValueError,TypeError,AttributeError,ZoneInfoNotFoundError) as e:
        cli.exit(2,'Проверка остановлена. '+str(e)+'\n')


if __name__=='__main__':
    main()
