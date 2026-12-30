"""Build the offline FireLamp USB wizard in an existing, unpacked firmware kit."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

from offline_kit import PROFILES, verify

HERE = Path(__file__).resolve().parent
BUNDLE_SHA256 = 'a2bc5bcbb3811e48781de165f2267f9c9c51e63fac7e8866765745e8a197cec0'
NOTICES = {
    'esptool-js': ('LICENSE',), 'pako': ('LICENSE',), 'atob-lite': ('LICENSE.md',),
    'tslib': ('LICENSE.txt', 'CopyrightNotice.txt'),
}
LABELS = {'esp32S3_16MiB': b'FireLamp Pro', 'esp32': b'FireLamp ESP32', 'esp32_lite': b'FireLamp Lite'}


def build(kit, modules):
    vendor = modules / 'esptool-js'
    if json.loads((vendor / 'package.json').read_text())['version'] != '0.5.7':
        raise ValueError('Install esptool-js@0.5.7')
    if hashlib.sha256((vendor / 'bundle.js').read_bytes()).hexdigest() != BUNDLE_SHA256:
        raise ValueError('Unexpected esptool-js browser bundle')
    revision = int((kit / 'ui/ui-version.txt').read_text())
    manifest = {'revision': revision, 'firmware': {}, 'flashMD5': {}, 'ui': {}}
    for profile in PROFILES:
        verified = verify(kit, profile)
        report = json.loads((kit / profile / 'report.json').read_text())
        if report['source']['images'] != verified['images']:
            raise ValueError('Image differs from build report for ' + profile)
        app = (kit / profile / 'firmware.bin').read_bytes()
        factory = (kit / profile / 'factory.bin').read_bytes()
        expected_chip = 9 if profile == 'esp32S3_16MiB' else 0
        if (app[0] != 0xe9 or int.from_bytes(app[12:14], 'little') != expected_chip
                or LABELS[profile] + b'\0' not in app or len(app) % 4):
            raise ValueError('Firmware does not match ' + profile)
        manifest[profile] = verified['images']['factory.bin']
        # esptool-js uses the ROM/stub MD5 checksum to verify each flash write.
        manifest['flashMD5'][profile] = hashlib.md5(factory, usedforsecurity=False).hexdigest()
        manifest['firmware'][profile] = len(app)
        manifest['ui'] = {item['name']: item['sha256'] for item in verified['ui'].values()}
    dest = kit / 'usb'
    dest.mkdir(exist_ok=True)
    for name in ('start.py', 'preserve.py', 'usb.js', 'index.html', 'README.md'):
        shutil.copyfile(HERE / 'usb' / name, dest / name)
    shutil.copyfile(vendor / 'bundle.js', dest / 'bundle.js')
    licenses = dest / 'licenses'
    licenses.mkdir(exist_ok=True)
    for name, notices in NOTICES.items():
        for notice in notices:
            shutil.copyfile(modules / name / notice, licenses / (name + '-' + notice + '.txt'))
    (dest / 'images.json').write_text(json.dumps(manifest, indent=2, sort_keys=True) + '\n')
    print(f'USB wizard prepared in {dest}. Include usb/ when generating the kit checksums.')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('kit', type=Path, help='Folder with ui/ and the three firmware profiles')
    cli.add_argument('--node-modules', type=Path, default=Path('node_modules'))
    args = cli.parse_args()
    build(args.kit, args.node_modules)
