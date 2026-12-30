"""Offline regression tests for the Linux kit. No Docker, LAN or cloud access."""
import argparse
import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import yaml

KIT = Path(__file__).resolve().parents[2] / "deploy" / "home-assistant"
spec = importlib.util.spec_from_file_location("firelamp_setup", KIT / "setup.py")
kit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kit)


class TestHome(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ("configuration.yaml", "firelamp.yaml", "scripts.yaml", "mosquitto.conf"):
            shutil.copyfile(KIT / name, self.root / name)
        self.stdout = io.StringIO()
        self.out = contextlib.redirect_stdout(self.stdout)
        self.out.__enter__()
        self.addCleanup(self.out.__exit__, None, None, None)

    def init(self, balcony=False):
        with patch.object(kit, "hash_passwords", return_value="hashed"):
            kit.init("127.0.0.1", "UTC", balcony, self.root)

    def test_server_address(self):
        for ip in ("127.0.0.1", "10.0.0.1", "192.168.3.4", "172.31.255.1"):
            self.assertEqual(kit.bind_ip(ip), ip)
        for ip in ("0.0.0.0", "::", "172.32.0.1", "192.0.2.44", "8.8.8.8", "10.1.1.1\nOTHER=1"):
            with self.assertRaises((ValueError, argparse.ArgumentTypeError)):
                kit.bind_ip(ip)

    def test_credentials_and_preservation(self):
        self.init(balcony=True)
        private = self.root / "credentials.txt"
        users = dict(line.split(":") for line in private.read_text().splitlines())
        self.assertEqual(set(users), {"homeassistant", "firelamp", "balcony"})
        self.assertEqual(len(set(users.values())), 3)
        self.assertEqual(private.stat().st_mode & 0o777, 0o600)
        for value in users.values():
            self.assertNotIn(value, self.stdout.getvalue())
            self.assertNotIn(value, (self.root / "broker/users").read_text())
        config = self.root / "homeassistant/configuration.yaml"
        config.write_text("custom")
        previous = private.read_bytes()
        with self.assertRaises(FileExistsError):
            self.init()
        self.assertEqual(previous, private.read_bytes())
        self.assertEqual(config.read_text(), "custom")
        self.assertIn("allow_anonymous false", (self.root / "broker/mosquitto.conf").read_text())

    def test_roles(self):
        self.init(balcony=True)
        acl = (self.root / "broker/acl").read_text()
        ha, main, balcony = acl.split("\n\n")
        for role, allowed, forbidden in ((main, "main", "balcony"), (balcony, "balcony", "main")):
            self.assertIn(f"topic read firelamp/{allowed}/set/#", role)
            self.assertIn(f"topic write firelamp/{allowed}/ha/#", role)
            self.assertNotIn(f"firelamp/{forbidden}/", role)
            self.assertNotIn(f"topic write firelamp/{allowed}/set/", role)
            self.assertIn(f"topic write firelamp/{allowed}/set/ha_radio", ha)
            self.assertNotIn(f"topic write firelamp/{allowed}/ha/", ha)
        self.assertNotIn("topic write #", acl)

    def test_bad_download_never_installed(self):
        self.init()
        component = self.root / "homeassistant/custom_components" / kit.DOMAIN
        with patch.object(kit, "urlopen", return_value=io.BytesIO(b"unexpected")):
            with self.assertRaises(ValueError):
                kit.install_voice(self.root)
        self.assertFalse(component.exists())
        blob = io.BytesIO()
        with zipfile.ZipFile(blob, "w") as archive:
            archive.writestr("manifest.json", json.dumps({"domain": kit.DOMAIN, "version": kit.VERSION}))
            archive.writestr("../outside.txt", "unexpected")
        blob.seek(0)
        with patch.object(kit, "urlopen", return_value=blob), patch.object(
                kit, "SHA256", hashlib.sha256(blob.getvalue()).hexdigest()):
            with self.assertRaises(ValueError):
                kit.install_voice(self.root)
        self.assertFalse(component.exists())

    def test_check(self):
        self.init()
        status = ('homeassistant/light/abc/config {"stat_t":"firelamp/main/ha/light/state",'
                  '"avty_t":"firelamp/abc/available","fx_list":["fire2012"]}\n'
                  'firelamp/abc/available online\nfirelamp/main/ha/light/state {"state":"ON"}\n'
                  'firelamp/main/ha/sleep/state 30\n')
        with patch.object(kit.subprocess, "run") as run:
            run.return_value.returncode = 27
            run.return_value.stdout = status
            self.assertTrue(kit.check(self.root))
            self.assertNotIn("mosquitto_pub", str(run.call_args.args))
            self.assertNotIn("set/", str(run.call_args.args))
            for unavailable in ("", status.replace("online", "offline"), status.replace("30", "181")):
                run.return_value.stdout = unavailable
                self.assertFalse(kit.check(self.root))
            run.return_value.returncode = 5
            with self.assertRaises(ValueError):
                kit.check(self.root)

    def test_dashboard(self):
        services = yaml.safe_load((KIT / "compose.yaml").read_text())["services"]
        self.assertEqual(services["mosquitto"]["image"], kit.IMAGE)
        for service in services.values():
            self.assertTrue(service["ports"][0].startswith("${FIRELAMP_IP:-127.0.0.1}:"))
        scripts = yaml.safe_load((KIT / "scripts.yaml").read_text())
        panel = yaml.safe_load((KIT / "firelamp.yaml").read_text())
        buttons = {card["entity"] for section in panel["views"][0]["sections"]
                   for card in section["cards"] if card.get("entity", "").startswith("script.")}
        self.assertEqual(buttons, {f"script.{name}" for name in scripts})
        for name, data in (("firelamp_sleep_30", {"value": 30}), ("firelamp_cancel_sleep", {"value": 0}),
                           ("firelamp_fire", {"effect": "fire2012"})):
            self.assertEqual(scripts[name]["sequence"][-1]["data"], data)


if __name__ == "__main__":
    unittest.main()
