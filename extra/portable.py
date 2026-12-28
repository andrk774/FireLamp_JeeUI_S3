#!/usr/bin/env python3
"""Prepare an offline, allow-listed FireLamp backup for review in /restore-preview."""

import argparse
import json
import ipaddress
import socket
import os
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "data/eff/controls.json"
FILE_LIMIT = 32 * 1024
MAX_SIZE = 256 * 1024
CHIPS = {"ESP32", "ESP32-S3", "ESP32-D0WD-V3", "ESP32-D0WDQ6", "ESP32-D0WDQ6-V3"}
PROFILES = {"FireLamp Pro", "FireLamp Lite", "FireLamp S3", "FireLamp ESP32"}
BOARDS = {"WEMOS D1 MINI ESP32", "WEMOS LOLIN S3", "Huidu HD-WF2"}
SECTIONS = {"presets", "clock", "schedule", "text"}
TEXT = "/txtscroll.json"
PROFILE_PATH = re.compile(r"/eff/([a-zA-Z0-9_]{1,80})\.json")
SCHEDULE = "/omnicron.json"
CLOCK = "/clock.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(value, low, high):
    require(type(value) is int and low <= value <= high, f"Ожидается целое число {low}…{high}")
    return value


def unique(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Повтор ключа JSON")
        result[key] = value
    return result


def invalid_number(_):
    raise ValueError("Недопустимое число")


def loads(text):
    return json.loads(text, object_pairs_hook=unique, parse_constant=invalid_number)


def obj(value):
    require(isinstance(value, dict), "Ожидается объект JSON")
    return value


def sequence(value, maximum):
    require(isinstance(value, list) and len(value) <= maximum, "Проверьте длину массива")
    return value


def encode(value):
    # EffectWorker on older boards restores controls in iteration order.
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def load(path):
    with path.open("rb") as handle:
        data = handle.read(2 ** 20 + 1)
    require(len(data) <= 2 ** 20, "Входной файл больше 1 МиБ")
    return obj(loads(data.decode("utf-8-sig")))


def write_new(path, value):
    data = encode(value)
    # Explicitly refuse to overwrite an original, a symlink, or a previous migration.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def body(file):
    # Older exports can contain parsed objects instead of encoded JSON strings.
    if isinstance(file, str):
        file = loads(file)
    return obj(file)


def files_of(doc):
    integer(doc.get("format", 1), 1, 2)
    return obj(doc.get("files"))


def effect_index():
    """Resolve command 30 by effect_t, never by position in the visible UI list."""
    src = (ROOT / "src/effects_types.h").read_text(encoding="utf-8")
    labels = dict(re.findall(r'const char\* T_(\w+)\s*=\s*"([^"]+)"', src))
    table = src.split("fw_effects_nameindex = {", 1)[-1].split("};", 1)[0]
    names = [labels[key] for key in re.findall(r"T_(\w+)", table)]
    require(names and names[0] == "empty", "Не удалось прочитать индекс прошивки")
    return dict(enumerate(names))


def limits(ctrl):
    lo, hi = ctrl.get("min", 1), ctrl.get("max", 10)
    require(lo <= hi, "Перепутаны границы регулятора")
    return (lo, hi) if lo != hi else (1, 10)


def validate_manifest(manifest):
    names = set(effect_index().values())
    require(manifest.keys() <= names and manifest, "Незнакомый эффект в манифесте")
    for effect in manifest.values():
        require(obj(effect).keys() <= {"ui", "ctrls"}, "Незнакомое поле эффекта")
        require(effect.get("ui", "auto") == "auto", "Неверный тип интерфейса")
        labels = set()
        for ctrl in sequence(effect.get("ctrls"), 64):
            fields = {"label", "title", "type", "min", "max", "smin", "smax", "value"}
            require(obj(ctrl).keys() <= fields, "Незнакомое поле регулятора")
            label = ctrl.get("label")
            require(isinstance(label, str) and re.fullmatch(r"[a-zA-Z0-9_]{1,50}", label)
                    and label not in labels, "Неверная или повторная метка")
            labels.add(label)
            require(ctrl.get("type", "range") in ("range", "palette", "checkbox"), "Неподдерживаемый тип")
            title = ctrl.get("title", "")
            require(isinstance(title, str) and len(title) <= 150 and "\0" not in title, "Проверьте заголовок")
            for key in ("min", "max", "value", "smin", "smax"):
                if key in ctrl:
                    integer(ctrl[key], -(2 ** 31), 2 ** 31 - 1)
            limits(ctrl)
    return manifest


def controls_diff(base, edited):
    """Private override file. Kept entirely outside the firmware restore payload."""
    validate_manifest(base)
    validate_manifest(edited)
    require(base.keys() == edited.keys(), "Изменён состав эффектов")
    changes = {}
    for name, original in base.items():
        replacement = edited[name]
        if replacement == original:
            continue
        old = [item["label"] for item in original["ctrls"]]
        require(old == [item["label"] for item in replacement["ctrls"]], "Изменён порядок регуляторов")
        changes[name] = {"before": original, "after": replacement}
    return {"controls_format": 1, "changes": changes}


def merge_controls(base, patch):
    require(patch.get("controls_format") == 1, "Нужна разница controls.json")
    out = dict(base)
    for name, change in obj(patch.get("changes")).items():
        require(name in base and base[name] == obj(change).get("before"),
                "Изменился исходный набор регуляторов. Совместите вручную")
        out[name] = obj(change.get("after"))
    controls_diff(base, out)
    return out


def matrix(doc):
    if doc.get("width") is None and doc.get("height") is None:
        return None
    dims = (integer(doc.get("width"), 0, 1024), integer(doc.get("height"), 0, 1024))
    require(all(dims) or dims == (0, 0), "Обе стороны матрицы должны быть положительными либо нулевыми")
    return dims


def board_info(doc):
    info = {}
    for key, choices in (("chip", CHIPS), ("profile", PROFILES), ("board", BOARDS)):
        if isinstance(doc.get(key), str) and doc[key] in choices:
            info[key] = doc[key]
    if type(doc.get("flash")) is int and doc["flash"] in (2 ** p for p in range(20, 27)):
        info["flash"] = doc["flash"]
    return info


# Paths and names from pin_plan.hpp. Only these constants can reach the report.
PIN_FIELDS = {
    "/gpio.json": ("fet.gpio", "fet.logicL", "i2c0.scl", "i2c0.sda"),
    "/display.json": ("dtype", "ws2812.mx_gpio", "tm1637.enabled", "tm1637.CLK", "tm1637.data",
                      *("hub75." + name for name in "R1 G1 B1 R2 G2 B2 A B C D E LAT OE CLK".split())),
    "/benc.json": ("btn_cfg.enabled", "btn_cfg.gpio", "btn_cfg.logicL", "encoder.Active", "encoder.A", "encoder.B"),
    "/sensors.json": ("i2c.sda", "i2c.scl"),
    "/mic.json": ("sck", "ws", "sd"),
    "/irremote.json": ("gpio",),
    "/dfplayer.json": ("device.enabled", "device.rx", "device.tx")
}


def pin_fields(file, fields):
    cfg = body(file)
    result = {}
    for field in fields:
        value = cfg
        for key in field.split("."):
            value = value.get(key) if isinstance(value, dict) else None
        if value is None:
            continue
        if field.endswith((".enabled", ".Active", ".logicL")):
            if type(value) not in (int, bool) or value not in (0, 1):
                return {}
        elif type(value) is not int or not -1 <= value <= 48:
            return {}
        result[field] = value
    return result


def compare_pins(source, target):
    differences, unknown, roles = [], [], {}
    for path, fields in PIN_FIELDS.items():
        a = pin_fields(source[path], fields) if path in source else {}
        b = pin_fields(target[path], fields) if path in target else {}
        if not a or not b:
            unknown.append(path)
            continue
        if a != b:
            differences.append(path)
            roles[path] = [f for f in fields if a.get(f) != b.get(f)]
    return {"different": differences, "unknown": unknown, "roles": roles}


def preset(effect, data, manifest, stats):
    controls = manifest[effect]["ctrls"]
    require(controls, "У служебного эффекта нет настроек")
    profiles = sequence(data.get("profiles"), 10)
    result = {"profiles": [], "last_profile": integer(data.get("last_profile", 0), 0, len(profiles) - 1)}
    for n, profile in enumerate(profiles, 1):
        values = obj(obj(profile).get("ctrls"))
        output = {}
        accepted = 0
        for ctrl in controls:
            label = ctrl["label"]
            lo, hi = limits(ctrl)
            # Legacy factory profile for fireveil used 'nspeed' at the shift position.
            key = "nspeed" if effect == "fireveil" and label == "shift" and label not in values else label
            if key in values:
                v = values[key]
                if type(v) is bool:
                    v = int(v)
                output[label] = integer(v, lo, hi)
                accepted += 1
            else:
                default = ctrl.get("value", 0)
                output[label] = default if lo <= default <= hi else lo + (hi - lo) // 2
                stats["defaulted_controls"] += 1
        require(accepted, "В профиле нет совместимых регуляторов")
        stats["discarded_controls"] += len(values) - accepted
        result["profiles"].append({"label": f"Preset {n}", "ctrls": output})
    return result


def scaled_axis(position, extent, offset, source, target):
    position = integer(position, 0, 1024)
    extent = integer(extent, 1, 1024)
    offset = integer(offset, -1024, 1024)
    factor = target / source if target and source else 1
    if target:
        position = min(target - 1, round(position * factor))
        extent = min(target - position, max(1, round(extent * factor)))
    limit = min(127, extent)
    return position, extent, max(-limit, min(limit, round(offset * factor)))


def text_layout(data, src, dst):
    """Sanitized layout only. Do not export scrolling messages or Wi-Fi events."""
    require(src and dst and all(src) and all(dst), "Для профилей строки нужны оба размера")
    profiles = []
    for index, profile in enumerate(sequence(data.get("profiles"), 32), 1):
        cfg = obj(obj(profile).get("cfg"))
        x, width, _ = scaled_axis(cfg.get("x1pos", 0), cfg.get("width", 16), 0, src[0], dst[0])
        y, height, shift = scaled_axis(cfg.get("y1pos", 0), cfg.get("height", 8),
                                       cfg.get("offset", 0), src[1], dst[1])
        require(width * height <= 65536, "Область строки превышает 65536 пикселей")
        output = dict(x1pos=x, y1pos=y, width=width, height=height, offset=shift)
        for name, low, high in (("font1", 0, 20), ("color1", 0, 65535), ("alpha_b", 0, 255),
                                ("rate", 1, 255), ("halign", 0, 2), ("valign", 0, 2)):
            if name in cfg:
                output[name] = integer(cfg[name], low, high)
        if height < cfg.get("height", 8):
            output["font1"] = 0  # compact Cyrillic font
        profiles.append({"label": f"Text {index}", "cfg": output})
    require(profiles, "Нет профилей бегущей строки")
    queues, ids = [], set()
    for scroller in sequence(data.get("scrollers", []), 32):
        ident = integer(obj(scroller).get("stream_id"), 0, 255)
        require(ident not in ids, "Повтор номера строки")
        ids.add(ident)
        queues.append(dict(stream_id=ident, type=integer(scroller.get("type", 0), 0, 1),
                           profile=integer(scroller.get("profile"), 0, len(profiles) - 1),
                           descr=f"Stream {ident}", active=False))
    return dict(profiles=profiles, scrollers=queues, wifi=False)


def clock_layout(cfg, src, dst, effects):
    out = {}
    for key, (lo, hi) in {
        "mixer": (0, 2), "font1": (0, 20), "font2": (0, 20), "font3": (0, 20),
        "alpha_t": (0, 255), "alpha_b": (0, 255), "alpha_b2": (0, 255),
        "color1": (0, 65535), "color2": (0, 65535), "color3": (0, 65535)
    }.items():
        if key in cfg:
            out[key] = integer(cfg[key], lo, hi)
    for key in ("seconds", "clk12h", "date"):
        if key in cfg:
            require(type(cfg[key]) is bool, "Неверный переключатель часов")
            out[key] = cfg[key]
    fmt = cfg.get("datefmt", "%d/%m")
    require(isinstance(fmt, str) and re.fullmatch(r"(?:%[abdBdhHmMyY]|[ ./-]){1,18}", fmt),
            "Неизвестный формат даты")
    out["datefmt"] = fmt
    ref = integer(cfg.get("eff_idx", -1), -1, 65535)
    require(ref == -1 or ref in effects, f"Отсутствующий эффект часов № {ref}")
    out["eff_idx"] = ref
    for i, prefix in ((1, "clk"), (2, "date")):
        for axis, coord in enumerate(("x", "y")):
            start, offset = f"{coord}{i}pos", f"{coord}{i}offset"
            span = prefix + ("w", "h")[axis]
            out[start], out[span], out[offset] = scaled_axis(
                cfg.get(start, 0), cfg.get(span, (16, 8)[axis]), cfg.get(offset, 0),
                src[axis] if src else None, dst[axis] if dst else None)
    if src and dst and (dst[0] < src[0] or dst[1] < src[1]):
        # Smaller masks need a compact built-in numeric face. Pixel text is not scalable.
        for key in ("font1", "font2", "font3"):
            out[key] = 5  # fonts.h, u8g2_font_tiny_simon_tr
    require(max(out["clkw"], out["clkh"], out["datew"], out["dateh"]) <= 255,
            "Размеры области часов должны укладываться в 255 пикселей")
    return out


def clock(data, src, dst, effects):
    profiles = sequence(data.get("profiles"), 10)
    pos = integer(data.get("last_profile", 0), 0, len(profiles) - 1)
    output = []
    for n, profile in enumerate(profiles, 1):
        if not profile:
            output.append(None)
            continue
        cfg = obj(obj(profile).get("cfg"))
        output.append({"label": f"Clock {n}", "cfg": clock_layout(cfg, src, dst, effects)})
    require(output[pos], "Текущий профиль часов пуст")
    return {"profiles": output, "last_profile": pos}


def cron(expression):
    require(isinstance(expression, str) and len(expression) <= 128, "Слишком длинная строка Cron")
    fields = expression.upper().split()
    require(len(fields) == 6, "Нужно шесть полей Cron")
    for i, (low, high) in enumerate(((0, 59), (0, 59), (0, 23), (1, 31), (1, 12), (0, 7))):
        value = fields[i]
        choices = {4: "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC",
                   5: "SUN MON TUE WED THU FRI SAT"}.get(i, "")
        for n, word in enumerate(choices.split(), low):
            value = value.replace(word, str(n))
        for item in value.split(","):
            token = re.fullmatch(r"(\*|\d{1,2})(?:-(\d{1,2}))?(?:/(\d{1,2}))?", item, re.ASCII)
            require(token, "Не поддерживается выражение Cron")
            start, end, step = token.groups()
            if start != "*":
                integer(int(start), low, high)
            if end:
                require(start != "*", "Проверьте начало интервала")
                integer(int(end), int(start), high)
            if step:
                integer(int(step), 1, high - low + 1)
        fields[i] = value
    return " ".join(fields)


COMMANDS = {10: (0, 2), 11: (0, 1), 12: (0, 1), 13: (0, 1),
            20: (0, 255), 21: (0, 255), 24: (-255, 255), 30: (0, 65535),
            31: (0, 1), 32: (0, 1), 33: (0, 1), 34: (-255, 255),
            40: (0, 30), 50: (0, 255), 60: (0, 2), 70: (0, 1440), 251: (-1, 9)}


def schedule(data, selected, effects, stats):
    events = sequence(data.get("event"), 512)
    output = []
    picks = selected if selected is not None else list(range(1, len(events) + 1))
    require(bool(picks) and len(set(picks)) == len(picks), "Пустой список или повтор номеров событий")
    for n in picks:
        item = obj(events[integer(n, 1, len(events)) - 1])
        raw = item.get("cmd")
        require(isinstance(raw, str) and len(raw) <= 256, "Проверьте команды расписания")
        commands = []
        for action in raw.split(","):
            match = re.fullmatch(r"\s*(\d{1,3})\s*=\s*(-?\d{1,5})\s*", action, re.ASCII)
            require(match, f"Неверная команда события {n}")
            event, value = map(int, match.groups())
            require(event in COMMANDS, f"Команда события {n} не поддерживается")
            integer(value, *COMMANDS[event])
            if event == 30:
                require(value in effects, f"Событие {n} ссылается на отсутствующий эффект № {value}")
            commands.append(f"{event}={value}")
        if item.get("active"):
            stats["disabled_events"] += 1
        output.append({"active": 0, "descr": f"Event {n}", "crontab": cron(item.get("crontab")),
                       "cmd": ",".join(commands)})
    return {"event": output}


def migrate(source, parts=("presets", "clock"), *, target=None, size=None, original_size=None,
            selected=None, manifest=None, no_mic=False):
    for dims in (size, original_size):
        if dims is not None:
            require(isinstance(dims, tuple) and len(dims) == 2, "Нужно два размера")
            for value in dims:
                integer(value, 1, 1024)
    require(parts and set(parts) <= SECTIONS, "Допустимы presets, clock, text и schedule")
    require(selected is None or "schedule" in parts, "Для --events добавьте schedule")
    files = files_of(source)
    dest = files_of(target) if target is not None else {}
    manifest = validate_manifest(load(MANIFEST) if manifest is None else manifest)
    names = effect_index()
    allowed = {i for i, name in names.items() if name in manifest and not (no_mic and name == "spectrum")}
    known = {names[i] for i in allowed}
    src = original_size or matrix(source)
    dst = size or matrix(target or {}) or src
    no_canvas = (0, 0) in (src, dst)
    if "clock" in parts and CLOCK in files and dst and not no_canvas:
        require(src, "Для пересчёта часов укажите --from-size")
    output = {"format": 2, "scope": "presets", **board_info(target or source), "files": {}}
    if dst:
        output["width"], output["height"] = dst
    skipped = sequence(source.get("skipped", []), 1024)
    # Do not disclose unknown filenames, hostnames, descriptions or credentials in reports.
    allowed_paths = {CLOCK, SCHEDULE, TEXT, *PIN_FIELDS, "/eff/controls.json"}
    allowed_paths.update(f"/eff/{name}.json" for name in names.values())
    stats = {"pins": compare_pins(files, dest), "board_changed": bool(target and board_info(source) != board_info(target)),
             "layout_skipped": [], "source_size": src, "size": dst, "source_format": source.get("format", 1),
             "skipped_large": [p if isinstance(p, str) and p in allowed_paths else "<private>" for p in skipped],
             "discarded_controls": 0, "defaulted_controls": 0, "disabled_events": 0,
             "changes": {}, "ignored_files": len(files), "nvs_exported": False}
    for path, raw in files.items():
        if no_canvas and ((path == CLOCK and "clock" in parts) or (path == TEXT and "text" in parts)):
            stats["layout_skipped"].append(path)
            continue
        match = PROFILE_PATH.fullmatch(path)
        if match and path != "/eff/controls.json" and "presets" in parts:
            name = match.group(1)
            require(name in known, "Пресет ссылается на отсутствующий эффект")
            item = preset(name, body(raw), manifest, stats)
            section = "presets"
        elif path == CLOCK and "clock" in parts:
            item = clock(body(raw), src, dst, allowed)
            section = "clock"
        elif path == TEXT and "text" in parts:
            item = text_layout(body(raw), src, dst)
            section = "text"
        elif path == SCHEDULE and "schedule" in parts:
            item = schedule(body(raw), selected, allowed, stats)
            section = "schedule"
        else:
            continue
        if section != "presets":
            output["scope"] = "full"  # firmware rejects module files tagged 'presets'
        encoded = encode(item)
        require(len(encoded) <= FILE_LIMIT, f"Раздел {section} превысил 32 КиБ")
        output["files"][path] = encoded.decode()
        action = "unchecked" if target is None else "add" if path not in dest else (
            "same" if encode(body(dest[path])) == encoded else "replace")
        stats["changes"].setdefault(section, {})[path] = action
        stats["ignored_files"] -= 1
    require("schedule" not in parts or SCHEDULE in output["files"], "Расписание отсутствует в копии")
    if stats["layout_skipped"] and not output["files"]:
        raise ValueError("Дисплей 0×0. Укажите реальные размеры через --size или --from-size")
    require(output["files"], "Нет совместимых файлов для выбранных разделов")
    stats["bytes"] = len(encode(output))
    require(stats["bytes"] <= MAX_SIZE, "Итоговая копия больше 256 КиБ")
    return output, stats


def address(doc):
    """Explicit local hint only. Never log this identifier during normal export."""
    name = doc.get("host")
    require(isinstance(name, str) and re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", name),
            "В копии нет корректного имени. Проверьте таблицу DHCP роутера")
    return f"http://{name.lower()}.local/"


def resolve_address(doc, lookup=None):
    """Use the OS resolver only on explicit request. Never send an HTTP request."""
    address(doc)
    name = doc["host"].lower() + ".local."
    resolver = lookup if lookup is not None else socket.getaddrinfo
    try:
        answers = resolver(name, 80, socket.AF_INET, socket.SOCK_STREAM)
    except OSError:
        raise ValueError("mDNS недоступен. Проверьте локальную сеть и таблицу DHCP") from None
    networks = [ipaddress.IPv4Network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]
    candidates = set()
    for family, _, _, _, endpoint in answers:
        if family != socket.AF_INET:
            continue
        try:
            ip = ipaddress.IPv4Address(endpoint[0])
        except ValueError:
            continue
        if any(ip in net for net in networks):
            candidates.add(ip)
    require(len(candidates) == 1, "Нет однозначного локального адреса. Проверьте таблицу DHCP")
    return f"http://{candidates.pop()}/"


def dimensions(text):
    match = re.fullmatch(r"([0-9]{1,4})[xX×]([0-9]{1,4})", text)
    if not match:
        raise argparse.ArgumentTypeError("Ожидается 64x32")
    return tuple(integer(int(a), 1, 1024) for a in match.groups())


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(required=True, dest="cmd")
    migrate_cmd = cmds.add_parser("migrate", help="Проверить и подготовить новую копию формата 2")
    migrate_cmd.add_argument("source", type=Path)
    migrate_cmd.add_argument("output", type=Path, nargs="?", help="Без пути выводится только отчёт")
    migrate_cmd.add_argument("--target", type=Path, help="Копия целевой лампы для сравнения")
    migrate_cmd.add_argument("--parts", default="presets,clock", help="presets,clock,text,schedule")
    migrate_cmd.add_argument("--events", help="Номера событий 1,3,5. Файл заменяется целиком, правила выключены")
    migrate_cmd.add_argument("--from-size", type=dimensions)
    migrate_cmd.add_argument("--size", type=dimensions)
    migrate_cmd.add_argument("--manifest", type=Path, default=MANIFEST)
    migrate_cmd.add_argument("--no-mic", action="store_true")
    hint = cmds.add_parser("address", help="Приватная подсказка адреса при сохранении имени и поддержке mDNS")
    hint.add_argument("source", type=Path)
    hint.add_argument("--resolve", action="store_true", help="Запросить частный IPv4 у системной службы mDNS")
    hint.add_argument("--output", type=Path, help="Сохранить адрес в новом личном файле")
    for action in ("controls", "apply-controls"):
        sub = cmds.add_parser(action, help="Выгрузить или объединить личные изменения controls.json")
        sub.add_argument("base", type=Path)
        sub.add_argument("changes", type=Path)
        sub.add_argument("output", type=Path)
    args = parser.parse_args(argv)
    try:
        if args.cmd == "address":
            source = load(args.source)
            url = resolve_address(source) if args.resolve else address(source)
            if args.output:
                write_new(args.output, {"url": url})
                print("Личный файл с адресом создан. Сверьте устройство по DHCP перед подключением.")
            elif args.resolve:
                print("Найден один локальный адрес. Для сохранения добавьте --output address.json")
            else:
                print("Имя mDNS проверено без сети. Для сохранения добавьте --output address.json")
        elif args.cmd == "migrate":
            selection = None
            if args.events is not None:
                require(re.fullmatch(r"[0-9]{1,3}(?:,[0-9]{1,3})*", args.events), "Нужны номера через запятую")
                selection = list(map(int, args.events.split(",")))
            output, stats = migrate(load(args.source), args.parts.split(","),
                                    target=load(args.target) if args.target else None, size=args.size,
                                    original_size=args.from_size, selected=selection,
                                    manifest=load(args.manifest), no_mic=args.no_mic)
            print(json.dumps(stats, ensure_ascii=False, indent=2))
            if SCHEDULE in output["files"]:
                print("Расписание заменит файл целиком. Правила выключены до ручной проверки.", file=sys.stderr)
            if TEXT in output["files"]:
                print("Файл строки будет заменён без сообщений. Потоки выключены до проверки.", file=sys.stderr)
            if stats["layout_skipped"]:
                print("Дисплей 0×0. Пропущена геометрия, проверьте --from-size и --size.", file=sys.stderr)
            if args.target and stats["pins"]["unknown"]:
                print("Сведения о выводах неполны. Сверьте соединения вручную.", file=sys.stderr)
            if stats["pins"]["different"]:
                print("Различается конфигурация GPIO. Выводы не переносились.", file=sys.stderr)
            if args.output:
                write_new(args.output, output)
        else:
            convert = controls_diff if args.cmd == "controls" else merge_controls
            write_new(args.output, convert(load(args.base), load(args.changes)))
    except (OSError, ValueError, RecursionError) as e:
        if isinstance(e, OSError):
            print("Ошибка файла. Проверьте права, пути и отсутствие выходного файла.", file=sys.stderr)
        elif isinstance(e, (RecursionError, UnicodeError, json.JSONDecodeError)):
            print("Не удалось прочитать структуру JSON", file=sys.stderr)
        else:
            print(str(e), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
