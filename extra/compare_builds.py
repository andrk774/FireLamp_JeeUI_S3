#!/usr/bin/env python3
"""Compare two local release_check reports and optional FireLamp diagnostic snapshots."""
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import re
import statistics
import sys


BOARDS = {"esp32S3_16MiB": "FireLamp Pro", "esp32": "FireLamp ESP32", "esp32_lite": "FireLamp Lite"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    data = {}
    for key, value in pairs:
        require(key not in data, "Дублирующийся ключ JSON")
        data[key] = value
    return data


def read(path):
    require(path.stat().st_size <= 8 * 1024 * 1024, "Входной файл больше 8 МиБ")
    doc = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=unique)
    require(isinstance(doc, dict), "Требуется объект JSON")
    return doc


def size(n):
    require(type(n) is int and 0 <= n < 2 ** 40, "Некорректное число байтов")
    return n


def validate(report):
    require(report.get("env") in BOARDS, "Неизвестный профиль сборки")
    for key in ("application", "flash", "ota_free", "fs_free"):
        size(report[key])
    require(0 < report["application"] + report["ota_free"] <= report["flash"], "Неверная ёмкость OTA")
    require(isinstance(report["linked"], dict), "Ожидается таблица linked")
    for n in report["linked"].values():
        size(n)
    require(isinstance(report["modules"], list) and all(isinstance(m, str) for m in report["modules"]),
            "Ожидается массив modules")
    require(isinstance(report.get("dependencies", {}), dict), "Нужна таблица зависимостей")
    for field in ("layout_sha256", "app_sha256"):
        require(re.fullmatch("[0-9a-f]{64}", report[field]), "Некорректный SHA-256 в отчёте")


def number(n):
    require(type(n) in (int, float) and 0 <= n < 2 ** 53, "Некорректное измерение")
    return n


def effect(value):
    require(type(value) in (int, str) and re.fullmatch("[0-9]{1,6}", str(value)), "Неверный ID эффекта")
    return str(int(value))


def measured(values):
    require(isinstance(values, list) and values, "Пустая группа FPS")
    fps = sorted(number(v) for v in values)
    require(all(v == 0 or 1e-6 <= v <= 1e6 for v in fps), "Значение FPS вне диапазона")
    positive = sorted(1000 / v for v in fps if v > 0)
    return {"count": len(fps), "min": fps[0], "median": statistics.median(fps), "max": fps[-1],
            "zero": fps.count(0), "below15": sum(v < 15 for v in fps),
            "approx_p95_ms": round(positive[math.ceil(.95 * len(positive)) - 1], 3) if positive else None}


def capture(doc, report):
    """Only normalized measurements enter the diff, never names, telemetry logs or raw records."""
    require(doc.get("env", report["env"]) == report["env"], "Снимок от другой конфигурации")
    board = doc.get("board") or doc.get("profile")
    if board is not None:
        require(board == BOARDS[report["env"]], "Снимок от другой платы")
    ident = doc.get("app_sha256")
    if ident is not None:
        require(ident == report["app_sha256"], "Снимок относится к другому образу приложения")
    groups = defaultdict(list)
    reboot = 0
    gaps = []
    if "points" in doc:
        points = doc["points"]
        require(isinstance(points, list) and points, "Снимок центра пуст")
        previous = None
        for point in points:
            number(point["time"])
            number(point["uptime"])
            if previous is not None:
                require(point["time"] > previous["time"], "Время точек должно возрастать")
                gaps.append(point["time"] - previous["time"])
                reboot += int(point["uptime"] < previous["uptime"])
            groups[effect(point["id"])].append(point["fps"])
            previous = point
        source = "center"
        total = measured([v for group in groups.values() for v in group])
    else:
        source = "bench"
        require(report["env"] == "esp32S3_16MiB" or board is not None, "Ожидается отчёт bench для Pro")
        for key, values in doc.get("fps_by_effect", {}).items():
            k = effect(key)
            require(k not in groups, "Повтор группы эффекта")
            groups[k] = values
        if groups:
            total = measured([v for group in groups.values() for v in group])
            require(total["count"] == doc.get("samples", total["count"]), "Несогласованное число измерений")
        else:
            require(size(doc["samples"]) > 0, "Нет измерений")
            lo, mid, hi = [number(doc[k]) for k in ("fps_min", "fps_median", "fps_max")]
            require(lo <= mid <= hi, "Некорректные границы FPS")
            total = {"count": doc["samples"], "min": lo, "median": mid, "max": hi,
                     "zero": None, "below15": None, "approx_p95_ms": None}
        if doc.get("seconds"):
            gaps = [number(doc["seconds"]) * 1000 / total["count"]]
    dimensions = None
    if "width" in doc or "height" in doc:
        dimensions = [size(doc["width"]), size(doc["height"])]
        require(all(dimensions), "Некорректные размеры")
    return {"kind": source, "app_bound": ident is not None, "dimensions": dimensions,
            "board_known": board is not None or source == "bench",
            "reboots": reboot, "interval_ms": statistics.median(gaps) if gaps else None,
            "total": total, "effects": {k: measured(v) for k, v in groups.items()}}


