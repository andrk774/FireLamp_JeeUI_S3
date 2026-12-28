#!/usr/bin/env python3
"""Offline FireLamp layout, power, HUB75 and measurement tools. No device access."""
import argparse
import csv
from dataclasses import dataclass
import json
import math
from pathlib import Path
import statistics
import struct
import subprocess
import sys

if __package__:
    from . import pixel_movie
else:
    import pixel_movie

ROOT = Path(__file__).resolve().parents[1]
WF2 = ROOT / "profiles/hu-wf2"
DRIVERS = ("SHIFTREG", "FM6124", "FM6126A", "ICN2038S", "MBI5124", "DP3246")
FREQUENCIES = (8_000_000, 16_000_000, 20_000_000)


def require(ok, text):
    if not ok:
        raise ValueError(text)


def number(value, low, high):
    require(type(value) in (int, float) and low <= value <= high,
            f"Ожидается число в пределах {low}…{high}")
    return value


def integer(value, low, high):
    require(type(value) is int, "Ожидается целое число")
    return number(value, low, high)


def load(path):
    require(path.stat().st_size <= 8 * 1024 * 1024, "Предел JSON 8 МиБ")
    return json.loads(path.read_text(encoding="utf-8"))


def emit(doc):
    return json.dumps(doc, ensure_ascii=False, indent=2, allow_nan=False)


def sample():
    # Synthetic values. Replace every electrical parameter with measured data.
    return {
        "outputs": 2,
        "limit_ma": [400, 350], "headroom": 0.2, "brightness": 0.1,
        "dx_mm": [10, 10, 10, 16, 10, 10, 10], "dy_mm": [10, 10, 10],
        "modules": [
            {"kind": "WS2812B", "origin": [0, 0], "size": [4, 4], "turn": 0,
             "snake": True, "line": 0, "white": [108, 102, 95], "idle_ma": 1, "rgb_ma": [20, 20, 20]},
            {"kind": "SK6812-RGB", "origin": [4, 0], "size": [4, 4], "turn": 90,
             "snake": True, "line": 1, "white": [104, 97, 111], "idle_ma": 1, "rgb_ma": [18, 18, 18]},
        ],
    }


def rgb(values, low, high):
    require(isinstance(values, list) and len(values) == 3, "Три канала RGB обязательны")
    return tuple(number(n, low, high) for n in values)


def pitch(gaps, count):
    if gaps is None:
        gaps = [1] * (count - 1)
    require(len(gaps) == count - 1, "Нужен интервал между каждой парой соседних пикселей")
    pos = [0]
    for gap in gaps:
        pos.append(pos[-1] + number(gap, 0.001, 10000))
    return pos


@dataclass(frozen=True)
class Pixel:
    module: int
    x: int
    y: int
    line: int
    output: int
    offset: int


