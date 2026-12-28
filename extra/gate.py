"""Interactive, local permission checks for this FireLamp PC console only."""
import argparse
from contextlib import contextmanager
import getpass
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import select
import shlex
import stat
import sys
import tempfile
import time
import warnings

import fleet
import isolate

OWNER = {'settings', 'level', 'backup', 'verify', 'ota', 'transfer'}
GUEST = {'status', 'login', 'logout', 'claim', 'help'}
IDLE = 120
CLICK = 20


class Denied(ValueError):
    pass


def require(ok, message='Отказ в доступе'):
    if not ok:
        raise Denied(message)


def secret(prompt):
    require(sys.stdin.isatty(), 'Для ввода пароля нужен терминал')
    # Never fall back to echoed input or a password passed on the command line.
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        return getpass.getpass(prompt)


def verifier(password, salt):
    require(isinstance(password, str) and 12 <= len(password) <= 256, 'Нужна фраза длиной от 12 до 256 символов')
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=1,
                          maxmem=64*1024*1024, dklen=32).hex()


def owner_record(name, password, public_key):
    require(re.fullmatch(r'[\w.-]{1,48}', name), 'Проверьте имя владельца')
    salt = secrets.token_hex(16)
    return {'owner': name, 'salt': salt, 'verifier': verifier(password, salt), 'public_key': public_key}


def check_password(record, password):
    require(record is not None, 'Сначала назначьте владельца')
    require(hmac.compare_digest(verifier(password, record['salt']), record['verifier']),
            'Не удалось подтвердить владельца')


def private(path, directory=False):
    st = path.lstat()
    correct_type = stat.S_ISDIR(st.st_mode) if directory else stat.S_ISREG(st.st_mode)
    require(correct_type and st.st_uid == os.getuid() and not st.st_mode & 0o077,
            'Каталог и файлы должны принадлежать вам и быть закрыты для других пользователей')


@contextmanager
def exclusive(root, host):
    require(os.name == 'posix', 'Для прав файлов и блокировки требуется Linux или macOS')
    import fcntl
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    private(root, True)
    path = root / (fleet.local(host)+'.json')
    lock = path.with_suffix('.lock')
    fd = os.open(lock, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'r+b') as handle:
        private(lock)
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield path


def save(path, record):
    fd, tmp = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as out:
            out.write(isolate.encode(record))
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


def click_sample(get):
    sample = isolate.parse(get('/api/gear?input=1'))
    for key in ('uptime', 'clickMs'):
        n = sample[key]
        require(type(n) is int and 0 <= n < 2**32, 'Нет показаний кнопки')
    return sample['uptime'], sample['clickMs']


def physical(get, clock=time, announce=print):
    """Require a *new* press on the same boot after the user saw the prompt."""
    announce('Проверьте безопасное назначение кнопки. Сейчас начнётся ожидание.')
    start, previous = click_sample(get)
    announced = clock.monotonic()
    announce('Нажмите кнопку на лампе в течение 20 секунд.')
    while clock.monotonic()-announced < CLICK:
        clock.sleep(.4)
        current, press = click_sample(get)
        elapsed = clock.monotonic()-announced
        require(elapsed <= CLICK and start <= current <= start + int(elapsed*1000) + 2000,
                'Нет подтверждения или контроллер перезапустился')
        if previous != press and start < press <= current and current-press < 2000:
            return
    raise Denied('Не зарегистрировано новое нажатие')


def presets(host):
    conn = http.client.HTTPConnection(fleet.local(host), timeout=8)
    try:
        conn.request('GET', '/backup', headers={'Cache-Control': 'no-cache'})
        response = conn.getresponse()
        require(response.status == 200, 'Не получен архив пресетов')
        return response.read(isolate.LIMIT+1)
    finally:
        conn.close()


