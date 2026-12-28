"""Exercise the real /api/gear routes with ArduinoJson and in-memory fixtures."""
from pathlib import Path
import subprocess
import tempfile

tests = Path(__file__).resolve().parent
root = tests.parents[1]
deps = root / '.pio/libdeps'
headers = next((deps / env / 'ArduinoJson/src' for env in ('esp32S3_16MiB', 'esp32')
                if (deps / env / 'ArduinoJson/src/ArduinoJson.h').is_file()), None)
if headers is None:
    raise SystemExit('Install the normal PlatformIO project dependencies first')
with tempfile.TemporaryDirectory() as tmp:
    dest = Path(tmp) / 'gear-api'
    (Path(tmp) / 'AsyncJson.h').touch()
    subprocess.run(['g++', '-std=c++17', '-Wall', '-Wextra', '-I' + str(headers), '-I' + tmp,
                    '-I' + str(tests / 'pro_stubs'), '-I' + str(root / 'src'), '-x', 'c++',
                    tests / 'gear_api.cpp.in', '-o', dest], check=True)
    subprocess.run([dest], check=True)
