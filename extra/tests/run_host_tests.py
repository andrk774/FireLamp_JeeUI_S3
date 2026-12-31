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
    subprocess.run(["g++", "-std=c++17", "-Wall", "-Wextra", "-Werror", *flags,
                    *map(str, sources), "-o", str(binary)], check=True)
    subprocess.run([str(binary)], check=True)


run("https_test", [tests / "https_test.cpp", root / "src/https_client.cpp"],
    "-DLAMP_FEATURE_TELEGRAM", "-I" + str(tests / "stubs"), "-I" + str(root / "src"))


run("clock_test", [tests/"clock_test.cpp"])
run("clock_policy", [tests/"clock_policy.cpp"])
run("row_clip", [tests/"row_clip.cpp"], "-I"+str(tests/"pro_stubs"))
run("ir_frames", [tests / "ir_frames.cpp"])
source = tests / "state_test.cpp"
deps = root / ".pio/libdeps"
arduino_json = next((deps / env / "ArduinoJson/src" for env in ("esp32S3_16MiB", "esp32")
                     if (deps / env / "ArduinoJson/src/ArduinoJson.h").is_file()), None)
if not arduino_json:
    raise SystemExit("Install dependencies with pio pkg install -e esp32S3_16MiB")
run("state_test", [source], "-I" + str(arduino_json))
run("restore_test", [tests / "restore_test.cpp"], "-I" + str(arduino_json))
run("studio_api_test", [tests / "studio_api_test.cpp"], "-I" + str(arduino_json), "-I" + str(tests / "pro_stubs"))


# Effects run with stubbed FastLED/LedFB under sanitizers. Sources are copied, so that the stub header is picked instead of src/effectworker.h
effects = build / "effects"
effects.mkdir(exist_ok=True)
for name in ("effects_extra.h", "effects_extra.cpp"):
    shutil.copy(root / "src" / name, effects / name)
shutil.copy(tests / "stubs/effects_host/effectworker.h", effects / "effectworker.h")
run("effects_test", [tests / "effects_test.cpp", effects / "effects_extra.cpp"], "-O1", "-g",
    "-fsanitize=address,undefined,float-divide-by-zero,float-cast-overflow", "-fno-sanitize-recover=all", "-I" + str(effects),
    "-I" + str(root / "src"))
run("plus_test", [tests / "plus_test.cpp"])
run("frame_stats", [tests / "frame_stats.cpp"])
run("access_logic", [tests / "access_logic.cpp"])
run("bridge_wled_test", [tests / "bridge_wled_test.cpp"], "-I"+str(arduino_json), "-I"+str(tests / "pro_stubs"), "-I"+str(root / "src"))

run("gear_test", [tests / "gear_test.cpp"], "-O1", "-g", "-fsanitize=address,undefined", "-fno-sanitize-recover=all")
run("preset_test", [tests / "preset_test.cpp"], "-I" + str(arduino_json))
run("bench_test", [tests / "bench_test.cpp"], "-O1", "-g", "-fsanitize=address,undefined", "-fno-sanitize-recover=all")
run("bridge_test", [tests / "bridge_test.cpp"], "-I" + str(root / "src"))

run("text_encoding", [tests / "text_encoding.cpp"])
