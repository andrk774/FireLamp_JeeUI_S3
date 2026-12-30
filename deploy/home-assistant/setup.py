#!/usr/bin/env python3
"""Prepare a new local FireLamp stack. No Home Assistant account is created."""
import argparse
import hashlib
import io
import ipaddress
import json
from pathlib import Path
import secrets
import shutil
import stat
import subprocess
import tempfile
from urllib.request import urlopen
import zipfile
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

ROOT = Path(__file__).resolve().parent
IMAGE = "eclipse-mosquitto:2.0.22"
DOMAIN = "yandex_smart_home"
VERSION = "1.1.3"
URL = f"https://github.com/dext0r/{DOMAIN}/releases/download/v{VERSION}/{DOMAIN}.zip"
SHA256 = "10945c903fa6ca7a620f465801357b6699398766e1f64b7ef45fa86a0cf36b23"
DISCOVERY = ("light", "number", "sensor", "binary_sensor", "switch", "select", "event")
COMMANDS = ("light", "sleep", "radio", "scene", "quiet", "weather")


def bind_ip(value):
    ip = ipaddress.IPv4Address(value)
    if str(ip) != "127.0.0.1" and not any(
        ip in ipaddress.ip_network(cidr)
        for cidr in ("192.168.0.0/16", "172.16.0.0/12", "10.0.0.0/8")
    ):
        raise argparse.ArgumentTypeError("Укажите домашний IPv4 сервера или 127.0.0.1")
    return str(ip)


def acl(lamps):
    lines = ["user homeassistant", "topic read homeassistant/#",
             "topic write homeassistant/status", "topic read firelamp/+/available"]
    for prefix in lamps.values():
        lines.append(f"topic read {prefix}/ha/#")
        lines.extend(f"topic write {prefix}/set/ha_{command}" for command in COMMANDS)
    for login, prefix in lamps.items():
        lines.extend(["", f"user {login}", f"topic read {prefix}/set/#",
                      f"topic write {prefix}/ha/#", "topic write firelamp/+/available"])
        lines.extend(f"topic write homeassistant/{kind}/+/config" for kind in DISCOVERY)
    return "\n".join(lines) + "\n"


def hash_passwords(credentials):
    # Plaintext is sent via stdin only. The helper has no network or host mounts.
    result = subprocess.run(
        ["docker", "run", "--rm", "-i", "--network", "none", "--entrypoint", "sh",
         IMAGE, "-ec", "umask 077; cat >/tmp/users; mosquitto_passwd -U /tmp/users; cat /tmp/users"],
        input=credentials, text=True, stdout=subprocess.PIPE, check=True,
    ).stdout
    users = credentials.splitlines()
    hashes = result.splitlines()
    if len(users) != len(hashes) or any(
        not hashed.startswith(plain.split(":")[0] + ":$7$") or plain in hashed
        for plain, hashed in zip(users, hashes)
    ):
        raise ValueError("Mosquitto не создал файл паролей")
    return result


