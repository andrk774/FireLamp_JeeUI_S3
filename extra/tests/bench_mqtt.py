"""Compile all of mqtt_ha.cpp against a fake broker, scheduler and event handlers."""
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]
deps = root / '.pio/libdeps'
headers = next((deps / env / 'ArduinoJson/src' for env in ('esp32S3_16MiB', 'esp32')
                if (deps / env / 'ArduinoJson/src/ArduinoJson.h').is_file()), None)
if headers is None:
    raise SystemExit('ArduinoJson required, install the normal PlatformIO project dependencies first')

stubs = Path(__file__).with_suffix('.cpp.in').read_text(encoding='utf-8')
module = (root / 'src/mqtt_ha.cpp').read_text(encoding='utf-8')
for name in ('main.h', 'mqtt_ha.hpp', 'lamp.h', 'bridge_device.hpp', 'log.h',
             'espasyncbutton.hpp', 'components.hpp', 'modules/mod_textq.hpp'):
    module = module.replace('#include "' + name + '"', '')
with tempfile.TemporaryDirectory() as temp:
    target = Path(temp) / 'mqtt-test'
    subprocess.run(['g++', '-std=c++17', '-Wall', '-Wextra', '-Wno-unused-parameter', '-O1',
                    '-I' + str(headers), '-I' + str(root / 'src'), '-x', 'c++', '-', '-o', target],
                   input=stubs.replace('// PRODUCTION_MODULE', module), text=True, check=True)
    subprocess.run([target], check=True)
