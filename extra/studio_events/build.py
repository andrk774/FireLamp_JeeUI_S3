"""Embed the signal replay engine into the standalone, offline Studio page."""
import argparse
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAGE = HERE.parents[1] / "doc/balcony/FireLamp-Studio.html"
START = "// BEGIN STUDIO EVENTS\n"
END = "// END STUDIO EVENTS"


def render(page):
    if page.count(START) != 1 or page.count(END) != 1:
        raise ValueError("Missing or repeated Studio marker")
    before, after = page.split(START)
    _, after = after.split(END)
    core = (HERE / "core.js").read_text(encoding="utf-8")
    core += "\n" + (HERE / "gallery.js").read_text(encoding="utf-8")
    models = "\n".join((HERE / f"models{i}.js").read_text(encoding="utf-8") for i in range(3))
    if core.count("// @models") != 1 or "</script" in (core + models).lower():
        raise ValueError("Invalid inline script")
    return before + START + core.replace("// @models", models) + END + after


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    original = PAGE.read_text(encoding="utf-8")
    result = render(original)
    if args.check:
        if original != result:
            raise SystemExit("Run python extra/studio_events/build.py to refresh the offline copy")
    else:
        PAGE.write_text(result, encoding="utf-8")