class Layout:
    """One entry per physical RGB pixel. Rotation is clockwise after local serpentine."""

    def __init__(self, config):
        self.limit = [number(n, 1, 1_000_000) for n in config["limit_ma"]]
        integer(len(self.limit), 1, 64)
        self.headroom = number(config.get("headroom", .2), .05, .95)
        self.brightness = number(config.get("brightness", .1), 0, 1)
        self.outputs = integer(config.get("outputs", 1), 1, 4)
        self.modules = config["modules"]
        integer(len(self.modules), 1, 256)
        self.currents = []
        self.idle = [0.0] * len(self.limit)
        anchors = set()
        chain, readings = [], []
        for n, module in enumerate(self.modules):
            require(module["kind"] in ("WS2812B", "SK6812-RGB", "RGB"), "Только трёхканальные ленты RGB")
            w, h = (integer(d, 1, 255) for d in module["size"])
            x0, y0 = (integer(d, 0, 254) for d in module["origin"])
            turn = integer(module["turn"], 0, 270)
            require(turn % 90 == 0 and type(module["snake"]) is bool, "Поворот кратен 90°, snake логический")
            line = integer(module["line"], 0, len(self.limit) - 1)
            self.idle[line] += w * h * number(module["idle_ma"], 0, 50)
            self.currents.append(rgb(module["rgb_ma"], .01, 100))
            readings.append(rgb(module["white"], .001, 1_000_000))
            for v in range(h):
                for k in range(w):
                    u = w - 1 - k if module["snake"] and v % 2 else k
                    x, y = ((u, v), (h - 1 - v, u), (w - 1 - u, h - 1 - v),
                            (v, w - 1 - u))[turn // 90]
                    x, y = x + x0, y + y0
                    require(max(x, y) < 255, "Максимальная геометрия 255 × 255")
                    require((x, y) not in anchors, "Перекрытие модулей")
                    anchors.add((x, y))
                    chain.append((n, x, y, line))
        self.budget = [limit * (1 - self.headroom) for limit in self.limit]
        require(all(i < b for i, b in zip(self.idle, self.budget)), "Превышен лимит линии уже в режиме ожидания")
        reference = tuple(map(min, zip(*readings)))
        self.gains = [tuple(a / b for a, b in zip(reference, r)) for r in readings]
        self.w, self.h = 1 + max(x for x, _ in anchors), 1 + max(y for _, y in anchors)
        self.x = pitch(config.get("dx_mm"), self.w)
        self.y = pitch(config.get("dy_mm"), self.h)
        # Split the data chain equally. Supply lines and data outputs are independent.
        require(len(chain) >= self.outputs, "Пустые выходы запрещены")
        base, tail = divmod(len(chain), self.outputs)
        self.counts = [base + int(i < tail) for i in range(self.outputs)]
        self.pixels = []
        stream = iter(chain)
        for output, length in enumerate(self.counts):
            self.pixels.extend(Pixel(*next(stream), output, j) for j in range(length))

    def rings(self, phase):
        """Sample waves at physical coordinates instead of pixel indices."""
        cx, cy = self.x[-1] / 2, self.y[-1] / 2
        radius = max(.001, math.hypot(cx, cy))
        for y in self.y:
            for x in self.x:
                distance = math.hypot(x - cx, y - cy) / radius
                f = (1 + math.cos(math.tau * (distance * 2 - phase))) * .5
                yield (round(255 * f), round(24 + 135 * (1 - f)), round(210 * (1 - f)))

    def render(self, frame):
        """Return logical RGB, physical RGB per output, and modelled line currents."""
        require(len(frame) == self.w * self.h, "Размер клипа не совпадает с раскладкой")
        load = [0.] * len(self.limit)
        corrected = []
        for px in self.pixels:
            source = frame[self.w * px.y + px.x]
            values = tuple(v * g * self.brightness for v, g in zip(source, self.gains[px.module]))
            corrected.append(values)
            load[px.line] += sum(v * ma / 255 for v, ma in zip(values, self.currents[px.module]))
        scale = [min(1., (b - i) / value) if value > 0 else 1.
                 for b, i, value in zip(self.budget, self.idle, load)]
        actual = self.idle.copy()
        wires = [bytearray() for _ in self.counts]
        screen = [(0, 0, 0)] * (self.w * self.h)
        for px, values in zip(self.pixels, corrected):
            color = tuple(math.floor(v * scale[px.line]) for v in values)
            wires[px.output].extend(color)
            screen[self.w * px.y + px.x] = color
            actual[px.line] += sum(v * ma / 255 for v, ma in zip(color, self.currents[px.module]))
        return screen, wires, actual


def export_layout(config, path, clip=None, frames=30):
    model = Layout(config)
    w, h = model.w, model.h
    if clip:
        mode = clip.suffix[1:]
        require(clip.stat().st_size <= 34_000_000, "Слишком большой клип")
        data = clip.read_bytes()
        a, b, frames, stride = pixel_movie.inspect(data, mode)
        require((w, h) == (a, b), "Клип должен совпадать с размерами раскладки")
    integer(frames, 1, 255)
    require(w * h * frames <= 2 ** 21, "Превышен предел 2 Мп за клип")
    path.mkdir(exist_ok=False)
    peaks = [0.] * len(model.limit)
    with (path / "map.csv").open("w", encoding="utf-8", newline="") as handle:
        csvout = csv.writer(handle)
        csvout.writerow(("module", "kind", "x", "y", "x_mm", "y_mm", "line", "output", "offset"))
        for p in model.pixels:
            csvout.writerow((p.module, model.modules[p.module]["kind"], p.x, p.y,
                             model.x[p.x], model.y[p.y], p.line, p.output, p.offset))
    physical = [bytearray() for _ in model.counts]
    logical = bytearray([w, h, frames])
    for k in range(frames):
        if clip:
            pos = 3 + k * stride
            image = list(pixel_movie.unpack(data[pos:pos + stride], mode))
        else:
            image = list(model.rings(k / frames))
        screen, wires, load = model.render(image)
        # Choose a 565 code whose decoded RGB never exceeds the line estimate.
        quantized = ((r * 31 // 255 << 3, g * 63 // 255 << 2, b * 31 // 255 << 3) for r, g, b in screen)
        logical.extend(pixel_movie.pack(quantized, "565"))
        for out, wire in zip(physical, wires):
            out.extend(wire)
        peaks = list(map(max, zip(peaks, load)))
        if k == 0:
            (path / "first.ppm").write_bytes(f"P6\n{w} {h}\n255\n".encode() + b"".join(map(bytes, screen)))
    (path / "logical.565").write_bytes(logical)
    for n, raw in enumerate(physical):
        (path / f"output-{n}.rgb").write_bytes(raw)
    gear_possible = model.outputs == 1 and len(model.pixels) == w * h <= 4096
    if gear_possible:
        table = [0] * (w * h)
        for p in model.pixels:
            table[p.y * w + p.x] = p.offset
        payload = {"w": w, "h": h, "map": "".join(f"{v:04x}" for v in table)}
        (path / "gear-post.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="ascii")
    report = {"gear": gear_possible, "w": w, "h": h, "frames": frames, "output_pixels": model.counts,
              "gains": model.gains, "line_budget_ma": model.budget, "line_model_peak_ma": peaks,
              "frame_bytes": [n * 3 for n in model.counts], "format": "RGB888"}
    (path / "layout.json").write_text(emit(report), encoding="utf-8")
    return report


def wf2(mic=None):
    display = load(WF2 / "display.json")["hub75"]
    aux = load(WF2 / "gpio.json")
    button = load(WF2 / "benc.json")["btn_cfg"]
    pins = {k: display[k] for k in "R1 G1 B1 R2 G2 B2 A B C D E CLK LAT OE".split()}
    pins.update(FET=aux["fet"]["gpio"], SDA=aux["i2c0"]["sda"],
                SCL=aux["i2c0"]["scl"], BTN=button["gpio"])
    if mic is not None:
        require(len(mic) == 3, "Ожидаются три GPIO микрофона")
        for p in mic:
            integer(p, 0, 48)
            require(not 22 <= p <= 32, "Проверьте отсутствующие или занятые памятью линии S3")
        require(46 not in mic[:2], "GPIO46 не поддерживает вывод тактовых сигналов")
        pins.update(zip(("BCLK", "WS", "DIN"), mic))
    conflicts = {}
    for pin in set(pins.values()):
        shared = [key for key, value in pins.items() if value == pin]
        if pin >= 0 and len(shared) > 1:
            conflicts[pin] = shared
    return {"signals": pins, "shares": conflicts, "fet_on": aux["fet"]["logicL"],
            "profile": "profiles/hu-wf2", "driver": DRIVERS[display["driver"]]}


def svg(path, info, blank):
    """Signal-to-GPIO drawing, intentionally no unverified PCB pin numbering."""
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="760" height="644" viewBox="0 0 760 644">',
             '<rect width="760" height="644" fill="#0f1929"/>',
             '<g font-family="sans-serif" fill="#e9f4ff" font-size="17">',
             '<text x="28" y="39" font-size="25">Huidu HD-WF2 · сигналы профиля FireLamp</text>',
             '<text x="28" y="71" fill="#ffc99a">Сверьте ревизию платы. Позиции контактов здесь не обозначены.</text>']
    for i, (name, gpio) in enumerate(info["signals"].items()):
        x, y = 28 + (i // 7) * 244, 102 + (i % 7) * 52
        color = "#ff996b" if gpio in info["shares"] else "#7af0c8"
        parts += [f'<rect x="{x}" y="{y}" width="215" height="42" rx="8" fill="#20354a"/>',
                  f'<text x="{x+14}" y="{y+27}" fill="{color}">{name}</text>',
                  f'<path d="M{x+81},{y+20}h26" stroke="{color}"/>',
                  f'<text x="{x+120}" y="{y+27}">GPIO {gpio}</text>']
    parts.append(f'<text x="28" y="508">Гашение OE у границы строк · {blank} такта с каждой стороны</text>')
    for k in range(-8, 8):
        color = "#fbad62" if -blank <= k < blank else "#68d3bc"
        parts.append(f'<rect x="{32 + 44 * (k+8)}" y="538" width="39" height="27" rx="4" fill="{color}"/>')
    parts += ['<path d="M381 521v62" stroke="white" stroke-width="2"/>',
              '<text x="28" y="611" fill="#b3cddd">Бирюзовый — доступное время вывода. Оранжевый — гашение.</text>',
              '</g></svg>']
    with path.open("x", encoding="utf-8") as file:
        file.write("\n".join(parts))


def memory(w, h, bits, free, largest):
    """Match gear::dmaDepth, then budget a second DMA set separately."""
    integer(w, 16, 2048)
    integer(h, 8, 256)
    require(h % 2 == 0 and w * h <= 65535, "Для HUB75 нужна чётная высота и до 65535 пикселей")
    integer(bits, 2, 12)
    integer(free, 0, 2 ** 30)
    integer(largest, 0, free)
    row = w * 2 * bits
    needed = row * (h // 2)
    slack = 16384
    buffers = 0 if largest < row else min(2, max(0, (free - slack) // needed))
    return {"row_bytes": row, "dma_per_buffer": needed, "reserve": slack, "proposed_buffers": buffers,
            "frame_rgb_bytes": 3 * w * h, "firmware_buffers": 1}


def camera(refresh, fps):
    """Recommend exposure that covers whole measured panel refresh periods."""
    number(refresh, 1, 100000)
    number(fps, 1, 1000)
    target = refresh / fps
    require(target >= 1, "Один период обновления длиннее кадра камеры")
    periods = max(1, min(math.floor(target), round(target / 2)))
    exposure = periods / refresh
    return {"full_periods": periods, "exposure_us": round(exposure * 1e6, 2),
            "shutter_angle_deg": round(360 * fps * exposure, 2),
            "shutter_denominator": round(1 / exposure, 3)}


def verified_rows(measurements):
    """Filter operator-supplied runs. This operation cannot verify physical provenance."""
    require(isinstance(measurements, list), "Нужен массив протоколов")
    rows = []
    for report in measurements:
        require(report["driver"] in DRIVERS, "Проверьте марку драйвера")
        for key in ("panel", "revision", "record"):
            require(isinstance(report[key], str) and 0 < len(report[key].strip()) <= 80, "Нет протокола или ревизии")
        require(report["clock_hz"] in FREQUENCIES, "Частота вне списка библиотеки")
        w, h = integer(report["width"], 16, 2048), integer(report["height"], 8, 256)
        scan = integer(report["scan"], 1, h)
        blank = integer(report["blank"], 1, 4)
        refresh = number(report["refresh_hz"], 1, 100000)
        seconds = number(report["seconds"], 0, 1e8)
        errors = integer(report["display_errors"], 0, 2 ** 31 - 1)
        if report.get("pattern_ok") is not True or errors or seconds < 60:
            continue
        mic = False
        if "mic_blocks" in report:
            blocks = integer(report["mic_blocks"], 0, 2 ** 31 - 1)
            losses = integer(report["mic_errors"], 0, 2 ** 31 - 1)
            mic = blocks > 0 and losses == 0 and report.get("audio_ok") is True
        rows.append({"panel": report["panel"], "revision": report["revision"], "driver": report["driver"],
                     "width": w, "height": h, "scan": scan, "clock_hz": report["clock_hz"], "blank": blank,
                     "refresh_hz": refresh, "mic_pass": mic, "record": report["record"]})
    return rows


def hub_plan(args):
    dma = memory(args.width, args.height, args.bits, args.free, args.largest)
    pins = wf2(args.mic)
    blank = integer(args.blank, 1, 4)
    samples = load(args.runs) if args.runs else []
    rows = verified_rows(samples)
    matches = [row for row in rows if row["driver"] == args.driver and row["width"] == args.width
               and row["height"] == args.height and row["blank"] == blank and row["scan"] * 2 == args.height
               and row["panel"] == args.panel and row["revision"] == args.revision
               and (not args.mic or row["mic_pass"])]
    # Without actual evidence only report the library default, not an approved clock.
    clock = min((r["clock_hz"] for r in matches), default=None)
    if pins["shares"] or not dma["proposed_buffers"]:
        clock = None
    if args.svg:
        svg(args.svg, pins, blank)
    return {"wf2": pins, "driver": args.driver, "memory_estimate": dma,
            "assumed_scan_denominator": args.height // 2, "observed_clock_hz": clock,
            "library_default_hz": 8_000_000, "rows_from_reports": rows,
            "excluded_rows": len(samples) - len(rows), "blank_per_side": blank,
            "oe_preview": "." * (8 - blank) + "-" * blank + "|" + "-" * blank + "." * (8 - blank),
            "blank_fraction": 2 * blank / args.width,
            "camera": camera(args.refresh, args.fps) if args.refresh is not None else None}


def intervals(points, fps):
    """Statistics from physical RMT edge captures, one timestamp per completed frame."""
    require(isinstance(points, list) and len(points) >= 11, "Нужно не менее 11 меток времени")
    expected = 1e6 / number(fps, 1, 2000)
    ts = [number(t, 0, 2 ** 53) for t in points]
    periods = sorted(b - a for a, b in zip(ts, ts[1:]))
    require(periods[0] > 0, "Метки времени должны возрастать")
    n = len(periods)
    return {"frames": n, "avg_fps": 1e6 / statistics.mean(periods), "median_us": statistics.median(periods),
            "p95_us": periods[math.ceil(n * .95) - 1], "worst_us": periods[-1],
            "jitter_us": statistics.pstdev(periods),
            "over_1_5_periods": sum(delta > expected * 1.5 for delta in periods)}


def sag(series):
    """Analyse existing logs. Never initiate a voltage drop."""
    low = number(series["low_v"], .1, 60)
    high = number(series["recover_v"], .1, 60)
    require(low < high, "Проверьте пороги гистерезиса")
    timeout = number(series["timeout_ms"], 1, 3600000)
    records = []
    current = last = None
    stable = 0
    for row in series["samples"]:
        ms = number(row["ms"], 0, 2 ** 53)
        v = number(row["v"], 0, 100)
        boot = integer(row["boot"], 0, 2 ** 31)
        require(last is None or ms > last["ms"], "Метки стенда должны возрастать")
        if current is None and v < low:
            current = {"sag_ms": ms, "boot_before": last["boot"] if last else None, "min_v": v,
                       "restored_ms": None, "ready_ms": None, "recovered": False}
            records.append(current)
        if current is not None:
            current["min_v"] = min(current["min_v"], v)
            if last is not None and boot != last["boot"]:
                stable = 0
            current["reboot_seen"] = (None if current["boot_before"] is None else
                                       current.get("reboot_seen", False) or boot != current["boot_before"])
            if v < high:
                stable = 0
                current["restored_ms"] = None
            else:
                if current["restored_ms"] is None:
                    current["restored_ms"] = ms
                stable = stable + 1 if row.get("ready") is True and row.get("display_ok") is True else 0
                if stable >= 3:
                    current["ready_ms"] = ms
                    current["delay_ms"] = ms - current["restored_ms"]
                    current["recovered"] = current["delay_ms"] <= timeout
                    current = None
                    stable = 0
        last = row
    return records


def sleep_check(series):
    level = integer(series["on_level"], 0, 1)
    maximum = number(series["sleep_ma"], 0, 1000)
    states = []
    issues = []
    for n, row in enumerate(series["samples"], 1):
        sleeping = row["sleeping"]
        require(type(sleeping) is bool, "Ожидается логический признак сна")
        measured = number(row["ma"], 0, 1e7)
        signal = integer(row["logic"], 0, 1)
        if (signal == level) == sleeping or (sleeping and measured > maximum):
            issues.append(n)
        if not states or states[-1] != sleeping:
            states.append(sleeping)
    cycle = any(states[i:i+3] == [False, True, False] for i in range(len(states)))
    return {"full_cycle": cycle, "failed_samples": issues, "passed": cycle and not issues}


def analyze(doc):
    output = {}
    if "sag" in doc:
        output["sag"] = sag(doc["sag"])
    if "fet" in doc:
        output["fet"] = sleep_check(doc["fet"])
    if "rmt" in doc:
        pair = doc["rmt"]
        stats = {key: intervals(pair[key], pair["fps"]) for key in ("quiet_us", "wifi_us")}
        stats["extra_p95_us"] = stats["wifi_us"]["p95_us"] - stats["quiet_us"]["p95_us"]
        output["rmt"] = stats
    require(output, "Нужен раздел rmt, sag или fet")
    return output


def packed_font(glyphs):
    """FL5 format, sorted Unicode BMP key, height and five-bit row bytes."""
    output = bytearray(b"FL5" + struct.pack(">H", integer(len(glyphs), 1, 65535)))
    for key in sorted(glyphs):
        symbol = integer(ord(key), 0, 65535)
        shape = glyphs[key]
        require(len(shape) in (5, 7), "Высота знака 5 или 7")
        output.extend(struct.pack(">HB", symbol, len(shape)))
        output.extend(integer(v, 0, 31) for v in shape)
    return output


def font_budget(chars, save=None):
    # Only the bundled JS code is evaluated. The requested characters are data.
    source = (ROOT / "data/stage-font.js").read_text(encoding="utf-8")
    glyphs = json.loads(subprocess.check_output(["node", "-e", source +
                        "\nconsole.log(JSON.stringify(StageFont.glyphs))"], timeout=15))
    wanted = set(chars.upper())
    require(wanted and wanted <= glyphs.keys(), "Пустая строка или неизвестный знак StageFont")
    whole = packed_font(glyphs)
    subset = packed_font({c: glyphs[c] for c in wanted})
    if save is not None:
        with save.open("xb") as file:
            file.write(subset)
    return {"format": "FL5", "glyphs_full": len(glyphs), "glyphs_selected": len(wanted),
            "full_bytes": len(whole), "subset_bytes": len(subset), "saved_bytes": len(whole) - len(subset)}


def parser():
    root = argparse.ArgumentParser(description=__doc__)
    tasks = root.add_subparsers(dest="operation", required=True)
    tasks.add_parser("example", help="Вывести пример конфигурации из двух модулей")
    layout = tasks.add_parser("layout", help="Карта, ток линий, клип и физические выходы")
    layout.add_argument("config", type=Path)
    layout.add_argument("new_folder", type=Path)
    layout.add_argument("--clip", type=Path, help="Клип RGB332 или RGB565. По умолчанию радиальные волны")
    layout.add_argument("--frames", type=int, default=30)
    hub = tasks.add_parser("hub", help="Планирование HUB75 и карта сигналов HD-WF2")
    hub.add_argument("--width", type=int, default=64)
    hub.add_argument("--height", type=int, default=32)
    hub.add_argument("--bits", type=int, default=5)
    hub.add_argument("--free", type=int, required=True, help="Свободно DMA, байт")
    hub.add_argument("--largest", type=int, required=True, help="Крупнейший блок DMA, байт")
    hub.add_argument("--blank", type=int, default=2)
    hub.add_argument("--driver", choices=DRIVERS, default="SHIFTREG")
    hub.add_argument("--panel", help="Модель из журнала")
    hub.add_argument("--revision", help="Ревизия из журнала")
    hub.add_argument("--runs", type=Path, help="Список протоколов стенда")
    hub.add_argument("--mic", type=int, nargs=3, metavar=("BCLK", "WS", "DIN"))
    hub.add_argument("--svg", type=Path, help="Новый файл схемы сигналов")
    hub.add_argument("--refresh", type=float, help="Измеренная частота обновления экрана в Гц")
    hub.add_argument("--fps", type=float, default=25, help="Частота кадров видеокамеры")
    bench = tasks.add_parser("bench", help="Анализ записанных измерений")
    bench.add_argument("measurements", type=Path)
    font = tasks.add_parser("font", help="Сравнение размера шрифта Сцены и подмножества")
    font.add_argument("chars")
    font.add_argument("--save", type=Path)
    return root


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        if args.operation == "example":
            result = sample()
        elif args.operation == "layout":
            result = export_layout(load(args.config), args.new_folder, args.clip, args.frames)
        elif args.operation == "hub":
            result = hub_plan(args)
        elif args.operation == "bench":
            result = analyze(load(args.measurements))
        else:
            result = font_budget(args.chars, args.save)
        print(emit(result))
    except (ValueError, OSError, KeyError, TypeError, AttributeError, RecursionError, subprocess.SubprocessError) as exc:
        print("Ошибка проверки", exc, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
