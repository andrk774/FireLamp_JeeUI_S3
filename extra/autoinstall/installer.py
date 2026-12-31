"""FireLamp USB installer. Run from a trusted, fully extracted release bundle."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime
import hashlib
import os
from pathlib import Path
import re
import struct
import sys
import tempfile


ROOT = Path(__file__).resolve().parent
MB = 1024 * 1024
USB_BRIDGES = {
    0x1A86: {0x7523, 0x5523, 0x55D3, 0x55D4, 0x55D8},  # CH340 / CH343
    0x10C4: {0xEA60, 0xEA70, 0xEA71},  # CP210x
    0x0403: {0x6001, 0x6010, 0x6011, 0x6014},
    0x303A: {0x1001, 0x0002, 0x4001, 0x4002, 0x80C2},  # Espressif USB, LOLIN S2 Mini
}


@dataclass(frozen=True)
class Profile:
    chip: str
    capacity: int
    label: str
    filename: str


LITE = Profile("ESP32", 4, "LITE", "factory-esp32_lite.bin")
CLASSIC = Profile("ESP32", 4, "ESP32", "factory-esp32.bin")
PRO = Profile("ESP32-S3", 16, "N16R8", "factory-esp32s3.bin")
MINI = Profile("ESP8266", 4, "OLED", "firmware-mini8266.bin")
D1LITE = Profile("ESP8266", 1, "D1LITE", "firmware-d1mini-lite.bin")
D1PRO = Profile("ESP8266", 16, "D1PRO", "firmware-d1mini-pro.bin")
C3MINI = Profile("ESP32-C3", 4, "C3MINI", "factory-c3mini.bin")
S2MINI = Profile("ESP32-S2", 4, "S2MINI", "factory-s2mini.bin")
MINI_TARGETS = {MINI: "mini8266", D1LITE: "d1mini-lite", D1PRO: "d1mini-pro",
                C3MINI: "c3mini", S2MINI: "s2mini"}
DEFAULTS = (LITE, PRO, *MINI_TARGETS)


def select_port(ports, requested):
    usb = {p.device: p for p in ports if p.vid is not None and p.pid is not None}
    if requested is not None:
        if requested not in usb:
            raise ValueError("Указанный порт отсутствует среди подключённых USB-устройств.")
        return requested
    if not usb:
        raise ValueError("Нет USB-порта. Проверьте кабель передачи данных и драйвер USB.")
    if len(usb) != 1:
        raise ValueError("Подключено несколько устройств. Оставьте одну плату или выберите --port из "
                         + ", ".join(sorted(usb)))
    board, = usb.values()
    if board.pid not in USB_BRIDGES.get(board.vid, set()):
        raise ValueError(f"Неизвестный USB-адаптер. Для платы ESP укажите --port {board.device}.")
    return board.device


def select_profile(chip, size, regular=False):
    if regular:
        if chip == "ESP32" and size == "4MB":
            return CLASSIC
        raise ValueError("Параметр --regular подходит только для обычной ESP32 с 4 МБ.")
    # esptool identifies ESP8285 by its ESP8266 ROM. Only use DOUT at 1 MiB.
    for profile in DEFAULTS:
        if chip == profile.chip and size == f"{profile.capacity}MB":
            return profile
    raise ValueError(f"Нет подходящего образа для {chip}, флеш-память {size or 'не определена'}.")


def check_layout(profile, data):
    if profile.chip == "ESP8266":
        # Arduino elf2bin stores the same mode/size in eboot and the application.
        # For 1m64 the reserved filesystem starts at 0xEB000, before the EEPROM.
        mode = 3 if profile == D1LITE else 2  # DOUT or DIO
        capacity = {1: 2, 4: 4, 16: 9}[profile.capacity]
        limit = 0xEB000 if profile == D1LITE else MB
        if (not 0x1018 <= len(data) <= limit or len(data) % 16
                or struct.unpack_from("<I", data, 0x1010)[0] != len(data)
                or any(data[addr] != 0xE9 or data[addr + 2] != mode
                       or data[addr + 3] >> 4 != capacity for addr in (0, 0x1000))):
            raise ValueError(f"Неверный образ Mini для {profile.label} {profile.capacity} МБ.")
        return
    if len(data) != profile.capacity * MB:
        raise ValueError("Неверный размер полного образа.")
    chip_id = {"ESP32": 0, "ESP32-S2": 2, "ESP32-C3": 5, "ESP32-S3": 9}[profile.chip]
    boot = 0 if profile in (PRO, C3MINI) else 0x1000
    for addr in (boot, 0x10000):
        if (data[addr] != 0xE9 or data[addr + 3] >> 4 != (4 if profile == PRO else 2)
                or struct.unpack_from("<H", data, addr + 12)[0] != chip_id):
            raise ValueError("Загрузчик или программа для другой модели ESP.")
    mini = profile in MINI_TARGETS
    app = 0x140000 if mini else (0x400000 if profile == PRO else 0x190000)
    fs_start = 0x10000 + 2 * app
    fs_end = 0x3F0000 if mini else len(data)
    layout = [(1, 2, 0x9000, 0x5000, b"nvs"), (1, 0, 0xE000, 0x2000, b"otadata"),
              (0, 16, 0x10000, app, b"app0"), (0, 17, 0x10000 + app, app, b"app1"),
              (1, 130, fs_start, fs_end - fs_start, b"spiffs")]
    if mini:  # Arduino ESP32 default.csv
        layout.append((1, 3, fs_end, 0x10000, b"coredump"))
    for i, expected in enumerate(layout):
        magic, kind, sub, start, size, name = struct.unpack_from("<HBBII16s", data, 0x8000 + i * 32)
        if magic != 0x50AA or (kind, sub, start, size, name.rstrip(b"\0")) != expected:
            raise ValueError("Разметка флеш-памяти не соответствует профилю.")


def load_image(profile, root=ROOT):
    """Hold the validated bytes in memory until verification finishes."""
    manifest = (root / "SHA256SUMS").read_text(encoding="utf-8-sig").splitlines()
    matches = [line[:64] for line in manifest if
               re.fullmatch(r"[a-fA-F0-9]{64} [ *]" + re.escape(profile.filename), line)]
    if len(matches) != 1:
        raise ValueError(f"В SHA256SUMS нет однозначной записи для {profile.filename}.")
    path = root / profile.filename
    if path.is_symlink() or not path.is_file() or path.stat().st_size > profile.capacity * MB:
        raise ValueError("Проверьте файлы распакованного комплекта.")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != matches[0].lower():
        raise ValueError("Контрольная сумма образа не совпала. Заново скачайте и распакуйте комплект.")
    check_layout(profile, data)
    return data


def save_backup(data, profile, parent):
    if not data or len(data) != profile.capacity * MB:
        raise ValueError("Не удалось прочитать всю память. Запись отменена.")
    parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if parent.is_symlink():
        raise ValueError("Для резервных копий необходим обычный каталог.")
    name = datetime.now().strftime("%Y%m%d-%H%M%S-") + profile.chip + "-"
    folder = Path(tempfile.mkdtemp(dir=parent, prefix=name))
    path = folder / "flash.bin"
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    digest = hashlib.sha256(data).hexdigest()
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError("Проверка резервной копии завершилась ошибкой. Запись отменена.")
    (folder / "SHA256SUMS").write_text(f"{digest}  flash.bin\n", encoding="ascii")
    return path


def install(tool, port, args, parent, *, root=ROOT, confirm=input):
    print("Перед подключением отсоедините ленту, нагрузку и внешние модули. Оставьте только USB.")
    print(f"Порт {port}. Проверяю модель ESP и флеш-память. Плата перезапустится.")
    with tool.detect_chip(port=port) as esp:
        writing = False
        try:
            chip = esp.CHIP_NAME
            if not any(p.chip == chip for p in DEFAULTS):
                raise ValueError(f"Чип {chip} не поддерживается.")
            if esp.secure_download_mode or (chip != "ESP8266" and
                    (esp.get_secure_boot_enabled() or esp.get_flash_encryption_enabled())):
                raise ValueError("Обнаружена аппаратная защита. Установка отменена.")
            if chip == "ESP32-S3" and esp.get_psram_cap() != 1:
                raise ValueError("Не удалось подтвердить встроенную PSRAM 8 МБ на ESP32-S3.")
            tool.attach_flash(esp)
            profile = select_profile(chip, tool.detect_flash_size(esp), args.regular)
            data = load_image(profile, root)
            print(f"FireLamp {profile.label} · {chip} · {profile.capacity} МБ · {profile.filename}")
            if chip == "ESP8266":
                board = {MINI: "NodeMCU или D1", D1LITE: "D1 mini Lite (ESP8285)",
                         D1PRO: "D1 mini Pro"}[profile]
                print(f"Проверьте плату {board}. Лента на D7 (GPIO13), OLED необязателен.")
                print("Программа будет заменена. Ранее сохранённые настройки Mini могут остаться.")
            else:
                if profile in MINI_TARGETS:
                    board, pin = ("C3", 4) if profile == C3MINI else ("S2", 11)
                    print(f"Проверьте плату LOLIN {board} Mini. Лента на GPIO{pin}, OLED необязателен.")
                else:
                    print("WS2812B на GPIO18, 16 × 1, лимит 300 мА. Проверьте подключение до подачи питания.")
                print("Полный образ заменит программу, настройки Wi-Fi, эффекты и другие данные.")
                if profile == PRO:
                    print("Проверьте маркировку N16R8 на модуле перед установкой.")
            if args.check:
                print("Образ проверен. Флеш-память не изменялась.")
                return
            print("Перед записью сохраню копию всей памяти на этом компьютере. Она может содержать пароли.")
            token = f"WRITE {profile.label}"
            if confirm(f"Для установки на эту плату введите {token}. Enter — отмена. ").strip() != token:
                print("Установка отменена. Флеш-память не изменялась.")
                return
            esp = tool.run_stub(esp)
            if not esp.IS_STUB:
                raise ValueError("Недоступен загрузчик для резервного копирования. Запись отменена.")
            # Never reconnect to a possibly different board during an interrupted write.
            esp.WRITE_FLASH_ATTEMPTS = 1
            if not args.slow:
                esp.change_baud(460800)
            tool.attach_flash(esp)
            if esp.CHIP_NAME != chip or tool.detect_flash_size(esp) != f"{profile.capacity}MB":
                raise ValueError("Модель ESP или объём флеш-памяти изменились. Запись отменена.")
            print("Сохраняю резервную копию. Это может занять несколько минут.")
            previous = tool.read_flash(esp, 0, profile.capacity * MB)
            backup = save_backup(previous, profile, parent)
            print(f"Резервная копия сохранена в {backup}. Не публикуйте её.")
            if previous.startswith(data):
                print("Эта версия уже записана. Повторная запись не требуется.")
                return
            writing = True
            tool.write_flash(esp, [(0, data)], diff_with=[previous[:len(data)]])
            tool.verify_flash(esp, [(0, data)])
            writing = False
            print("Прошивка записана и проверена. После перезагрузки подключитесь к Wi-Fi лампы.")
            if profile in MINI_TARGETS:
                print("Имя сети и пароль Mini появятся на OLED или в мониторе порта на 115200 бод.")
                print("Без экрана закройте установщик, откройте монитор порта и отправьте знак «?».")
                print("Не публикуйте журнал с паролем. Адрес настройки — http://192.168.4.1/")
        finally:
            if writing:
                print("Запись или проверка прервана. Оставьте нагрузку отключённой и повторите установку.")
            else:
                tool.reset_chip(esp)


def main():
    parser = argparse.ArgumentParser(description="FireLamp · автоматическая установка по USB")
    parser.add_argument("--port", help="порт конкретной платы, например COM5 или /dev/ttyUSB0")
    parser.add_argument("--regular", action="store_true", help="обычная ESP32 4 МБ вместо Lite")
    parser.add_argument("--slow", action="store_true", help="оставить скорость 115200 для нестабильного USB")
    parser.add_argument("--check", action="store_true", help="только определить плату и проверить образ")
    args = parser.parse_args()
    try:
        import esptool
        from serial.tools import list_ports
    except ImportError:
        parser.exit(1, "Установите зависимости из requirements.txt и повторите запуск.\n")
    if not re.match(r"^5\.(?:[2-9]|[1-9][0-9]+)\.", esptool.__version__):
        parser.exit(1, "Нужен esptool версии от 5.2 до 6.0, не включая 6.0.\n")
    parent = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "FireLamp" / "Backups"
    try:
        port = select_port(list_ports.comports(), args.port)
        install(esptool, port, args, parent)
    except (EOFError, KeyboardInterrupt):
        parser.exit(1, "\nОперация прервана. Если шла запись, повторите её с отключённой нагрузкой.\n")
    except (OSError, ValueError, esptool.FatalError) as error:
        parser.exit(1, f"Ошибка установки. {error}\nЗакройте монитор порта и проверьте кабель. "
                       "Если не удаётся подключиться, попробуйте BOOT или FLASH и --slow.\n")


if __name__ == "__main__":
    main()