def init(ip, timezone, balcony, root=ROOT):
    ZoneInfo(timezone)
    if any(c not in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/+-_" for c in timezone):
        raise ValueError("Недопустимый часовой пояс")
    targets = ("credentials.txt", ".env", "broker", "homeassistant")
    if any((root / name).exists() or (root / name).is_symlink() for name in targets):
        raise FileExistsError("Настройки уже есть. Файлы и пароли сохранены. Используйте docker compose up -d.")
    lamps = {"firelamp": "firelamp/main"}
    if balcony:
        lamps["balcony"] = "firelamp/balcony"
    credentials = "".join(f"{login}:{secrets.token_urlsafe(18)}\n"
                          for login in ("homeassistant", *lamps))
    hashes = hash_passwords(credentials)
    with tempfile.TemporaryDirectory(dir=root, prefix=".init-") as tmp:
        temp = Path(tmp)
        (temp / ".env").write_text(f"COMPOSE_PROJECT_NAME=firelamp-home\nFIRELAMP_IP={ip}\nFIRELAMP_TZ={timezone}\n")
        private = temp / "credentials.txt"
        private.write_text(credentials)
        private.chmod(0o600)
        config = temp / "homeassistant"
        config.mkdir(mode=0o700)
        for name in ("configuration.yaml", "scripts.yaml", "firelamp.yaml"):
            shutil.copyfile(root / name, config / name)
        for name in ("automations.yaml", "scenes.yaml"):
            (config / name).write_text("[]\n")
        broker = temp / "broker"
        broker.mkdir()
        shutil.copyfile(root / "mosquitto.conf", broker / "mosquitto.conf")
        (broker / "users").write_text(hashes)
        (broker / "acl").write_text(acl(lamps))
        broker.chmod(0o700)
        for path in broker.iterdir():
            path.chmod(0o600)
        for name in targets:
            (temp / name).rename(root / name)
    print(f"Готово. Пароли MQTT в credentials.txt. После docker compose up -d откройте http://{ip}:8123")


def install_voice(root=ROOT):
    config = root / "homeassistant"
    if not (config / "configuration.yaml").is_file():
        raise FileNotFoundError("Сначала выполните python3 setup.py init")
    components = config / "custom_components"
    components.mkdir(exist_ok=True)
    dest = components / DOMAIN
    if dest.exists() or dest.is_symlink():
        raise FileExistsError("Компонент уже установлен. Существующие файлы сохранены.")
    with urlopen(URL, timeout=60) as response:
        data = response.read(4 * 1024 * 1024)
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError("Контрольная сумма компонента не совпала")
    with zipfile.ZipFile(io.BytesIO(data)) as archive, tempfile.TemporaryDirectory(dir=components) as tmp:
        manifest = json.loads(archive.read("manifest.json"))
        if (manifest["domain"], manifest["version"]) != (DOMAIN, VERSION):
            raise ValueError("Неожиданный компонент или версия")
        for item in archive.infolist():
            path = Path(item.filename)
            if path.is_absolute() or ".." in path.parts or stat.S_ISLNK(item.external_attr >> 16):
                raise ValueError("Недопустимый путь в архиве")
        archive.extractall(tmp)
        Path(tmp).rename(dest)
    print(f"Установлен Yandex Smart Home {VERSION}. Запустите или перезапустите Home Assistant.")


def check(root=ROOT):
    """Read retained status only, without sending commands to any device."""
    users = dict(line.split(":", 1) for line in (root / "credentials.txt").read_text().splitlines())
    if not users.get("homeassistant"):
        raise ValueError("В credentials.txt отсутствует запись homeassistant")
    client = """
        umask 077
        XDG_CONFIG_HOME=$(mktemp -d)
        export XDG_CONFIG_HOME
        trap 'rm -f "$XDG_CONFIG_HOME/mosquitto_sub"; rmdir "$XDG_CONFIG_HOME"' EXIT
        cat >"$XDG_CONFIG_HOME/mosquitto_sub"
        mosquitto_sub -W 3 -v --retained-only -t 'homeassistant/light/+/config' \
          -t 'firelamp/+/available' -t 'firelamp/+/ha/light/state' \
          -t 'firelamp/+/ha/sleep/state' -t 'firelamp/+/ha/radio/state'
    """
    response = subprocess.run(
        ["docker", "compose", "exec", "-T", "mosquitto", "sh", "-ec", client],
        cwd=root, text=True, input="-u homeassistant\n-P " + users["homeassistant"] + "\n",
        capture_output=True, timeout=20,
    )
    # mosquitto_sub returns 27 at the end of a time-limited subscription.
    if response.returncode not in (0, 27):
        raise ValueError("Нет подключения к MQTT. Проверьте docker compose ps и учётную запись homeassistant.")
    topics = {}
    for line in response.stdout.splitlines():
        topic, _, payload = line.partition(" ")
        topics[topic] = payload
    lamps = {}
    for topic, payload in topics.items():
        if topic.startswith("homeassistant/light/"):
            discovery = json.loads(payload)
            if isinstance(discovery, dict) and isinstance(discovery.get("stat_t"), str):
                lamps[discovery["stat_t"]] = discovery
    ok = True
    for user, name in (("firelamp", "main"), ("balcony", "balcony")):
        if user not in users:
            continue
        prefix = "firelamp/" + name + "/ha/"
        key = prefix + "light/state"
        found = lamps.get(key, {})
        if not found:
            print(name, "— нет объявления лампы. Проверьте префикс MQTT и перезапустите лампу.")
            ok = False
            continue
        available = found.get("avty_t")
        if not isinstance(available, str) or topics.get(available) != "online":
            print(name, "— нет связи по последним данным брокера.")
            ok = False
            continue
        light = json.loads(topics.get(key, "{}"))
        timer = topics.get(prefix + "sleep/state")
        radio = topics.get(prefix + "radio/state")
        if (not isinstance(light, dict) or light.get("state") not in ("ON", "OFF")
                or not timer or not timer.isdecimal() or len(timer) > 3 or int(timer) > 180
                or radio not in ("ON", "OFF", None)):
            print(name, "— отсутствует состояние света или таймера.")
            ok = False
            continue
        effects = found.get("fx_list")
        fire = "есть" if isinstance(effects, list) and "fire2012" in effects else "недоступен"
        print(name, "— свет", light["state"], "· огонь", fire, "· таймер", timer,
              "мин · радио", radio or "не настроено")
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    new = modes.add_parser("init", help="Подготовить новый сервер")
    new.add_argument("--ip", type=bind_ip, default="127.0.0.1")
    new.add_argument("--timezone", default="UTC")
    new.add_argument("--balcony", action="store_true", help="Добавить вторую лампу")
    modes.add_parser("voice", help="Установить Yandex Smart Home для Алисы и Маруси")
    modes.add_parser("check", help="Проверить последние данные MQTT без отправки команд")
    args = parser.parse_args()
    try:
        if args.mode == "check":
            if not check():
                raise SystemExit(1)
        elif args.mode == "voice":
            install_voice()
        else:
            init(args.ip, args.timezone, args.balcony)
    except (OSError, ValueError, ZoneInfoNotFoundError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