def diff_fps(old, new, threshold):
    flags = []
    if old["dimensions"] and new["dimensions"]:
        require(old["dimensions"] == new["dimensions"], "Разные размеры матрицы")
    else:
        flags.append("проверьте одинаковую геометрию матриц")
    if not old["app_bound"] or not new["app_bound"]:
        flags.append("принадлежность снимка образу не подтверждена")
    if not old["board_known"] or not new["board_known"]:
        flags.append("нет профиля устройства")
    if old["reboots"] or new["reboots"]:
        flags.append("обнаружен перезапуск")
    if old["kind"] != new["kind"]:
        flags.append("разные источники измерений")
    a, b = old["interval_ms"], new["interval_ms"]
    if a and b and max(a, b) > min(a, b) * 1.25:
        flags.append("различается частота опроса")
    if set(old["effects"]) != set(new["effects"]):
        flags.append("разный набор эффектов")
    if not old["effects"] or not new["effects"]:
        flags.append("есть только общая статистика")
    rows = {}
    for key in sorted(set(old["effects"]) | set(new["effects"]), key=int):
        left, right = old["effects"].get(key), new["effects"].get(key)
        issues = []
        change = None
        if left is None or right is None:
            issues.append("нет пары")
        else:
            change = right["median"] - left["median"]
            if min(left["count"], right["count"]) < threshold:
                issues.append("мало точек")
            if left["zero"] or right["zero"]:
                issues.append("есть нулевые FPS")
            if old["reboots"] or new["reboots"]:
                issues.append("есть сброс")
        rows[key] = {"before": left, "after": right, "delta": change, "issues": issues}
    return {"effects": rows, "warnings": flags, "min_samples": threshold,
            "before": old["total"], "after": new["total"],
            "interval_ms": [a, b], "reboots": [old["reboots"], new["reboots"]]}


def source_changes(old,new):
    if 'source_text' not in old or 'source_text' not in new:
        return None
    before,after=old['source_text'],new['source_text']
    require(isinstance(before,dict) and isinstance(after,dict),"Нужна таблица source_text")
    rows=[]
    for name in sorted(set(before)|set(after)):
        left,right=size(before.get(name,0)),size(after.get(name,0))
        if left!=right:
            rows.append((name,left,right,right-left))
    return sorted(rows,key=lambda row:-abs(row[-1]))


def compare(old, new, before=None, after=None, min_samples=5):
    validate(old)
    validate(new)
    require(old["env"] == new["env"], "Разные профили сборки")
    require(type(min_samples) is int and min_samples >= 1, "Порог выборки должен быть положительным")
    require((before is None) == (after is None), "Нужна пара диагностических снимков")
    changed = {k: {"before": old.get(k), "after": new.get(k)}
               for k in ("flash", "layout_sha256", "core", "platform") if old.get(k) != new.get(k)}
    o, n = old.get("dependencies", {}), new.get("dependencies", {})
    dependencies = sorted(k for k in set(o) | set(n) if k not in o or k not in n or o[k] != n[k])
    linked = []
    for name in set(old["linked"]) | set(new["linked"]):
        a = old["linked"].get(name, 0)
        b = new["linked"].get(name, 0)
        if a != b:
            linked.append({"name": name, "before": a, "after": b, "delta": b - a})
    linked.sort(key=lambda row: (-abs(row["delta"]), row["name"]))
    sizes = {k: {"before": old[k], "after": new[k], "delta": new[k] - old[k]}
             for k in ("application", "ota_free", "fs_free")}
    old_modules, new_modules = set(old["modules"]), set(new["modules"])
    return {"env": old["env"], "sizes": sizes, "linked": linked, "source_changes":source_changes(old,new),
            "unattributed": sizes["application"]["delta"] - sum(x["delta"] for x in linked),
            "compatibility": {"changed": changed, "dependencies": dependencies,
                              "added": sorted(new_modules - old_modules), "removed": sorted(old_modules - new_modules)},
            "fps": None if before is None else diff_fps(capture(before, old), capture(after, new), min_samples)}


def label(value):
    # No HTML, link syntax, mentions, new lines or control characters from linker names in PRs.
    return re.sub(r"[^a-zA-Z0-9._+ /-]", "?", str(value))[:100]


