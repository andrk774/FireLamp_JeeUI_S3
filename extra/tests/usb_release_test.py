"""Verify the actual packaged USB planner with private test data and no hardware."""
from pathlib import Path
import argparse
import json
import sys
from tempfile import TemporaryDirectory


def transfer(kit, profile, folder):
    import preserve as usb
    factory = (kit/profile/'factory.bin').read_bytes()
    manifest = json.loads((kit/'usb/images.json').read_text())
    pos = len(factory)-(kit/profile/'littlefs.bin').stat().st_size
    fs = usb.mount(factory[pos:])
    with fs.open('/personal.json', 'wb') as stream:
        stream.write(b'{"favorite":7}')
    with fs.open('/pro.html', 'wb') as stream:
        stream.write(b'old UI')
    with fs.open('/ui-version.txt', 'wb') as stream:
        stream.write(b'9\n')
    fs.unmount()
    original = bytearray(factory[:pos]) + fs.context.buffer
    original[0x9000:0xe000] = b'X'*0x5000
    assert usb.next_slot(original)[:2] == (1, 0xf000)
    slot = (pos-65536)//2
    for index in (1,0):
        before = bytes(original)
        meta, payload = usb.plan(kit, profile, before, usb.flash_sum(before), folder)
        assert (folder/meta['backup']).read_bytes() == before
        files = meta['files']
        expected = [65536+index*slot] + ([pos] if index else []) + [0xe000+index*4096]
        assert [item['address'] for item in files] == expected
        for item in files:
            start, length = item['address'], item['length']
            data, payload = payload[:length], payload[length:]
            assert len(data) == length and usb.sha(data) == item['sha256']
            assert usb.flash_sum(data) == item['md5']
            if len(data) == 32:
                assert usb.next_slot(original)[0] == index  # still on the old program
                original[start:start+4096] = b'\xff'*4096
            original[start:start+length] = data
        assert not payload and usb.next_slot(original)[0] == 1-index
        assert original[:0xe000] == before[:0xe000]
        prev = 65536+(1-index)*slot
        assert original[prev:prev+slot] == before[prev:prev+slot]
        assert original[expected[0]:expected[0]+files[0]['length']] == (kit/profile/'firmware.bin').read_bytes()
        merged = usb.mount(original[pos:])
        assert merged.fs_stat().disk_version == 0x20000
        hashes = usb.files(merged)
        merged.unmount()
        assert hashes['/personal.json'] == usb.sha(b'{"favorite":7}')
        assert all(hashes['/'+k] == v for k,v in manifest['ui'].items())

    def reject(raw, target=profile, checksum=None):
        try:
            usb.plan(kit,target,raw,checksum or usb.flash_sum(raw),folder)
        except usb.Unsupported:
            return
        raise AssertionError('unsafe flash plan')
    reject(factory, checksum='0'*32)
    reject(factory[:-1])
    reject(factory, 'esp32_lite' if profile=='esp32' else 'esp32')
    for offset in (0x8000,0xe01c,0x10000):
        broken = bytearray(factory)
        broken[offset] ^= 1
        reject(bytes(broken))
    fs = usb.mount(factory[pos:])
    fs.mkdir('/panelA')
    fs.unmount()
    reject(factory[:pos]+bytes(fs.context.buffer))
    print(profile, 'two upgrades, backup, user settings, slot order and failure cases passed')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('kit', type=Path)
    kit = cli.parse_args().kit.resolve()
    sys.path.insert(0, str(kit/'usb'))
    with TemporaryDirectory() as folder:
        for profile in ('esp32','esp32_lite','esp32S3_16MiB'):
            transfer(kit,profile,Path(folder))
