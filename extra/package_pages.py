"""Stage the public browser installer from one verified FireLamp-USB artifact."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import tempfile

from autoinstall import installer
from package_usb import BUNDLE_SHA256, LABELS, NOTICES

ASSETS = Path(__file__).resolve().parent / 'pages'
STATIC = ('index.html', 'style.css', 'app.js', 'flasher.js')
ARTWORK = ('icon.svg', 'lamp.svg')
PROFILES = {
    'PRO': installer.PRO, 'CLASSIC': installer.CLASSIC, 'LITE': installer.LITE,
    'MINI': installer.MINI, 'D1LITE': installer.D1LITE, 'D1PRO': installer.D1PRO,
    'C3MINI': installer.C3MINI, 'S2MINI': installer.S2MINI,
}
BUNDLES = {
    'esptool-js': ('0.5.7', 'bundle.js', BUNDLE_SHA256),
    'spark-md5': ('3.0.2', 'spark-md5.min.js',
                  'd80e84c820cc5587a0ba3c8a20652099ea3fa7fc43944e812e56d449c1d9f1c9'),
}


def read_asset(path):
    if path.is_symlink() or not path.is_file() or not path.stat().st_size:
        raise ValueError(f'Expected a non-empty regular file: {path}')
    return path.read_bytes()


def copy_browser_files(site, modules):
    for name in STATIC:
        (site / name).write_bytes(read_asset(ASSETS / name))
    for name in ARTWORK:
        if (ASSETS / name).exists():
            (site / name).write_bytes(read_asset(ASSETS / name))
    for package, (version, name, digest) in BUNDLES.items():
        package_dir = modules / package
        metadata = json.loads(read_asset(package_dir / 'package.json'))
        data = read_asset(package_dir / name)
        if metadata['version'] != version or hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'Expected the pinned browser bundle from {package}@{version}')
        (site / name).write_bytes(data)
    licenses = site / 'licenses'
    licenses.mkdir()
    for package, names in {**NOTICES, 'spark-md5': ('LICENSE',)}.items():
        for name in names:
            (licenses / f'{package}-{name}.txt').write_bytes(read_asset(modules / package / name))


def stage_image(kit, site, key, profile):
    # Validates SHA256SUMS, ESP chip ID, size, boot headers and flash layout.
    data = installer.load_image(profile, kit)
    # The two ESP32 4 MiB profiles have identical partition tables. Verify the
    # firmware label within the first app partition to catch swapped files.
    if profile.chip == 'ESP32':
        target = 'esp32_lite' if profile == installer.LITE else 'esp32'
        if data.find(LABELS[target] + b'\0', 0x10000, 0x1a0000) < 0:
            raise ValueError(f'Wrong ESP32 application for {key}')
    digest = hashlib.sha256(data).hexdigest()
    name = f'images/{key.lower()}-{digest}.bin'
    (site / name).write_bytes(data)
    return {
        'id': key, 'chip': profile.chip, 'mb': profile.capacity,
        'size': len(data), 'file': name, 'sha256': digest,
        # ESP ROM/stub verification after transfer.
        'md5': hashlib.md5(data, usedforsecurity=False).hexdigest(),
    }


def build(kit, output, modules, revision):
    if output.exists() or output.is_symlink():
        raise FileExistsError('Select a new output directory')
    marker = read_asset(kit / 'REVISION.txt')
    checksums = read_asset(kit / 'SHA256SUMS').decode('ascii').splitlines()
    if (not re.fullmatch('[0-9a-f]{40}', revision)
            or marker.decode('ascii').strip() != revision
            or checksums.count(hashlib.sha256(marker).hexdigest() + '  REVISION.txt') != 1):
        raise ValueError('USB artifact does not match the expected firmware revision')

    # Only allowlisted public files go into a fresh site. Never publish the
    # checkout, a user's flash backups or unrelated workflow artifacts.
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        site = Path(temp)
        copy_browser_files(site, modules)
        (site / 'images').mkdir()
        images = [stage_image(kit, site, key, profile) for key, profile in PROFILES.items()]
        manifest = {'revision': revision, 'images': images}
        (site / 'images.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        site.rename(output)
    print(f'FireLamp Pages: {len(images)} verified images from {revision}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kit', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--node-modules', type=Path, default=Path('node_modules'))
    parser.add_argument('--revision', required=True)
    args = parser.parse_args()
    build(args.kit, args.output, args.node_modules, args.revision)
