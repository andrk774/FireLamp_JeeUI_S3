"""Run without hardware: python3 extra/tests/run_host_tests.py (requires g++)."""
from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parents[2]
tests = root / "extra/tests"
build = root / ".pio/host-regression"
build.mkdir(parents=True, exist_ok=True)


def run(name, sources, *flags):
    binary = build / name
    subprocess.run(["g++", "-std=c++17", "-Wall", "-Wextra", *flags,
                    *map(str, sources), "-o", str(binary)], check=True)
    subprocess.run([str(binary)], check=True)


run("https_test", [tests / "https_test.cpp", root / "src/https_client.cpp"],
    "-DLAMP_FEATURE_TELEGRAM", "-I" + str(tests / "stubs"), "-I" + str(root / "src"))


def method(file, signature):
    # Compile the production methods with small peripheral stubs, not copies of their logic.
    source = (root / file).read_text(encoding="utf-8")
    start = source.index(signature)
    brace = source.index("{", start)
    depth = 1
    end = brace + 1
    while depth:
        depth += (source[end] == "{") - (source[end] == "}")
        end += 1
    return source[start:end]


template = (tests / "state_test.cpp.in").read_text(encoding="utf-8")
methods = "\n".join([
    method("src/lamp.cpp", "void Lamp::setBrightness("),
    method("src/modules/realtime/realtime.cpp", "void RealtimeReceiver::_put_pixels("),
    method("src/modules/telegram/telegram.cpp", "void TelegramBot::start("),
    method("src/modules/telegram/telegram.cpp", "void TelegramBot::stop("),
    method("src/modules/telegram/telegram.cpp", "bool TelegramBot::Worker::poll("),
    method("src/modules/ghupdate/ghupdate.cpp", "void GitHubUpdater::start("),
    method("src/modules/ghupdate/ghupdate.cpp", "void GitHubUpdater::stop("),
    method("src/modules/ghupdate/ghupdate.cpp", "void GitHubUpdater::load_cfg("),
])
source = build / "state_test.cpp"
source.write_text(template.replace("// PRODUCTION_METHODS", methods), encoding="utf-8")
run("state_test", [source], "-I" + str(root / ".pio/libdeps/esp32/ArduinoJson/src"))


# Effects run with stubbed FastLED/LedFB under sanitizers. Sources are copied, so that the stub header is picked instead of src/effectworker.h
effects = build / "effects"
effects.mkdir(exist_ok=True)
for name in ("effects_extra.h", "effects_extra.cpp"):
    shutil.copy(root / "src" / name, effects / name)
shutil.copy(tests / "stubs/effects_host/effectworker.h", effects / "effectworker.h")
run("effects_test", [tests / "effects_test.cpp", effects / "effects_extra.cpp"], "-O1", "-g",
    "-fsanitize=address,undefined", "-fno-sanitize-recover=all", "-I" + str(effects))
