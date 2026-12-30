"""Offline USB workflow tests. No pyserial, real ports, extra downloads or devices."""
from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
import os
from pathlib import Path
from struct import pack_into
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

import installer as usb


def image(profile):
    if profile == usb.MINI:
        data = bytearray(0x2010)
        for addr in (0, 0x1000):
            data[addr:addr + 4] = b"\xe9\x03\x02\x40"
        return bytes(data)
    data = bytearray(profile.capacity * usb.MB)
    pro = profile == usb.PRO
    for addr in (0 if pro else 0x1000, 0x10000):
        data[addr] = 0xE9
        data[addr + 3] = 0x4F if pro else 0x20
        data[addr + 12] = 9 if pro else 0
    rows = [(1, 2, 0x9000, 0x5000, b"nvs"), (1, 0, 0xe000, 0x2000, b"otadata")]
    if pro:
        rows += [(0, 16, 0x10000, 0x400000, b"app0"), (0, 17, 0x410000, 0x400000, b"app1"),
                 (1, 130, 0x810000, 0x7f0000, b"spiffs")]
    else:
        rows += [(0, 16, 0x10000, 0x190000, b"app0"), (0, 17, 0x1a0000, 0x190000, b"app1"),
                 (1, 130, 0x330000, 0xd0000, b"spiffs")]
    for index, row in enumerate(rows):
        pack_into("<HBBII16s", data, 0x8000 + 32 * index, 0x50AA, *row)
    return bytes(data)


class InstallerTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.args = SimpleNamespace(regular=False, slow=False, check=False)
        self.tool = MagicMock()
        self.device = MagicMock(CHIP_NAME="ESP8266", secure_download_mode=False, IS_STUB=True)
        self.device.get_secure_boot_enabled.return_value = False
        self.device.get_flash_encryption_enabled.return_value = False
        self.device.get_psram_cap.return_value = 1
        self.tool.detect_chip.return_value.__enter__.return_value = self.device
        self.tool.run_stub.return_value = self.device
        self.tool.detect_flash_size.return_value = "4MB"
        self.tool.read_flash.return_value = bytes(4 * usb.MB)
        self.backups = self.root / "backup"
        self.add_image(usb.MINI)

    def add_image(self, profile):
        payload = image(profile)
        (self.root / profile.filename).write_bytes(payload)
        (self.root / "SHA256SUMS").write_text(sha256(payload).hexdigest() + "  " + profile.filename + "\n")
        return payload

    def install(self, answer="WRITE OLED"):
        with redirect_stdout(StringIO()):
            usb.install(self.tool, "COM5", self.args, self.backups, root=self.root,
                        confirm=lambda _: answer)

    def test_usb(self):
        ports = [SimpleNamespace(vid=vid, pid=pid, device=f"COM{n}")
                 for n, (vid, pid) in enumerate(((0x1a86, 0x7523), (0x10c4, 0xea60), (0x303a, 0x1001)))]
        for port in ports:
            self.assertEqual(usb.select_port([port], None), port.device)
        self.assertEqual(usb.select_port(ports, "COM1"), "COM1")
        for devices, choice in ((ports, None), ([], None), (ports, "COM4"),
                                ([SimpleNamespace(vid=5, pid=6, device="COM7")], None)):
            with self.assertRaises(ValueError):
                usb.select_port(devices, choice)

    def test_selection(self):
        for profile in (usb.MINI, usb.LITE, usb.CLASSIC, usb.PRO):
            self.assertEqual(profile, usb.select_profile(
                profile.chip, f"{profile.capacity}MB", profile == usb.CLASSIC))
            self.add_image(profile)
            usb.load_image(profile, self.root)
        for chip, size in (("ESP32-C3", "4MB"), ("ESP32", None), ("ESP32-S3", "4MB"),
                           ("ESP8266", "1MB"), ("ESP32", "16MB")):
            with self.assertRaises(ValueError):
                usb.select_profile(chip, size)
        with self.assertRaises(ValueError):
            usb.select_profile("ESP8266", "4MB", True)

    def test_invalid_layout(self):
        for profile, offset in ((usb.MINI, 0x1000), (usb.LITE, 0x8000), (usb.PRO, 12),
                                (usb.CLASSIC, 0x10003)):
            damaged = bytearray(image(profile))
            damaged[offset] ^= 0xF0
            with self.assertRaises(ValueError):
                usb.check_layout(profile, damaged)
            with self.assertRaises(ValueError):
                usb.check_layout(profile, damaged[:64])

    def test_checksum_or_duplicate(self):
        manifest = self.root / "SHA256SUMS"
        manifest.write_text(manifest.read_text() * 2)
        with self.assertRaises(ValueError):
            self.install()
        self.add_image(usb.MINI)
        (self.root / usb.MINI.filename).write_bytes(b"bad")
        with self.assertRaises(ValueError):
            self.install()
        self.tool.run_stub.assert_not_called()
        self.tool.write_flash.assert_not_called()

    def test_no_confirmation_no_write(self):
        for answer in ("", "yes", "WRITE LITE"):
            self.install(answer)
        self.args.check = True
        self.install()
        self.tool.run_stub.assert_not_called()
        self.tool.read_flash.assert_not_called()
        self.tool.write_flash.assert_not_called()
        self.assertFalse(self.backups.exists())

    def test_s3_requires_confirmed_psram_and_unprotected_board(self):
        self.device.CHIP_NAME = "ESP32-S3"
        self.tool.detect_flash_size.return_value = "16MB"
        self.add_image(usb.PRO)
        self.device.get_psram_cap.return_value = 2
        with self.assertRaises(ValueError):
            self.install("WRITE N16R8")
        self.device.get_psram_cap.return_value = 1
        self.device.get_secure_boot_enabled.return_value = True
        with self.assertRaises(ValueError):
            self.install("WRITE N16R8")
        self.device.get_secure_boot_enabled.return_value = False
        self.device.get_flash_encryption_enabled.return_value = True
        with self.assertRaises(ValueError):
            self.install("WRITE N16R8")
        self.tool.run_stub.assert_not_called()

    def test_abort_on_flash_change(self):
        self.tool.detect_flash_size.side_effect = ["4MB", "2MB"]
        with self.assertRaises(ValueError):
            self.install()
        self.tool.read_flash.assert_not_called()
        self.tool.write_flash.assert_not_called()

    def test_full_private_backup_before_write_and_readback(self):
        previous = self.tool.read_flash.return_value
        payload = image(usb.MINI)

        def write(esp, parts, diff_with):
            self.assertIs(esp, self.device)
            self.assertEqual(parts, [(0, payload)])
            self.assertEqual(diff_with, [previous[:len(payload)]])
            path, = self.backups.glob("*/flash.bin")
            self.assertEqual(path.read_bytes(), previous)
            if os.name == "posix":
                self.assertEqual(path.stat().st_mode & 0o077, 0)
                self.assertEqual(path.parent.stat().st_mode & 0o077, 0)

        self.tool.write_flash.side_effect = write
        self.install()
        self.tool.detect_chip.assert_called_once_with(port="COM5")
        self.tool.read_flash.assert_called_once_with(self.device, 0, 4 * usb.MB)
        self.tool.write_flash.assert_called_once()
        self.tool.verify_flash.assert_called_once_with(self.device, [(0, payload)])
        self.tool.erase_flash.assert_not_called()
        self.tool.reset_chip.assert_called_once_with(self.device)

    def test_missing_or_failed_backup_aborts(self):
        with patch.object(usb, "save_backup", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.install()
        self.tool.read_flash.return_value = b"truncated"
        with self.assertRaises(ValueError):
            self.install()
        self.tool.write_flash.assert_not_called()

    def test_already_installed(self):
        self.device.CHIP_NAME = "ESP32"
        self.tool.read_flash.return_value = self.add_image(usb.LITE)
        self.args.slow = True
        self.install("WRITE LITE")
        self.device.change_baud.assert_not_called()
        self.tool.write_flash.assert_not_called()
        self.tool.reset_chip.assert_called_once()

    def test_failed_verification_does_not_boot(self):
        self.tool.verify_flash.side_effect = ValueError("invalid")
        with self.assertRaises(ValueError):
            self.install()
        self.tool.reset_chip.assert_not_called()


if __name__ == "__main__":
    unittest.main()
