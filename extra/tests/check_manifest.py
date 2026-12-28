"""Verify the actual enabled effect list against the UI controls."""
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parents[2]


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key {key}")
        result[key] = value
    return result


def check():
    source = (root / "src/effects_types.h").read_text(encoding="utf-8")
    labels = dict(re.findall(r'const char\* T_(\w+)\s*=\s*"([^"]+)"', source))
    registered = source.split("fw_effects_index = {", 2)[-1].split("};", 1)[0]
    ids = re.findall(r"effect_t::(\w+)", registered)
    names = [labels[i] for i in ids]
    controls = json.loads((root / "data/eff/controls.json").read_text(encoding="utf-8"),
                          object_pairs_hook=unique)
    print("Service entry: empty. Missing:", sorted(set(names)-controls.keys()),
          "Unknown:", sorted(controls.keys()-set(names)))
    if len(set(names)) != len(names) or set(names) != controls.keys():
        raise ValueError("Effect index does not match UI")
    for name, item in controls.items():
        labels = [entry["label"] for entry in item["ctrls"]]
        if len(set(labels)) != len(labels) or (not labels and name != "empty"):
            raise ValueError(f"Empty or duplicate controls in {name}")
    print(len(names), "manifest keys including empty and optional spectrum")


if __name__ == "__main__":
    check()
