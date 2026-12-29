"""Sequential LAN deployment of a detached Ed25519-signed Pro application."""
import argparse
import http.client
import ipaddress
import json
import secrets
import time
from pathlib import Path


def local(value):
    ip = ipaddress.IPv4Address(value)
    if not any(ip in ipaddress.ip_network(net) for net in
               ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
        raise ValueError('Specify private LAN IPv4 addresses')
    return str(ip)


def request(host, path, body=None, headers=None, limit=65536):
    conn = http.client.HTTPConnection(local(host), timeout=90 if body else 5)
    try:
        conn.request('POST' if body else 'GET', path, body, headers or {})
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(f'{host} HTTP {response.status}')
        data=response.read(limit+1)
        if len(data)>limit:
            raise ValueError('Oversized response')
        return data
    finally:
        conn.close()


def verify(image, signature, pem):
    from cryptography.hazmat.primitives.serialization import load_pem_public_key
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    key = load_pem_public_key(pem)
    if not isinstance(key, Ed25519PublicKey):
        raise ValueError('Ed25519 key required')
    key.verify(signature, image)
    if not (208 < len(image) <= 4194304 and image[0] == 233 and
            image[12:14] == b'\x09\0' and image[32:36] == bytes.fromhex('3254cdab')
            and b'FireLamp Pro' in image and any(image[176:208])):
        raise ValueError('Expected Pro S3 application')
    return image[176:208].hex()


def state(host):
    s = json.loads(request(host, '/state'))
    if s.get('profile') != 'FireLamp Pro' or len(s.get('elf', '')) != 64:
        raise ValueError(f'{host} requires Pro with build identification')
    return s


def upload(host, image):
    boundary = secrets.token_hex(18)
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="img"\r\n\r\nfw\r\n'
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="firmware.bin"\r\n'
            'Content-Type: application/octet-stream\r\n\r\n').encode() + image + f'\r\n--{boundary}--\r\n'.encode()
    result = request(host, '/update', body, {'Content-Type': 'multipart/form-data; boundary='+boundary})
    if b'OTA complete' not in result:
        raise RuntimeError(f'{host} update rejected')


def ready(host, snapshot):
    if snapshot.get('recovering') or snapshot.get('updatePowerOK') is False:
        raise RuntimeError(f'{host} recovery or unstable power')
    if snapshot.get('stream') or snapshot.get('drawing') or snapshot.get('demo'):
        raise RuntimeError(f'{host} is busy')


def save_backup(host, directory, password):
    """Store a local encrypted checkpoint and verify that it can be reopened."""
    import isolate
    if not directory.is_dir() or directory.is_symlink():
        raise ValueError('Expected an existing local backup directory')
    raw=request(host,'/backup?full=1',limit=256*1024)
    doc=isolate.backup(raw)
    if doc['scope']!='full' or doc.get('skipped') or not isinstance(doc.get('nvs'),dict):
        raise ValueError('No complete settings backup, stopping')
    name=directory/(local(host)+'-'+str(time.time_ns())+'.flarchive')
    isolate.output(name,isolate.seal(raw,password))
    if isolate.unseal(name.read_bytes(),password)!=raw:
        raise RuntimeError('Backup verification failed')
    return name


def expectations(file,hosts,pilot):
    """Allow-list the exact devices and installed peripherals before any update."""
    doc=json.loads(file.read_text(encoding='utf-8'))
    if not isinstance(doc,dict) or set(doc)!=set(hosts) or pilot not in doc:
        raise ValueError('pilot and host list must match saved checklist')
    for host,options in doc.items():
        local(host)
        if not isinstance(options,dict) or set(options)-{'ir','mic','width','height','heapMin','modules','clock'}:
            raise ValueError('unknown checklist item')
        for key in ('ir','mic','clock'):
            if key in options and type(options[key]) is not bool:
                raise ValueError('expected boolean')
        for key in ('width','height','heapMin'):
            if key in options and (type(options[key]) is not int or options[key]<1):
                raise ValueError('invalid limit')
        names=options.get('modules',[])
        if type(names) is not list or not all(isinstance(n,str) and n for n in names):
            raise ValueError('invalid module list')
    return doc


