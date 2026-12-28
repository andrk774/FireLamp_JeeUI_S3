"""FireLamp privacy checks. Offline except optional local mDNS lookup. Never writes to the lamp."""
import argparse
import json
import os
import re
import sys
import subprocess
import warnings
from datetime import datetime, timedelta, timezone
from getpass import GetPassWarning, getpass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIMIT = 256*1024
FORMAT = b'FireLamp-backup-v1\x00'
WAN = {
    'telegram': 'Telegram Bot API, входящие команды и ответы о лампе',
    'ghupdate': 'GitHub, проверка релизов и скачивание обновлений',
    'weather': 'Провайдер погоды, данные о местоположении из настроек',
    'narodmon': 'NarodMon, запрос показаний датчиков',
}
LAN = {
    'lampsync': 'Синхронизация по локальной сети',
    'realtime': 'Приём пикселей sACN, Art-Net и DDP',
}


class Unsafe(ValueError):
    """Errors with constant, non-sensitive messages only."""


def guard(ok, message):
    if not ok:
        raise Unsafe(message)


def read(path, limit=LIMIT):
    guard(path.is_file() and not path.is_symlink(), 'Нужен обычный локальный файл.')
    with path.open('rb') as f:
        data=f.read(limit+1)
    guard(0<len(data)<=limit, 'Пустой или слишком большой файл.')
    return data


def output(path, data):
    # Never replace an existing backup, journal, or symlink.
    guard(os.name=='posix' or not data.startswith(FORMAT), 'Для работы с архивом используйте Linux или macOS.')
    fd=os.open(path,os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os,'O_BINARY',0),0o600)
    with os.fdopen(fd,'wb') as f:
        f.write(data)


