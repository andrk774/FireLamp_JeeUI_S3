"""Validate installer packaging without touching a serial port."""
import json
from pathlib import Path
from struct import pack_into
import sys
import tempfile
import unittest

from littlefs import LittleFS
import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'extra'))
import build_autoinstall as pack


class InstallerTest(unittest.TestCase):
    def test_mini_reports_require_matching_source_image_and_profile(self):
        expected = {
            "mini8266": "firmware-mini8266.bin",
            "d1mini-lite": "firmware-d1mini-lite.bin",
            "d1mini-pro": "firmware-d1mini-pro.bin",
            "c3mini": "factory-c3mini.bin",
            "s2mini": "factory-s2mini.bin",
        }
        self.assertEqual({suffix: profile.filename for profile, suffix in pack.installer.MINI_TARGETS.items()},
                         expected)
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory)
            image = bytearray(0x2000)
            image[:4] = image[0x1000:0x1004] = b"\xe9\x02\x03\x20"
            pack_into("<I", image, 0x1010, len(image))
            target = pack.installer.D1LITE
            payload = src / target.filename
            report = src / "report-d1mini-lite.json"
            payload.write_bytes(image)
            report.write_text(json.dumps({'sha256': pack.sha(image), 'revision': 'abc'}))
            self.assertEqual(pack.prepare_mini(src, target, 'abc'), image)
            with self.assertRaisesRegex(ValueError, 'revision'):
                pack.prepare_mini(src, target, 'different')
            image[2] = 2
            payload.write_bytes(image)
            with self.assertRaisesRegex(ValueError, 'checksum'):
                pack.prepare_mini(src, target, 'abc')
            report.write_text(json.dumps({'sha256': pack.sha(image), 'revision': 'abc'}))
            with self.assertRaisesRegex(ValueError, 'D1LITE'):
                pack.prepare_mini(src, target, 'abc')

    def test_seed_and_preserve_files(self):
        fs = LittleFS(block_size=4096, block_count=32, read_size=256, prog_size=256, cache_size=256)
        with fs.open('/test.txt', 'wb') as stream:
            stream.write(b'test')
        fs.unmount()
        source = bytes(fs.context.buffer)
        data = pack.preset(source)
        self.assertEqual(len(data), len(source))
        self.assertNotEqual(data, source)
        fs = pack.mount(data)
        try:
            with fs.open('/display.json', 'rb') as stream:
                doc = json.load(stream)
            self.assertEqual(doc['dtype'], 0)
            self.assertEqual(doc['ws2812'], {'mx_gpio': 18, 'width': 16, 'height': 1,
                                             'wcnt': 1, 'hcnt': 1, 'CLmt': 300, 'col_order': 2})
            with fs.open('/test.txt', 'rb') as stream:
                self.assertEqual(stream.read(), b'test')
        finally:
            fs.unmount()
        with self.assertRaisesRegex(ValueError, 'existing display'):
            pack.preset(data)

    def test_workflow(self):
        jobs = yaml.safe_load((ROOT / '.github/workflows/build.yml').read_text())['jobs']
        self.assertEqual(set(jobs['usb_installer']['needs']), {'compatibility', 'build', 'mini8266'})
        self.assertIn('usb_installer', jobs['summary']['needs'])
        # Never include seeded USB images in the legacy OTA release.
        download, = [s for s in jobs['release']['steps'] if 'download-artifact' in s.get('uses', '')]
        self.assertEqual(download['with']['pattern'], 'firmware-*')
        for job, names in [('mini8266', ['board-mini8266']), ('compatibility', ['board-esp32-lite']),
                           ('usb_installer', ['FireLamp-USB', 'FireLamp-Pages'])]:
            uploads = [s['with'] for s in jobs[job]['steps'] if 'upload-artifact' in s.get('uses', '')]
            self.assertCountEqual([artifact['name'] for artifact in uploads], names)
            for artifact in uploads:
                self.assertEqual(artifact['if-no-files-found'], 'error')
                if job == 'usb_installer':
                    self.assertEqual(artifact['path'], 'out/' + artifact['name'] + '/')


if __name__ == '__main__':
    unittest.main()
