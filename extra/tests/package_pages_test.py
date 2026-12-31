"""Check the complete static site against the original, unpacked FireLamp-USB kit."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from autoinstall import installer
import package_pages as pages


def verify(kit, site, revision):
    manifest = json.loads((site / 'images.json').read_bytes())
    assert manifest['revision'] == revision == (kit / 'REVISION.txt').read_text().strip()
    profiles = {key: getattr(installer, key) for key in (
        'PRO', 'CLASSIC', 'LITE', 'MINI', 'D1LITE', 'D1PRO', 'C3MINI', 'S2MINI')}
    files = {'images.json'}
    for name in pages.STATIC:
        assert (site / name).read_bytes() == (pages.ASSETS / name).read_bytes()
        files.add(name)
    for name in pages.ARTWORK:
        if (pages.ASSETS / name).exists():
            assert (site / name).read_bytes() == (pages.ASSETS / name).read_bytes()
            files.add(name)
    for _, name, digest in pages.BUNDLES.values():
        assert hashlib.sha256((site / name).read_bytes()).hexdigest() == digest
        files.add(name)
    for package, names in {**pages.NOTICES, 'spark-md5': ('LICENSE',)}.items():
        for name in names:
            files.add(f'licenses/{package}-{name}.txt')

    for item in manifest['images']:
        key = item['id']
        profile = profiles.pop(key)
        data = installer.load_image(profile, kit)
        digest = hashlib.sha256(data).hexdigest()
        assert item['file'] == f'images/{key.lower()}-{digest}.bin'
        assert (site / item['file']).read_bytes() == data
        assert item['sha256'] == digest and item['size'] == len(data)
        assert item['chip'] == profile.chip and item['mb'] == profile.capacity
        assert item['md5'] == hashlib.md5(data, usedforsecurity=False).hexdigest()
        files.add(item['file'])
    assert not profiles, f'Missing profiles: {profiles.keys()}'
    paths = list(site.rglob('*'))
    assert not any(path.is_symlink() for path in paths)
    actual = {path.relative_to(site).as_posix() for path in paths if path.is_file()}
    assert actual == files, f'Missing or unexpected public files: {actual ^ files}'
    print(f'Pages verified: 8 profiles, labels, ROM and download checksums, {len(files)} public files')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kit', type=Path)
    parser.add_argument('site', type=Path)
    parser.add_argument('--revision', required=True)
    args = parser.parse_args()
    verify(args.kit, args.site, args.revision)