def encode(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()


def parse(data):
    def unique(pairs):
        obj={}
        for key, value in pairs:
            guard(key not in obj,'Повторён ключ JSON.')
            obj[key]=value
        return obj
    return json.loads(data,object_pairs_hook=unique)


def backup(data):
    obj=parse(data)
    guard(isinstance(obj,dict) and obj.get('format')==2 and obj.get('scope') in ('presets','full')
          and isinstance(obj.get('files'),dict),'Ожидается резервная копия FireLamp формата 2.')
    return obj


def report(doc):
    # Publish only fixed categories and counts. No input strings reach the terminal.
    full=doc['scope']=='full'
    modules=doc.get('nvs',{}).get('module',{}) if full else {}
    cfg=parse(doc['files']['/config.json']) if full and '/config.json' in doc['files'] else {}
    services=[]
    for key,desc in {**WAN,**LAN}.items():
        value=modules.get(key,{}).get('v')
        status=('включён' if value else 'выключен') if type(value)==int else 'нет данных'
        services.append(dict(service=key,scope='WAN' if key in WAN else 'LAN',state=status,detail=desc))
    mqtt=cfg.get('mqtt_ena')
    services.append(dict(service='MQTT',scope='зависит от брокера',
                         state=('включён' if mqtt else 'выключен') if type(mqtt)==bool else 'нет данных'))
    return dict(scope='full' if full else 'presets',files=len(doc['files']),services=services,
                separately=['DNS','NTP','Внешние подключения маршрутизатора'],
                skipped=len(doc.get('skipped',[])))


def profile(strict):
    # ModuleManager::start reads NVS_TYPE_U32 (0x04) under namespace "module".
    # Restore merges specified keys. Absence of configuration files is deliberate.
    disabled={**WAN,**(LAN if strict else {})}
    return {'format':2,'scope':'full','files':{},
            'nvs':{'module':{k:{'t':4,'v':0} for k in disabled}}}


def handoff(doc):
    """Rebuild effect presets using only known filenames, control labels and bounded integers."""
    manifest=parse(read(ROOT/'data/eff/controls.json',2*1024*1024))
    result={'format':2,'scope':'presets','files':{}}
    for name,schema in manifest.items():
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',name):
            continue
        key='/eff/'+name+'.json'
        if key not in doc['files']:
            continue
        item=parse(doc['files'][key])
        guard(isinstance(item,dict) and isinstance(item.get('profiles'),list),
              'Некорректный формат профиля.')
        clean=[]
        for slot in item['profiles']:
            if not isinstance(slot,dict) or not isinstance(slot.get('ctrls'),dict):
                continue
            values={}
            for spec in schema.get('ctrls',[]):
                label=spec['label']
                value=slot['ctrls'].get(label)
                if type(value)==int and spec.get('min',1)<=value<=spec.get('max',10):
                    values[label]=value
            if values:
                clean.append({'ctrls':values,'label':'Preset '+str(len(clean)+1)})
        if clean:
            body=encode({'profiles':clean,'last_profile':0})
            guard(len(body)<=32768,'Слишком большой файл профилей.')
            result['files'][key]=body.decode()
    guard(result['files'],'Подходящих числовых настроек нет. Пустой файл не создан.')
    guard(len(encode(result))<=LIMIT,'Профили превысили лимит восстановления.')
    return result


def safehistory(data, days, now):
    """Produce an anonymous bounded history with no hostnames, free-text or original keys."""
    guard(0<=days<=365,'Срок хранения должен составлять 0–365 дней.')
    guard(data.get('format')=='firelamp-review-1','Ожидается история extra/update.py.')
    events=[]
    for entry in data['history']:
        stamp,_,version,state=entry
        if state not in ('check','failed','rehearsal') or not re.fullmatch(r'v?[0-9]{1,4}(\.[0-9]{1,4}){2}',version):
            continue
        at=datetime.fromisoformat(stamp)
        if at.tzinfo and now-timedelta(days=days)<at<=now:
            events.append([at.astimezone(timezone.utc).isoformat(),version,state])
    return dict(retention_days=days,events=events[-32:])


def retention(journal, days, now):
    """Keep journal semantics, especially active retry limits, when changing retention."""
    guard(type(days) is int and 0<=days<=365,'Срок хранения должен составлять 0–365 дней.')
    guard(isinstance(journal,dict) and journal.get('format')=='firelamp-review-1'
          and isinstance(journal.get('history'),list),'Ожидается журнал extra/update.py.')
    cutoff=now-timedelta(days=days)
    retained=[]
    for event in journal['history']:
        guard(isinstance(event,list) and len(event)==4 and isinstance(event[0],str),
              'Повреждена запись в журнале.')
        try:
            stamp=datetime.fromisoformat(event[0])
        except ValueError as exc:
            raise Unsafe('Некорректная дата события.') from exc
        guard(stamp.tzinfo is not None and stamp<=now,'Проверьте часовой пояс и время событий.')
        if stamp>cutoff:
            retained.append(event)
    return {**journal,'history':retained[-32:],'retention_days':days}


def handoff_wizard(doc, ask=input, show=print):
    """No network or erasure commands. Validate the result before any export."""
    clean=handoff(doc)
    guard(handoff(clean)==clean,'Повторная проверка пресетов не совпала.')
    show(f"Исходных файлов — {len(doc['files'])}. Чистых файлов эффектов — {len(clean['files'])}.")
    show('Не вводите токены и пароли. Программа не стирает память устройства.')
    steps=[
        'Личная резервная копия сохранена отдельно и её восстановление проверено',
        'Отозваны использованные токены и привязки Telegram, MQTT и автоматизации',
        'Очищены Wi-Fi, личные сообщения, профили, кэш погоды и ключи на передаваемой плате',
        'Очищены локальные данные браузера и удалены старые привязки консоли владельца',
        'На перезапущенной плате проверено отсутствие прежних сетей и настроек',
        'Для передачи выбран только новый файл числовых пресетов'
    ]
    for i, step in enumerate(steps,1):
        choice=ask(f'{i}/{len(steps)}. {step}? Для подтверждения введите «да» ').strip().casefold()
        guard(choice in ('да','yes'),'Передача остановлена. Проверьте шаг и запустите мастер заново.')
    return clean


def certs(data, now, horizon):
    from cryptography import x509
    guard(0<=horizon<=3660,'Неверный срок предупреждения.')
    # Handles the embedded C string bundle as well as a PEM bundle.
    pem=data.replace(b'\\n',b'\n').replace(b'"',b'').replace(b'\r',b'')
    blocks=re.findall(rb'-----BEGIN CERTIFICATE-----[\sA-Za-z0-9+/=]+-----END CERTIFICATE-----',pem)
    guard(blocks and len(blocks)==pem.count(b'-----BEGIN CERTIFICATE-----'),
          'Не найден полный набор сертификатов PEM.')
    alerts=[]
    for i,block in enumerate(blocks):
        with warnings.catch_warnings(record=True) as recorded:
            warnings.simplefilter('always')
            cert=x509.load_pem_x509_certificate(b'\n'.join(line.strip() for line in block.splitlines() if line.strip()))
        start,end=cert.not_valid_before_utc,cert.not_valid_after_utc
        if now.year<2020:
            status='clock_invalid'
        elif now<start:
            status='not_yet_valid'
        elif now>=end:
            status='expired'
        elif end-now<=timedelta(days=horizon):
            status='expires_soon'
        else:
            status='ok'
        alerts.append(dict(index=i+1,expires=end.date().isoformat(),days=(end-now).days,status=status,parser_warning=bool(recorded)))
    return alerts


def name_available(name, inventory):
    def canonical(host):
        return host.casefold().rstrip('.').removesuffix('.local')
    host=canonical(name)
    guard(re.fullmatch('[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',host),'Недопустимое имя mDNS.')
    guard(isinstance(inventory,list) and len(inventory)<=4096,'Нужен список имён JSON.')
    guard(all(canonical(item)!=host for item in inventory),'Это имя уже есть в списке.')
    return True


def mdns_lookup(name, resolve=subprocess.run):
    """Ask Avahi about exactly one local name, never browse unrelated services."""
    name_available(name,[])
    host=name.lower().rstrip('.').removesuffix('.local')+'.local'
    guard(name.isascii(),'Поддерживаются только ASCII-имена mDNS.')
    for family in ('-4','-6'):
        try:
            result=resolve(['avahi-resolve-host-name',family,host],
                           env={**os.environ,'LC_ALL':'C'},text=True,capture_output=True,timeout=8)
        except (OSError,subprocess.TimeoutExpired) as exc:
            raise Unsafe('Нужны avahi-utils и запущенный avahi-daemon. Имя не проверено.') from exc
        guard(result.returncode!=0,'Имя уже отвечает в локальной сети.')
        # A disabled daemon or missing interface is not a negative lookup.
        guard(result.returncode==1 and 'Timeout reached' in result.stderr,
              'Служба mDNS недоступна. Проверка не завершена.')
    return host


def network_profile(doc, *, hostname=None, inventory=None, strict=False,
                    replace_ap=False, lookup=mdns_lookup, ask=getpass):
    """Build a private partial restore on the PC. No automatic device writes."""
    guard(doc.get('scope')=='full' and not doc.get('skipped') and '/config.json' in doc['files'],
          'Нужна полная резервная копия с /config.json без пропущенных файлов.')
    cfg=parse(doc['files']['/config.json'])
    guard(isinstance(cfg,dict) and cfg,'Не найдены настройки EmbUI.')
    guard(hostname or strict or replace_ap,'Укажите хотя бы одно явное изменение.')
    if hostname is not None:
        name_available(hostname, inventory)
        normalized=hostname.lower().rstrip('.').removesuffix('.local')
        guard(hostname.isascii() and len(normalized)<=31,'Используйте имя длиной до 31 символа ASCII.')
        lookup(normalized)
        cfg['hostname']=normalized
    if replace_ap:
        guard(sys.stdin.isatty() and os.name=='posix','Нужен интерактивный терминал Linux или macOS.')
        with warnings.catch_warnings():
            warnings.simplefilter('error',GetPassWarning)
            secret=ask('Новая парольная фраза точки доступа лампы: ')
            guard(re.fullmatch(r'[ -~]{14,63}',secret) and secret.strip()==secret,
                  'Нужны 14–63 печатных ASCII-символа без пробелов по краям.')
            guard(secret!=cfg.get('APpwd'),'Новая фраза должна отличаться от текущей.')
            guard(secret==ask('Повторите новую фразу: '),'Парольные фразы различаются.')
            cfg['APpwd']=secret
    result=profile(True) if strict else {'format':2,'scope':'full','files':{}}
    if strict:
        cfg.pop('mqtt_ena',None)
    data=encode(cfg)
    guard(len(data)<=32768,'Размер настроек превышает 32 КиБ.')
    result['files']['/config.json']=data.decode()
    if isinstance(doc.get('profile'),str):
        result['profile']=doc['profile']
    return result


def password(new):
    guard(sys.stdin.isatty() and os.name=='posix','Для пароля нужен локальный терминал Linux или macOS.')
    with warnings.catch_warnings():
        warnings.simplefilter('error',GetPassWarning)
        value=getpass('Новая парольная фраза архива: ' if new else 'Парольная фраза архива: ')
        if new:
            guard(len(value)>=14,'Минимум 14 символов.')
            guard(value==getpass('Повторите новую фразу: '),'Парольные фразы различаются.')
    return value.encode('utf8')


def cipher(secret, salt):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
    return AESGCM(Scrypt(salt=salt,length=32,n=2**16,r=8,p=1).derive(secret))


def seal(data, secret):
    backup(data)
    salt,nonce=os.urandom(16),os.urandom(12)
    return FORMAT+salt+nonce+cipher(secret,salt).encrypt(nonce,data,FORMAT)


def unseal(data, secret):
    from cryptography.exceptions import InvalidTag
    guard(data.startswith(FORMAT),'Неизвестный формат архива.')
    body=data[len(FORMAT):]
    try:
        clear=cipher(secret,body[:16]).decrypt(body[16:28],body[28:],FORMAT)
    except InvalidTag as exc:
        raise Unsafe('Архив не прошёл проверку. Проверьте файл и пароль.') from exc
    backup(clear)
    return clear


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    subs=cli.add_subparsers(dest='op',required=True)
    for cmd in ('audit','handoff','profile','network','history','retention','certs','mdns','seal','unseal','rotate'):
        p=subs.add_parser(cmd)
        if cmd=='certs':
            p.add_argument('--input',type=Path,default=ROOT/'src/https_client.cpp')
            p.add_argument('--days',type=int,default=180)
        elif cmd=='profile':
            p.add_argument('--strict',action='store_true',help='Additionally disable LAN sync and realtime receivers')
        else:
            p.add_argument('input',type=Path)
        if cmd in ('history','retention','network','handoff','seal','unseal','rotate','profile'):
            p.add_argument('output',type=Path)
        if cmd in ('history','retention'):
            p.add_argument('--days',type=int,required=True)
        if cmd=='network':
            p.add_argument('--hostname')
            p.add_argument('--inventory',type=Path)
            p.add_argument('--replace-ap',action='store_true')
            p.add_argument('--strict',action='store_true')
        if cmd=='mdns':
            p.add_argument('name')
            p.add_argument('--resolve',action='store_true',help='Check one .local name using Avahi')
        if cmd=='handoff':
            p.add_argument('--wizard',action='store_true',help='Confirm local handover steps before export')
    args=cli.parse_args()
    try:
        op=args.op
        now=datetime.now(timezone.utc)
        if op=='profile':
            result=profile(args.strict)
        elif op=='certs':
            result=certs(read(args.input,2*1024*1024),now,args.days)
            print(json.dumps(result,indent=2))
            return 1 if any(c['status']!='ok' for c in result) else 0
        elif op=='mdns':
            name_available(args.name,parse(read(args.input)))
            if args.resolve:
                host=mdns_lookup(args.name)
                print(host+' не ответил на mDNS-запросы. Перед сохранением перепроверьте отключённые устройства.')
            else:
                print('В локальном списке совпадений нет.')
            return 0
        elif op=='network':
            guard(os.name=='posix','Для частных файлов нужен Linux или macOS.')
            guard((args.hostname is None)==(args.inventory is None),'Укажите --hostname и --inventory вместе.')
            doc=backup(read(args.input))
            inventory=parse(read(args.inventory)) if args.inventory else []
            result=network_profile(doc,hostname=args.hostname,inventory=inventory,
                                   strict=args.strict,replace_ap=args.replace_ap)
            print('Частный профиль содержит секреты. Используйте только для этой лампы.')
            if args.strict:
                print('Отключены в профиле Telegram, погода, GitHub Update, NarodMon, MQTT, LampSync и видеопоток.')
                print('DNS, NTP и доступ из локальной сети остаются доступны.')
        elif op=='retention':
            result=retention(parse(read(args.input,1024*1024)),args.days,now)
            guard(len(encode(result))<=1024*1024,'Журнал слишком велик для update.py.')
            print('Создаётся частный журнал. Не передавайте его другим людям.')
        elif op=='history':
            result=safehistory(parse(read(args.input)),args.days,now)
        elif op in ('seal','unseal','rotate'):
            data=read(args.input,LIMIT if op=='seal' else LIMIT+128)
            if op!='seal':
                data=unseal(data,password(False))
            if op!='unseal':
                data=seal(data,password(True))
            output(args.output,data)
            print('Создан отдельный файл. Исходный файл не изменён.')
            return 0
        else:
            doc=backup(read(args.input))
            if op=='audit':
                print(json.dumps(report(doc),ensure_ascii=False,indent=2))
                return 0
            if args.wizard:
                guard(sys.stdin.isatty(),'Откройте интерактивный терминал для проверки этапов.')
                result=handoff_wizard(doc)
            else:
                result=handoff(doc)
        output(args.output,encode(result))
        print('Копия создана. На лампу ничего не отправлено.')
    except Unsafe as exc:
        cli.exit(2,str(exc)+'\n')
    except (ValueError,TypeError,OSError,ImportError,KeyError,AttributeError,RecursionError,
            OverflowError,GetPassWarning,EOFError):
        cli.exit(2,'Проверьте входные данные, зависимости и доступность нового файла. Подробности скрыты.\n')
    return 0


if __name__=='__main__':
    sys.exit(main())
