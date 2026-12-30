"""Prepare a FireLamp flash plan locally. This module never opens a serial port."""
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import tempfile
import zlib

LABELS = {'esp32S3_16MiB': b'FireLamp Pro', 'esp32': b'FireLamp ESP32', 'esp32_lite': b'FireLamp Lite'}
SECTOR = 4096


class Unsupported(ValueError):
    """Safe to show in the installer. Never include private file names."""


def sha(data):
    return hashlib.sha256(data).hexdigest()


def flash_sum(data):
    # Protocol checksum used by the Espressif stub.
    return hashlib.md5(data, usedforsecurity=False).hexdigest()


def selector(seq):
    # ESP-IDF esp_ota_select_entry_t, state UNDEFINED as in boot_app0.bin.
    word = struct.pack('<I', seq)
    return word + b'\xff' * 24 + struct.pack('<I', zlib.crc32(word, 0xffffffff))


def next_slot(raw):
    records = []
    for addr in (0xe000, 0xf000):
        entry = raw[addr:addr+32]
        seq, state, crc = struct.unpack_from('<I20xII', entry)
        if entry in (b'\xff' * 32, bytes(4) + b'\xff' * 28):
            continue
        if not 1 <= seq < 0xfffffffe or crc != zlib.crc32(entry[:4], 0xffffffff) or state not in (2, 0xffffffff):
            raise Unsupported('Неподдерживаемая или незавершённая запись OTA. Проверьте запуск лампы.')
        records.append((seq, addr))
    if not records or (len(records) == 2 and records[0][0] == records[1][0]):
        raise Unsupported('Нельзя определить активную прошивку. Выберите штатное обновление.')
    seq, addr = max(records)
    return seq % 2, 0xf000 if addr == 0xe000 else 0xe000, selector(seq+1)


def mount(raw):
    from littlefs import LittleFS
    fs = LittleFS(block_size=SECTOR, block_count=len(raw)//SECTOR, read_size=256, prog_size=256,
                  cache_size=256, disk_version=0x20000, mount=False)
    fs.context.buffer[:] = raw
    fs.mount()  # No fallback to format, even on a damaged volume.
    return fs


def files(fs):
    result = {}
    for root, _, names in fs.walk('/'):
        for name in names:
            path = root.rstrip('/') + '/' + name
            with fs.open(path, 'rb') as stream:
                result[path] = sha(stream.read())
    return result


def merge_ui(raw, kit, manifest):
    fs = mount(raw)
    try:
        info = fs.fs_stat()
        if info.disk_version != 0x20000 or info.block_count * info.block_size != len(raw):
            raise Unsupported('Другая версия или размер LittleFS.')
        if {'panelA','panelB'}.intersection(fs.listdir('/')):
            raise Unsupported('Найдена резервная панель Pro. Используйте штатное OTA и /repair по инструкции REPAIR.md.')
        expected = files(fs)
        if '/pro.html' not in expected or '/ui-version.txt' not in expected:
            raise Unsupported('Не найдена установленная панель FireLamp.')
        with fs.open('/ui-version.txt', 'rb') as stream:
            version = stream.read().strip()
        if not version.isdigit() or int(version) > manifest['revision']:
            raise Unsupported('Текущая панель новее или версия неизвестна. Откат остановлен.')
        ui = manifest['ui']
        if not {'pro.html', 'ui-version.txt', 'lamp-sw.js'} <= ui.keys():
            raise Unsupported('Комплект веб-панели неполный.')
        changed = {}
        for name, digest in ui.items():
            if not re.fullmatch(r'[a-zA-Z0-9_-]+\.(?:js(?:\.gz)?|html|css|svg|webmanifest)|ui-version\.txt', name):
                raise Unsupported('Неизвестный файл панели.')
            data = (kit / 'ui' / name).read_bytes()
            if sha(data) != digest:
                raise Unsupported('Файлы веб-панели изменены. Распакуйте комплект заново.')
            path = '/' + name
            if name.endswith(('.js', '.js.gz')):
                other = path[:-3] if name.endswith('.gz') else path+'.gz'
                if other[1:] in ui:
                    raise Unsupported('В комплекте две версии одного скрипта.')
                if other in expected:
                    fs.remove(other)
                    del expected[other]
            if expected.get(path) != digest:
                if path in expected:
                    fs.remove(path)
                changed[path] = data
                expected[path] = digest
        for path, data in changed.items():
            with fs.open(path, 'wb') as stream:
                stream.write(data)
        if len(raw)-fs.used_block_count*SECTOR < 12*SECTOR:
            raise Unsupported('После обновления останется меньше 48 КиБ. Освободите место в LittleFS.')
    finally:
        fs.unmount()
    merged = bytes(fs.context.buffer)
    check = mount(merged)
    try:
        if check.fs_stat() != info or files(check) != expected:
            raise Unsupported('Проверка настроек и файлов после пробного переноса не прошла.')
    finally:
        check.unmount()
    return merged


