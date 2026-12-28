"""Check effective compiler flags after pio run -e ENV -t compiledb."""
import json
import shlex
import sys
from pathlib import Path


def check(database):
    standards = {"firmware": set(), "LedFB": set()}
    for row in database:
        src = row["file"].replace("\\", "/")
        if not src.endswith(".cpp"):
            continue
        if "/LedFB/ledfb/" in "/" + src:
            target = "LedFB"
        elif src.startswith("src/") or src.endswith("/src/display.cpp"):
            target = "firmware"
        else:
            continue
        args = row.get("arguments") or shlex.split(row["command"])
        # GCC uses the last -std argument.
        flags = [a for a in args if a.startswith("-std=")]
        standards[target].add(flags[-1] if flags else "compiler default")
    if len(standards["firmware"]) != 1 or standards["firmware"] != standards["LedFB"]:
        raise SystemExit(f"Inconsistent C++ mode for LedFB_GFX: {standards}")
    print("LedFB and firmware use", next(iter(standards["LedFB"])))


if __name__ == "__main__":
    path = Path(sys.argv[1] if len(sys.argv) > 1 else "compile_commands.json")
    check(json.loads(path.read_text(encoding="utf-8")))
