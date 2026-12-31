"""Assemble a new-install USB kit from the build artifacts without changing them."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from littlefs import LittleFS
from autoinstall import installer
import release_check

# The three full-size firmware profiles read /display.json through LEDDisplay::_start_rmt.
# GPIO18 is used in both the WROOM and S3 wiring guides. GRB is selector 2.
DISPLAY = {"dtype": 0, "ws2812": {
    "mx_gpio": 18, "col_order": 2, "width": 16, "height": 1,
    "wcnt": 1, "hcnt": 1, "CLmt": 300,
}}
PROFILES = ((installer.PRO, "esp32S3_16MiB", "esp32s3"),
            (installer.CLASSIC, "esp32", "esp32"),
            (installer.LITE, "esp32_lite", "esp32_lite"))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def mount(image):
    fs = LittleFS(block_count=len(image) // 4096, block_size=4096, read_size=256,
                  prog_size=256, cache_size=256, mount=False)
    fs.context.buffer[:] = image
    fs.mount()
    return fs


def preset(image):
    fs = mount(image)
    try:
        if 'display.json' in fs.listdir('/'):
            raise ValueError("Refusing to override an existing display configuration")
        with fs.open('/display.json', 'wb') as stream:
            stream.write(json.dumps(DISPLAY, separators=(',', ':')).encode())
    finally:
        fs.unmount()
    modified = bytes(fs.context.buffer)
    check = mount(modified)
    try:
        with check.open('/display.json', 'rb') as stream:
            if json.load(stream) != DISPLAY:
                raise ValueError('Display configuration readback failed')
    finally:
        check.unmount()
    return modified


def prepare_esp32(inputs, profile, env, suffix, revision):
    report = json.loads((inputs / f'report-{suffix}.json').read_text())
    source = report['source']
    if report['env'] != env or source['base_revision'] != revision or source['changed'] is not False:
        raise ValueError(f'Wrong source revision or profile for {env}')
    image = (inputs / profile.filename).read_bytes()
    installer.check_layout(profile, image)
    if sha(image) != source['images']['factory.bin']:
        raise ValueError(f'Wrong factory checksum for {env}')
    csv = release_check.ROOT / 'extra' / (release_check.TARGETS[env][3] + '.csv')
    spans = release_check.table(csv.read_text().splitlines(), image[0x8000:0x9000], len(image))
    at, size = spans['spiffs']
    fs = image[at:at + size]
    if sha(fs) != source['images']['littlefs.bin']:
        raise ValueError(f'Wrong LittleFS checksum for {env}')
    modified = preset(fs)
    if len(modified) != size:
        raise ValueError('Partition size changed')
    with tempfile.TemporaryDirectory() as temp:
        staged = Path(temp) / 'littlefs.bin'
        staged.write_bytes(modified)
        free = release_check.filesystem(staged)
        print(env, 'verified display settings and web UI, free LittleFS bytes', free)
    return image[:at] + modified + image[at + size:]


def prepare_mini(inputs, profile, revision):
    # Mini includes its web UI in the application on both ESP8266 and ESP32.
    suffix = installer.MINI_TARGETS[profile]
    image = (inputs / profile.filename).read_bytes()
    meta = json.loads((inputs / f'report-{suffix}.json').read_text())
    if meta != {'revision': revision, 'sha256': sha(image)}:
        raise ValueError(f'Wrong {suffix} revision or checksum')
    installer.check_layout(profile, image)
    return image


def build(inputs, output, revision):
    if output.exists():
        raise FileExistsError('Select a new output directory')
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        folder = Path(tmp)
        for name in ('installer.py', 'requirements.txt', 'start.cmd', 'README.md', 'FireLamp-USB-RU.pdf'):
            shutil.copyfile(installer.ROOT / name, folder / name)
        for profile, env, suffix in PROFILES:
            (folder / profile.filename).write_bytes(prepare_esp32(inputs, profile, env, suffix, revision))
        for profile in installer.MINI_TARGETS:
            (folder / profile.filename).write_bytes(prepare_mini(inputs, profile, revision))
        (folder / 'REVISION.txt').write_text(revision + '\n')
        checksums = ''.join(f'{sha(path.read_bytes())}  {path.name}\n' for path in sorted(folder.iterdir()))
        (folder / 'SHA256SUMS').write_text(checksums, encoding='ascii')
        for profile in (*installer.DEFAULTS, installer.CLASSIC):
            installer.load_image(profile, folder)
        folder.rename(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('revision')
    args = parser.parse_args()
    build(args.inputs, args.output, args.revision)
