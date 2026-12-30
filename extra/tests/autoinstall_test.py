"""Validate installer packaging without touching a serial port."""
import json
from pathlib import Path
import sys
import unittest

from littlefs import LittleFS
import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'extra'))
import build_autoinstall as pack


class InstallerTest(unittest.TestCase):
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
        for job, name in [('mini8266', 'board-mini8266'), ('compatibility', 'board-esp32-lite'),
                          ('usb_installer', 'FireLamp-USB')]:
            upload, = [s for s in jobs[job]['steps'] if 'upload-artifact' in s.get('uses', '')]
            self.assertEqual(upload['with']['name'], name)
            self.assertEqual(upload['with']['if-no-files-found'], 'error')


if __name__ == '__main__':
    unittest.main()
