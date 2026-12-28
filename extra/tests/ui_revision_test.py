"""Catch incompatible cached UI metadata before the firmware matrix build."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from release_check import ROOT, ui_revision


class UiRevisionTests(unittest.TestCase):
    def test_checked_in_bundle_is_compatible(self):
        self.assertGreater(ui_revision(), 0)

    def test_rejects_stale_firmware_and_cache_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'data').mkdir()
            (root/'src').mkdir()
            for name in ('data/ui-version.txt', 'src/health.hpp', 'data/lamp-sw.js'):
                (root/name).write_bytes((ROOT/name).read_bytes())
            self.assertEqual(ui_revision(root), ui_revision())
            for name in ('src/health.hpp', 'data/lamp-sw.js'):
                saved = (root/name).read_bytes()
                (root/name).write_text('stale metadata', encoding='utf-8')
                with self.assertRaisesRegex(ValueError, 'revisions disagree'):
                    ui_revision(root)
                (root/name).write_bytes(saved)


if __name__ == '__main__':
    unittest.main()