def plan(kit, profile, raw, device_sum, backup_dir):
    if profile not in LABELS:
        raise Unsupported('Неизвестный профиль.')
    pro = profile == 'esp32S3_16MiB'
    size = (16 if pro else 4)*1048576
    slot_size = 0x400000 if pro else 0x190000
    fs_addr = 0x10000 + 2*slot_size
    if len(raw) != size or flash_sum(raw) != device_sum:
        raise Unsupported('Не удалось сверить считанную память. Проверьте кабель и повторите чтение.')
    manifest = json.loads((kit / 'usb/images.json').read_text())
    factory = (kit / profile / 'factory.bin').read_bytes()
    if len(factory) != size or sha(factory) != manifest[profile]:
        raise Unsupported('Образ повреждён. Распакуйте комплект заново.')
    if raw[:0x9000] != factory[:0x9000]:
        raise Unsupported('Загрузчик или разметка отличаются. Автоматическое обновление остановлено.')
    switch, record, entry = next_slot(raw)
    active = 0x10000 + (1-switch)*slot_size
    current = raw[active:active+slot_size]
    if (current[0] != 0xe9 or current[12:14] != factory[0x1000c:0x1000e]
            or LABELS[profile]+b'\0' not in current):
        raise Unsupported('Выберите тот же профиль, который уже установлен на лампе.')
    firmware = factory[0x10000:0x10000+manifest['firmware'][profile]]
    if not 0 < len(firmware) <= slot_size or len(firmware)%4 or LABELS[profile]+b'\0' not in firmware:
        raise Unsupported('Не удалось проверить образ приложения.')
    try:
        merged = merge_ui(raw[fs_addr:], kit, manifest)
    except Unsupported:
        raise
    except Exception as exc:
        raise Unsupported('Не удалось перенести панель в копию LittleFS. Проверьте комплект и свободное место.') from exc

    # Never send flash or any personal files back as a download. Save a private
    # file on the user's own computer, outside the HTTP server allowlist.
    backup_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(prefix='FireLamp-'+profile+'-',suffix='.bin',dir=backup_dir,delete=False) as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())
    saved = Path(f.name)
    if sha(saved.read_bytes()) != sha(raw):
        raise Unsupported('Не удалось проверить резервную копию.')
    # Never update the bootloader, partition table, NVS or the active app.
    # The new selector is committed last, after the previous write checksums.
    chunks = [(0x10000 + switch*slot_size, firmware)]
    if merged != raw[fs_addr:]:
        chunks.append((fs_addr, merged))
    chunks.append((record, entry))
    metadata = {'backup': saved.name, 'files': [
        {'address': addr, 'length': len(data), 'sha256': sha(data), 'md5': flash_sum(data)}
        for addr,data in chunks]}
    return metadata, b''.join(data for _,data in chunks)