def postflight(host,s,requirements):
    problems=[]
    if not s.get('uiMatch') or s.get('recovering'):
        problems.append('ui/boot')
    for field in ('width','height'):
        if field in requirements and s.get(field)!=requirements[field]:
            problems.append(field)
    if s.get('heap_min',0)<requirements.get('heapMin',0):
        problems.append('heap')
    if requirements.get('clock') and s.get('clockOrigin') not in ('NTP','RTC'):
        problems.append('clock')
    if requirements.get('mic') and not (s.get('mic') is True and s.get('bands')):
        problems.append('mic')
    for name in requirements.get('modules',[]):
        if s.get('modules',{}).get(name,{}).get('started') is not True:
            problems.append('module '+name)
    if not problems and requirements.get('ir'):
        answer=json.loads(request(host,'/api/ir?live=1'))
        if answer.get('online') is not True or answer.get('stuck') is not False:
            problems.append('ir')
    if problems:
        raise RuntimeError(host+' postflight failed: '+', '.join(problems))


def deploy(hosts, image, target, apply=False, backup_dir=None, pilot=None, checklist=None):
    if (pilot is None)!=(checklist is None):
        raise ValueError('provide --pilot and --checklist together')
    if pilot is not None:
        checklist=expectations(checklist,hosts,pilot)
        hosts=[pilot,*hosts]
    plan = []
    for host in dict.fromkeys(hosts):
        before = state(host)
        if before['elf'] != target:
            ready(host,before)
            plan.append(host)
        elif pilot==host:
            ready(host,before)
            if before.get('uptime_s',0)<65:
                raise RuntimeError('pilot not yet stable')
            postflight(host,before,checklist[host])
    print('Planned:', plan, 'ELF:', target)
    if not apply:
        return
    if backup_dir is not None and plan:
        from isolate import password
        secret=password(True)
    for host in plan:
        before=state(host)
        ready(host,before)
        if before['elf']==target:
            if checklist:
                if before.get('uptime_s',0)<65:
                    raise RuntimeError('not yet stable')
                postflight(host,before,checklist[host])
            continue
        if backup_dir is not None:
            save_backup(host,backup_dir,secret)
        upload(host, image)
        end = time.monotonic()+180
        while time.monotonic() < end:
            time.sleep(5)
            try:
                s = state(host)
            except (OSError, http.client.HTTPException, ValueError):
                continue
            if s.get('recovering') or s.get('updatePowerOK') is False:
                raise RuntimeError(f'{host} failed health checks, stopping')
            if s['elf'] == target and s['uptime_s'] >= 65:
                if s.get('uiMatch') is False:
                    raise RuntimeError(f'{host} requires matching UI files, stopping')
                if checklist:
                    postflight(host,s,checklist[host])
                print(host, 'OK')
                break
        else:
            raise TimeoutError(host+' not confirmed, stopping')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('firmware', 'signature', 'public_key'):
        p.add_argument(name, type=Path)
    p.add_argument('hosts', nargs='+', type=local)
    p.add_argument('--apply', action='store_true')
    p.add_argument('--backup-dir',type=Path,help='Save and verify encrypted private settings before each upload')
    p.add_argument('--pilot',type=local,help='First lamp to verify before the rest of the group')
    p.add_argument('--checklist',type=Path,help='Saved per-lamp capabilities and limits for --pilot')
    a = p.parse_args()
    image = a.firmware.read_bytes()
    target = verify(image, a.signature.read_bytes(), a.public_key.read_bytes())
    deploy(a.hosts, image, target, a.apply, a.backup_dir, a.pilot, a.checklist)
