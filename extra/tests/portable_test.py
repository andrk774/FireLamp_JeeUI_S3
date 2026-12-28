"""Synthetic FireLamp migrations, including a round trip through firmware code."""
import copy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import socket
from contextlib import redirect_stdout, redirect_stderr
from io import StringIO
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import portable as p


def sample():
    files = {"/" + path: (p.ROOT / "data" / path).read_text(encoding="utf-8")
             for path in ("eff/fireveil.json", "clock.json", "omnicron.json")}
    files["/gpio.json"] = {"fet": {"gpio": 13}}
    files["/network.json"] = {"password": "private-marker"}
    return {
        "width": 128, "height": 64, "profile": "FireLamp Pro", "chip": "ESP32-S3",
        "host": "private-marker", "files": files,
        "nvs": {"lamp": {"token": "private-marker"}},
        "skipped": ["/eff/controls.json", "/private-marker.json"]
    }


class TestPortable(unittest.TestCase):
    def test_no_credential_or_name_leaks(self):
        src = sample()
        profile = {"ctrls": {"token": 5, "effect": 1, "speed": 7}, "label": "private-marker"}
        src["files"]["/eff/fireveil.json"] = {"profiles": [profile]}
        src["files"]["/eff/controls.json"] = {"secret": "private-marker"}
        src["files"]["/eff/../wifi.json"] = {}
        out, stats = p.migrate(src, ["presets"])
        self.assertEqual(out["scope"], "presets")
        self.assertEqual(out["format"], 2)
        self.assertEqual(stats["source_format"], 1)
        self.assertEqual(set(out["files"]), {"/eff/fireveil.json"})
        self.assertNotIn(b"private-marker", p.encode([out, stats]))
        self.assertNotIn(b"token", p.encode(out))
        self.assertEqual(stats["discarded_controls"], 1)
        self.assertEqual(stats["skipped_large"], ["/eff/controls.json", "<private>"])
        self.assertEqual(p.address(src), "http://private-marker.local/")
        controls = p.body(out["files"]["/eff/fireveil.json"])["profiles"][0]["ctrls"]
        self.assertEqual(list(controls)[:2], ["speed", "effect"])
        self.assertEqual(controls["speed"], 7)

    def test_target_and_sizes(self):
        target = sample()
        target.update(width=32, height=16, profile="FireLamp Lite")
        target["files"]["/gpio.json"]["fet"]["gpio"] = 1
        out, report = p.migrate(sample(), target=target)
        self.assertEqual(report["pins"]["different"], ["/gpio.json"])
        self.assertTrue(report["board_changed"])
        self.assertEqual(report["changes"]["clock"][p.CLOCK], "replace")
        self.assertEqual(out["profile"], "FireLamp Lite")
        self.assertNotIn("/gpio.json", out["files"])
        for prof in p.body(out["files"][p.CLOCK])["profiles"]:
            cfg = prof["cfg"]
            for dim, key, limit in (("clkw", "x1pos", 32), ("clkh", "y1pos", 16),
                                    ("datew", "x2pos", 32), ("dateh", "y2pos", 16)):
                self.assertGreater(cfg[dim], 0)
                self.assertLessEqual(cfg[dim] + cfg[key], limit)
            self.assertEqual(cfg["font1"], 5)
        self.assertEqual(report["bytes"], len(p.encode(out)))

    def test_board_without_display(self):
        src=sample()
        target=dict(sample(),width=0,height=0,board="WEMOS LOLIN S3",flash=2**24)
        result,report=p.migrate(src,target=target)
        self.assertEqual((result["width"],result["height"]),(0,0))
        self.assertEqual(result["board"],target["board"])
        self.assertEqual(result["flash"],2**24)
        self.assertEqual(report["layout_skipped"],[p.CLOCK])
        with self.assertRaisesRegex(ValueError,"0×0"):
            p.migrate(src,parts=["clock"],target=target)
        result,_=p.migrate(src,parts=["clock"],target=target,size=(32,16))
        self.assertEqual(result["height"],16)
        self.assertNotIn("board",p.board_info(dict(board="private-marker")))
        with self.assertRaises(ValueError):
            p.matrix(dict(width=0,height=16))

    def test_pin_roles(self):
        source={"/display.json":{"ws2812":{"mx_gpio":18},"hub75":{"LAT":5}},
                "/mic.json":{"sd":3},"/irremote.json":{"gpio":2},
                "/benc.json":{"encoder":{"A":4,"B":5}},
                "/dfplayer.json":{"device":{"tx":15,"rx":9}}}
        target=copy.deepcopy(source)
        target["/display.json"]["ws2812"].update(mx_gpio=10,width=16,password="private-marker")
        target["/display.json"]["hub75"]["LAT"]=9
        target["/benc.json"]["encoder"]["A"]=17
        target["/irremote.json"]["gpio"]=27
        target["/dfplayer.json"]["device"]["rx"]=12
        target["/mic.json"]["sd"]="private-marker"
        report=p.compare_pins(source,target)
        self.assertEqual(report["roles"]["/display.json"],["ws2812.mx_gpio","hub75.LAT"])
        self.assertEqual(report["roles"]["/benc.json"],["encoder.A"])
        self.assertEqual(report["roles"]["/dfplayer.json"],["device.rx"])
        self.assertIn("/irremote.json",report["different"])
        self.assertIn("/mic.json",report["unknown"])
        self.assertNotIn(b"private-marker",p.encode(report))

    def test_text_layout(self):
        src=sample()
        text=p.load(p.ROOT/"data/txtscroll.json")
        text["profiles"][0]["label"]="private-marker"
        text["scrollers"][0]["messages"]=[dict(msg="private-marker")]
        src["files"][p.TEXT]=text
        out,_=p.migrate(src,parts=["text"],size=(32,16))
        exported=p.body(out["files"][p.TEXT])
        for profile in exported["profiles"]:
            cfg=profile["cfg"]
            self.assertLessEqual(cfg["x1pos"]+cfg["width"],32)
            self.assertLessEqual(cfg["y1pos"]+cfg["height"],16)
        self.assertNotIn(b"private-marker",p.encode(out))
        self.assertTrue(all(not q["active"] and "messages" not in q for q in exported["scrollers"]))
        text["scrollers"][1]["stream_id"]=1
        with self.assertRaises(ValueError):
            p.migrate(src,parts=["text"],size=(32,16))

    def test_mdns_opt_in(self):
        def response(ip):
            return socket.AF_INET,socket.SOCK_STREAM,6,"",(ip,80)
        with tempfile.TemporaryDirectory() as d,patch.object(socket,"getaddrinfo") as resolve:
            path=Path(d)/"source"
            out=Path(d)/"address"
            p.write_new(path,sample())
            log=StringIO()
            with redirect_stdout(log),redirect_stderr(log):
                self.assertEqual(p.main(["address",str(path)]),0)
                resolve.assert_not_called()
                resolve.return_value=[response("192.168.1.6")]*2
                self.assertEqual(p.main(["address",str(path),"--resolve","--output",str(out)]),0)
                resolve.assert_called_once_with("private-marker.local.",80,socket.AF_INET,socket.SOCK_STREAM)
                self.assertEqual(p.load(out),{"url":"http://192.168.1.6/"})
                for result in ([],[response("8.8.8.8")],[response("127.0.0.1")],
                               [response("192.168.1.6"),response("192.168.1.7")]):
                    resolve.return_value=result
                    self.assertEqual(p.main(["address",str(path),"--resolve"]),2)
                resolve.side_effect=socket.gaierror("private-marker")
                self.assertEqual(p.main(["address",str(path),"--resolve"]),2)
            self.assertNotIn("192.168",log.getvalue())
            self.assertNotIn("private-marker",log.getvalue())

    def test_schedules(self):
        src = sample()
        obj = p.body(src["files"][p.SCHEDULE])
        obj["event"][4].update(descr="private-marker", active=True)
        src["files"][p.SCHEDULE] = obj
        out, report = p.migrate(src, ["schedule"], selected=[5, 2])
        items = p.body(out["files"][p.SCHEDULE])["event"]
        self.assertEqual(len(items), 2)
        self.assertEqual(items[0]["crontab"], "0 0 9 * * 0,6")
        self.assertEqual(items[0]["cmd"], "10=1,30=12,20=15")
        self.assertNotIn(b"private-marker", p.encode([out, report]))
        self.assertTrue(all(not item["active"] for item in items))
        self.assertEqual(report["disabled_events"], 1)
        for invalid in ([], [1, 1], [999]):
            with self.assertRaises(ValueError):
                p.migrate(src, ["schedule"], selected=invalid)
        for bad in ("* * * * *", "0 88 * * * *", "*/0 * * * * *", "0 0 0 * * SECRET"):
            with self.assertRaises(ValueError):
                p.cron(bad)

    def test_invalid_references(self):
        src = sample()
        file = p.body(src["files"][p.SCHEDULE])
        src["files"][p.SCHEDULE] = file
        mic = next(k for k, v in p.effect_index().items() if v == "spectrum")
        for bad in ("30=13", "30=999", "30=1,reset", "100=1", "30=" + str(mic)):
            file["event"][0]["cmd"] = bad
            with self.assertRaises(ValueError):
                p.migrate(src, ["schedule"], no_mic=True)
        src["files"]["/eff/unknown_effect.json"] = {"profiles": []}
        with self.assertRaises(ValueError):
            p.migrate(src)
        clock = p.body(src["files"][p.CLOCK])
        src["files"][p.CLOCK] = clock
        clock["profiles"][0]["cfg"]["eff_idx"] = 65535
        with self.assertRaises(ValueError):
            p.migrate(src, ["clock"])

    def test_input_validation(self):
        for raw in ('{"name":1,"name":2}', '{"v":NaN}'):
            with self.assertRaises(ValueError):
                p.loads(raw)
        for invalid in ["my.host", "x\n", "a@b", "x/path", "x:99", "-lamp", "light-"]:
            with self.assertRaises(ValueError):
                p.address({"host": invalid})
        with self.assertRaises(ValueError):
            p.migrate({**sample(), "format": 3})
        with self.assertRaises(ValueError):
            p.migrate(sample(), size=(0, 99))
        src = sample()
        del src["width"], src["height"]
        with self.assertRaises(ValueError):
            p.migrate(src, size=(32, 16))
        self.assertEqual(p.migrate(src, size=(32, 16), original_size=(128, 64))[0]["width"], 32)
        doc = p.body(src["files"][p.SCHEDULE])
        doc["event"] = doc["event"][:1] * 500
        src["files"][p.SCHEDULE] = doc
        with self.assertRaisesRegex(ValueError, "32 КиБ"):
            p.migrate(src, ["schedule"])

    def test_controls(self):
        base = p.load(p.MANIFEST)
        user = copy.deepcopy(base)
        user["fireveil"]["ctrls"][0].update(smax=290, title="Огонь")
        patch = p.controls_diff(base, user)
        self.assertEqual(list(patch["changes"]), ["fireveil"])
        self.assertEqual(p.merge_controls(base, patch), user)
        with self.assertRaises(ValueError):
            p.merge_controls(user, patch)
        user["fireveil"]["ctrls"].reverse()
        with self.assertRaises(ValueError):
            p.controls_diff(base, user)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as t:
            original, out = Path(t) / "source.json", Path(t) / "new.json"
            p.write_new(original, sample())
            cmd = [sys.executable, p.__file__, "migrate", original, out, "--parts", "presets"]
            done = subprocess.run(cmd, check=True, capture_output=True)
            self.assertNotIn(b"private-marker", done.stdout + done.stderr)
            self.assertEqual(p.load(out)["scope"], "presets")
            before = out.read_bytes()
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            self.assertEqual(before, out.read_bytes())

    def test_firmware_roundtrip(self):
        inc = next((p.ROOT / ".pio/libdeps").glob("*/ArduinoJson/src/ArduinoJson.h"), None)
        if not inc or not shutil.which("g++"):
            self.skipTest("Install PlatformIO ArduinoJson and g++ for the firmware restore check")
        with tempfile.TemporaryDirectory() as t:
            check = Path(t) / "portable_check"
            source = Path(__file__).with_name("portable_check.cpp")
            subprocess.run(["g++", "-std=c++17", "-I", inc.parent, source, "-o", check], check=True)
            for parts in (["presets"], p.SECTIONS):
                src=sample()
                src["files"][p.TEXT]=p.load(p.ROOT/"data/txtscroll.json")
                out, _ = p.migrate(src, parts)
                exported = subprocess.check_output([check], input=p.encode(out))
                self.assertEqual(json.loads(exported)["files"], out["files"])


if __name__ == "__main__":
    unittest.main()
