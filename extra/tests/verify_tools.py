"""Check declared host libraries before tests. No imports of device drivers."""
import ast
import importlib.util
from pathlib import Path
import sys

root=Path(__file__).resolve().parents[2]
packages={'serial':'pyserial','PIL':'Pillow','paho':'paho-mqtt','yaml':'PyYAML','littlefs':'littlefs-python'}
optional={'gpiozero','smbus2','serial','sounddevice','mss','vosk','colorama','zopfli','esptool'}
files=list((root/'extra').rglob('*.py'))
local={p.stem for p in files}|{p.parent.name for p in files}
manifest=set((root/'extra/requirements-host.txt').read_text().splitlines())
errors=set()
for path in files:
    tree=ast.parse(path.read_text(encoding='utf-8'),str(path))
    for n in ast.walk(tree):
        if isinstance(n,ast.Import):
            modules=[a.name for a in n.names]
        elif isinstance(n,ast.ImportFrom) and n.module and not n.level:
            modules=[n.module]
        else:
            continue
        for module in modules:
            name=module.split('.')[0]
            if name in sys.stdlib_module_names or name in local:
                continue
            if name in optional and path.parent.name!='tests':
                continue
            package=packages.get(name,name)
            if package not in manifest:
                errors.add(f'{path.name} imports {name}, declare {package} in extra/requirements-host.txt')
            elif importlib.util.find_spec(name) is None:
                errors.add(f'{path.name} imports missing {name}, install {package}')
if errors:
    sys.exit('\n'.join(sorted(errors)))
print('Verified static Python imports in',len(files),'scripts')