class Console:
    def __init__(self, host, path, clock=time, ask=secret, notify=print):
        self.host = fleet.local(host)
        self.path = path
        self.clock, self.ask, self.notify = clock, ask, notify
        self.until = self.retry = 0
        self.failures = 0
        self.record = None
        if path.exists() or path.is_symlink():
            private(path)
            self.record = isolate.parse(isolate.read(path, 16384))
            require(isinstance(self.record,dict) and set(self.record)=={'owner','salt','verifier','public_key'})
            require(isinstance(self.record['owner'],str) and re.fullmatch(r'[\w.-]{1,48}',self.record['owner']))

    def active(self):
        if self.clock.monotonic() >= self.until:
            self.until = 0
        return self.until != 0

    def guard(self):
        require(self.active(), 'Требуется вход владельца')

    def login(self):
        self.until = 0
        require(self.clock.monotonic() >= self.retry, 'Слишком много попыток. Подождите')
        try:
            check_password(self.record,self.ask('Пароль владельца: '))
        except Denied:
            self.failures += 1
            if self.failures >= 3:
                self.retry = self.clock.monotonic()+30
            raise
        self.failures = 0
        self.until = self.clock.monotonic()+IDLE

    def assign(self, args, first):
        require(first == (self.record is None), 'Владелец уже назначен или профиль не создан')
        require(len(args) == 1 or len(args) == 2 and (first or not self.record['public_key']),
                'Укажите имя. Заменить закреплённый ключ нельзя')
        if not first:
            self.guard()
            check_password(self.record,self.ask('Подтвердите действующий пароль: '))
        public_key = '' if first else self.record['public_key']
        if len(args) == 2:
            from cryptography.hazmat.primitives.serialization import load_pem_public_key
            from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
            pem = isolate.read(Path(args[1]),4096)
            require(isinstance(load_pem_public_key(pem), Ed25519PublicKey), 'Требуется открытый ключ Ed25519')
            public_key = pem.decode('ascii')
        password = self.ask('Новая парольная фраза: ')
        require(password == self.ask('Повторите фразу: '), 'Пароли отличаются')
        if not first:
            require(not hmac.compare_digest(verifier(password,self.record['salt']),self.record['verifier']),
                    'Новая парольная фраза должна отличаться от прежней')
        candidate = owner_record(args[0],password,public_key)
        fleet.state(self.host)
        physical(self.get,self.clock,self.notify)
        if not first:
            self.guard()
        save(self.path,candidate)
        self.record = candidate
        self.until = 0
        return 'Владелец обновлён. Для управления войдите заново'

    def get(self, route):
        return fleet.request(self.host, route)

    def execute(self, line):
        words = shlex.split(line)
        require(words, 'Введите команду')
        op, args = words[0], words[1:]
        require(op in OWNER or op in GUEST, 'Неизвестная команда')
        if op in OWNER:
            self.guard()
        if op in ('status','settings','help','logout'):
            require(not args, 'Команда не принимает аргументов')
        if op == 'help':
            return ('status · claim ИМЯ [КЛЮЧ.pem] · login · logout · quit\n'
                    'Владелец: settings · level 1..20 · backup ФАЙЛ · verify БИН ПОДПИСЬ · '
                    'ota БИН ПОДПИСЬ · transfer ИМЯ [КЛЮЧ.pem]')
        if op == 'logout':
            self.until = 0
            return 'Гостевой режим'
        if op == 'login':
            require(not args, 'Пароли нельзя писать в команде')
            self.login()
            return 'Вход выполнен'
        if op in ('claim','transfer'):
            return self.assign(args, op=='claim')
        if op == 'status':
            state = fleet.state(self.host)
            summary = {k:state[k] for k in ('width','height','pwr','engine_bri','fps')
                       if type(state.get(k)) in (int,float,bool)}
            return json.dumps(summary,allow_nan=False)

        if op == 'settings':
            settings = isolate.parse(self.get('/api/gear'))
            result = json.dumps({k:settings[k] for k in ('rise','night','thermal','gamma','r','g','b')
                                 if type(settings.get(k)) is int})
        elif op == 'level':
            require(len(args)==1 and re.fullmatch(r'[1-9]|1[0-9]|20',args[0]), 'Диапазон 1–20%')
            require(fleet.state(self.host).get('pwr') is True, 'Сначала включите лампу вручную')
            self.guard()
            self.get('/cmd?brtpct='+args[0])
            result = 'Запрошена яркость '+args[0]+'%'
        elif op == 'backup':
            require(len(args)==1,'Укажите новый файл')
            raw = presets(self.host)
            require(0<len(raw)<=isolate.LIMIT)
            archive = isolate.backup(raw)
            require(archive['scope']=='presets' and not archive.get('skipped') and 'nvs' not in archive,
                    'Нужен полный набор пресетов без NVS')
            allowed = {}
            for key, text in archive['files'].items():
                require(re.fullmatch(r'/eff/[^/\\]+\.json',key) and isinstance(text,str))
                data = isolate.parse(text)
                require(isinstance(data,dict) and isinstance(data.get('profiles'),list))
                allowed[key] = text
            self.guard()
            isolate.output(Path(args[0]),isolate.encode({'scope':'presets','format':2,'files':allowed}))
            result = 'Сохранено пресетов: '+str(len(allowed))
        elif op in ('verify','ota'):
            require(len(args)==2 and self.record['public_key'],'Требуется заранее закреплённый открытый ключ OTA')
            image = isolate.read(Path(args[0]),4*1024*1024)
            sig = isolate.read(Path(args[1]),64)
            try:
                target = fleet.verify(image,sig,self.record['public_key'].encode('ascii'))
            except Exception as exc:
                raise Denied('Образ или подпись отклонены. Проверьте также пакет cryptography') from exc
            result = 'Подпись проверена, ELF '+target
            if op == 'ota':
                self.notify(result)
                physical(self.get,self.clock,self.notify)
                self.clock.sleep(.5)
                state = fleet.state(self.host)
                require(state.get('pwr') is False and state.get('chip')=='ESP32-S3'
                        and state.get('flash_bytes')==16*1024*1024, 'Проверьте плату и выключите свет')
                self.guard()
                self.until = 0
                fleet.deploy([self.host],image,target,apply=True)
                return 'Операция OTA завершена. Сеанс закрыт'
        self.guard()
        self.until = self.clock.monotonic()+IDLE
        return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('host',type=fleet.local)
    a=p.parse_args()
    require(sys.stdin.isatty(), 'Требуется интерактивный терминал')
    with exclusive(Path.home()/'.config'/'firelamp-gate',a.host) as path:
        ui=Console(a.host,path)
        print(ui.execute('help'))
        while True:
            print('owner> ' if ui.active() else 'guest> ',end='',flush=True)
            timeout=max(0,ui.until-time.monotonic()) if ui.active() else None
            if not select.select([sys.stdin],[],[],timeout)[0]:
                ui.until=0
                print('\nСеанс владельца истёк')
                continue
            line = sys.stdin.readline()
            if not line or line.strip()=='quit':
                break
            try:
                print(ui.execute(line))
            except Denied as exc:
                print(str(exc))
            except (ValueError,OSError,KeyError,TypeError,http.client.HTTPException,ImportError,RuntimeError,AttributeError):
                print('Не удалось выполнить команду. Проверьте входные данные и подключение')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (ValueError,OSError,KeyError,TypeError,getpass.GetPassWarning):
        sys.exit('Не удалось открыть защищённый профиль. Проверьте права и другие сеансы')