def markdown(diff):
    lines = ["## FireLamp · " + label(diff["env"]), "", "| Объём, Б | Было | Стало | Δ |",
             "| --- | ---: | ---: | ---: |"]
    for name, title in [("application", "Приложение"), ("ota_free", "Запас OTA"), ("fs_free", "Свободно LittleFS")]:
        row = diff["sizes"][name]
        lines.append(f'| {title} | {row["before"]} | {row["after"]} | {row["delta"]:+} |')
    if diff.get("source_changes") is not None:
        lines += ["","### Код по модулям проекта","",
            "Оценка по первой строке функций ELF после LTO. Встроенные вызовы относятся к вызывающей функции. Данные, выравнивание и символы без строк исключены.",
            "","| Модуль | Было, Б | Стало, Б | Δ, Б |","| --- | ---: | ---: | ---: |"]
        for name,a,b,delta in diff["source_changes"]:
            lines.append(f'| `{label(name)}` | {a} | {b} | {delta:+} |')
        if not diff["source_changes"]:
            lines.append('| Изменений нет | — | — | 0 |')
    lines += ["", "### Объекты и архивы компоновщика", "",
              "| Модуль | Было, Б | Стало, Б | Δ, Б |", "| --- | ---: | ---: | ---: |"]
    for row in diff["linked"]:
        lines.append(f'| `{label(row["name"])}` | {row["before"]} | {row["after"]} | {row["delta"]:+} |')
    lines += [f'| Вне учтённых секций и выравнивание | — | — | {diff["unattributed"]:+} |', "",
              "### Совместимость", ""]
    comp = diff["compatibility"]
    if not any(comp.values()):
        lines.append("Состав функций, зависимости и разметка по отчётам совпадают.")
    for key, pair in comp["changed"].items():
        width = 12 if key == "layout_sha256" else 50
        previous, current = (label(pair[k])[:width] for k in ("before", "after"))
        lines.append(f"- `{key}` · `{previous}` → `{current}`")
    for name, title in (("added", "Добавлены функции"),
                        ("removed", "Исключены функции"), ("dependencies", "Изменились зависимости")):
        if comp[name]:
            lines.append("- " + title + " — " + ", ".join("`" + label(k) + "`" for k in comp[name]))
    if {"flash", "layout_sha256"} & comp["changed"].keys():
        lines.append("- **Изменилась память или разметка. До OTA проверьте совместимость разделов.**")
    lines += ["", "### Частота кадров", ""]
    fps = diff["fps"]
    if not fps:
        lines.append("Нет пары диагностических снимков. Влияние на FPS не оценивалось.")
        return "\n".join(lines) + "\n"
    lines.append(f'Общая медиана FPS {fps["before"]["median"]:g} → {fps["after"]["median"]:g}. '
                 f'Точек {fps["before"]["count"]} → {fps["after"]["count"]}.')
    lines.extend("- " + text for text in fps["warnings"])
    if fps["effects"]:
        lines += ["", "| Эффект | Точек | Медиана FPS | Δ FPS | Ниже 15 | P95, мс ≈ | Проверка |",
                  "| --- | ---: | ---: | ---: | ---: | ---: | --- |"]
        for key, row in fps["effects"].items():
            def pair(field):
                return " → ".join("—" if not point or point[field] is None else f"{point[field]:g}"
                                  for point in (row["before"], row["after"]))
            delta = "—" if row["delta"] is None else f'{row["delta"]:+g}'
            issues = ", ".join(row["issues"]) or "—"
            lines.append(f'| {key} | {pair("count")} | {pair("median")} | {delta} | {pair("below15")} | '
                         f'{pair("approx_p95_ms")} | {issues} |')
        lines.extend(["", f'Порог выборки {fps["min_samples"]} на эффект. P95 оценён по 1000/FPS для положительных значений.'])
    lines += ["", "Разность медиан не доказывает причинную связь с оптимизацией размера."]
    return "\n".join(lines) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("old", type=Path)
    ap.add_argument("new", type=Path)
    ap.add_argument("--before", type=Path)
    ap.add_argument("--after", type=Path)
    ap.add_argument("--min-samples", type=int, default=5)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--json", type=Path)
    args = ap.parse_args(argv)
    try:
        outputs = [p.resolve() for p in (args.out, args.json) if p]
        inputs = [p.resolve() for p in (args.old, args.new, args.before, args.after) if p]
        require(not set(inputs).intersection(outputs) and len(set(outputs)) == len(outputs), "Совпадают пути файлов")
        diff = compare(read(args.old), read(args.new), read(args.before) if args.before else None,
                       read(args.after) if args.after else None, args.min_samples)
        report = markdown(diff)
        if args.out:
            args.out.write_text(report, encoding="utf-8")
        else:
            print(report, end="")
        if args.json:
            args.json.write_text(json.dumps(diff, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    except (ValueError, OSError, KeyError, TypeError, AttributeError, RecursionError, OverflowError) as exc:
        print("Ошибка сравнения", exc, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
