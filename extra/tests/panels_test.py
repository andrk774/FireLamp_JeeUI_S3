"""Offline tests only. All electrical and timing samples here are synthetic."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import panels as p


class TestLayout(unittest.TestCase):
    def test_rotation_and_serpentine(self):
        doc = p.sample()
        doc["outputs"] = 1
        doc.pop("dx_mm")
        doc.pop("dy_mm")
        doc["modules"] = doc["modules"][:1]
        tile = doc["modules"][0]
        tile["size"] = [3, 2]
        for degrees, first, last in [(0, (0, 0), (0, 1)), (90, (1, 0), (0, 0)),
                                     (180, (2, 1), (2, 0)), (270, (0, 2), (1, 2))]:
            tile["turn"] = degrees
            matrix = p.Layout(doc)
            xy = [(pt.x, pt.y) for pt in matrix.pixels]
            self.assertEqual((xy[0], xy[-1]), (first, last))
            self.assertEqual(len(set(xy)), 6)
            self.assertEqual((matrix.w, matrix.h), (3, 2) if degrees % 180 == 0 else (2, 3))
        tile["turn"] = 60
        with self.assertRaises(ValueError):
            p.Layout(doc)

    def test_output_split_pitch_and_current(self):
        doc = p.sample()
        doc.update(outputs=3, brightness=1, limit_ma=[100, 2000])
        layout = p.Layout(doc)
        self.assertEqual(layout.counts, [11, 11, 10])
        self.assertEqual(layout.x[4], 46)
        self.assertNotEqual(layout.gains[0], layout.gains[1])
        self.assertEqual(layout.gains[0][2], 1)
        self.assertEqual(layout.gains[1][1], 1)
        self.assertTrue(all(k <= 1 for gains in layout.gains for k in gains))
        frame, wires, power = layout.render([(255, 255, 255)] * 32)
        self.assertEqual([len(x) for x in wires], [33, 33, 30])
        self.assertLessEqual(power[0], 80)
        self.assertGreater(power[1], 700)
        for px in layout.pixels:
            addr = 3 * px.offset
            self.assertEqual(wires[px.output][addr:addr+3], bytes(frame[px.y * 8 + px.x]))
        wave = list(layout.rings(0))
        doc["dx_mm"] = [10] * 7
        self.assertNotEqual(wave, list(p.Layout(doc).rings(0)))
        doc["limit_ma"][0] = 1
        with self.assertRaises(ValueError):
            p.Layout(doc)

    def test_errors(self):
        doc = p.sample()
        doc["modules"][1]["origin"] = [3, 0]
        with self.assertRaises(ValueError):
            p.Layout(doc)
        for change in ({"brightness": 2}, {"limit_ma": [1]}, {"dx_mm": []}, {"outputs": 5}):
            with self.assertRaises(ValueError):
                p.Layout({**p.sample(), **change})

    def test_export(self):
        with TemporaryDirectory() as tmp:
            first = Path(tmp) / "first"
            second = Path(tmp) / "second"
            result = p.export_layout(p.sample(), first, frames=5)
            self.assertEqual(result["frame_bytes"], [48, 48])
            self.assertEqual((first / "output-1.rgb").stat().st_size, 5 * 48)
            self.assertFalse((first / "gear-post.json").exists())
            layout = p.export_layout({**p.sample(), "outputs": 1}, second, first / "logical.565")
            self.assertEqual(layout["frames"], 5)
            payload = p.load(second / "gear-post.json")
            ids = [int(payload["map"][i:i+4], 16) for i in range(0, len(payload["map"]), 4)]
            self.assertEqual(sorted(ids), list(range(32)))
            self.assertEqual(ids[7], 16)
            self.assertEqual(ids[8], 7)
            self.assertEqual((second / "logical.565").stat().st_size, 3 + 5 * 32 * 2)

    @unittest.skipUnless(shutil.which("g++"), "g++ required to verify gear_map.hpp")
    def test_firmware_map(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            p.export_layout({**p.sample(), "outputs": 1}, path / "data", frames=1)
            payload = p.load(path / "data/gear-post.json")
            source = """
            #include <iostream>
            #include <string>
            #include "gear_map.hpp"
            int main(){
              std::string s;
              std::cin >> s;
              gear::Map map;
              if(!map.decode(8,4,s.c_str(),s.size()))return 1;
              for(unsigned j=0; j<32; ++j)std::cout << map.indices[j] << ' ';
            }"""
            binary = path / "check"
            subprocess.run(["g++", "-std=c++17", "-I", p.ROOT / "src", "-x", "c++", "-", "-o", binary],
                           input=source.encode(), check=True)
            parsed = subprocess.check_output([binary], input=payload["map"].encode())
            self.assertEqual(list(map(int, parsed.split())), [int(payload["map"][i:i+4], 16) for i in range(0, 128, 4)])


class TestPanel(unittest.TestCase):
    def test_wf2(self):
        info = p.wf2([2, 5, 10])
        self.assertEqual(info["signals"]["CLK"], 34)
        self.assertIn("R1", info["shares"][2])
        self.assertIn("DIN", info["shares"][10])
        with self.assertRaises(ValueError):
            p.wf2([46, 5, 10])
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "wf2.svg"
            p.svg(path, info, 3)
            self.assertIn("GPIO 34", "".join(ET.parse(path).getroot().itertext()))

    def test_memory_and_camera(self):
        for free, largest, expected in [(16000, 2000, 0), (28000, 640, 1), (50000, 640, 2), (50000, 639, 0)]:
            self.assertEqual(p.memory(64, 32, 5, free, largest)["proposed_buffers"], expected)
        self.assertEqual(p.camera(480, 30)["shutter_denominator"], 60)
        with self.assertRaises(ValueError):
            p.camera(25, 60)

    def test_records(self):
        record = dict(panel="fixture", revision="r1", record="synthetic", driver="SHIFTREG", scan=16,
                      width=64, height=32, clock_hz=8_000_000, blank=2, refresh_hz=400, seconds=65,
                      display_errors=0, pattern_ok=True, audio_ok=True, mic_errors=0, mic_blocks=30)
        with TemporaryDirectory() as tmp:
            evidence = Path(tmp) / "observations.json"
            evidence.write_text(json.dumps([record, {**record, "pattern_ok": False},
                                            {**record, "mic_errors": 1, "clock_hz": 16_000_000}]), encoding="utf-8")
            args = p.parser().parse_args(["hub", "--free", "50000", "--largest", "2000", "--runs", str(evidence),
                                          "--panel", "fixture", "--revision", "r1"])
            plan = p.hub_plan(args)
            self.assertEqual(plan["observed_clock_hz"], 8_000_000)
            self.assertEqual(plan["excluded_rows"], 1)
            self.assertFalse(plan["rows_from_reports"][1]["mic_pass"])
            args.blank = 3
            self.assertIsNone(p.hub_plan(args)["observed_clock_hz"])
            self.assertEqual(p.hub_plan(args)["oe_preview"], ".....---|---.....")
            args.blank = 2
            args.mic = (2, 5, 10)
            self.assertIsNone(p.hub_plan(args)["observed_clock_hz"])

    def test_log_analysis(self):
        quiet = [20000 * i for i in range(12)]
        samples = [{"ms": i * 200, "v": v, "boot": int(i >= 2), "ready": i >= 4, "display_ok": True}
                   for i, v in enumerate((5, 4.1, 4.9, 5, 5, 5, 5))]
        phases = [{"sleeping": v, "logic": int(v), "ma": 0 if v else 300} for v in [False, True, False]]
        data = {"sag": dict(low_v=4.3, recover_v=4.8, timeout_ms=1000, samples=samples),
                "fet": dict(on_level=0, sleep_ma=5, samples=phases),
                "rmt": dict(fps=50, quiet_us=quiet, wifi_us=quiet[:-1] + [240000])}
        stats = p.analyze(data)
        self.assertEqual(stats["sag"][0]["delay_ms"], 800)
        self.assertTrue(stats["sag"][0]["reboot_seen"])
        self.assertTrue(stats["sag"][0]["recovered"])
        self.assertEqual(stats["rmt"]["extra_p95_us"], 20000)
        self.assertTrue(stats["fet"]["passed"])
        phases[1]["ma"] = 100
        samples.pop()
        self.assertFalse(p.analyze(data)["fet"]["passed"])
        self.assertFalse(p.analyze(data)["sag"][0]["recovered"])
        with self.assertRaises(ValueError):
            p.intervals(quiet + [2000], 50)

    @unittest.skipUnless(shutil.which("node"), "Node.js required for StageFont")
    def test_font_size(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "clock.fl5"
            stats = p.font_budget("0123456789:", path)
            self.assertEqual(stats["subset_bytes"], path.stat().st_size)
            self.assertEqual(stats["glyphs_selected"], 11)
            self.assertGreater(stats["saved_bytes"], 0)
            with self.assertRaises(ValueError):
                p.font_budget("🦉")


if __name__ == "__main__":
    unittest.main()
