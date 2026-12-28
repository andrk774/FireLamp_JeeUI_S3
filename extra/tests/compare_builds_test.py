"""Host-only PR summary and paired FPS capture checks."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import compare_builds as cb


def report(**changes):
    return {"env": "esp32S3_16MiB", "flash": 16 * 2**20, "application": 42000,
            "ota_free": 10000, "fs_free": 20480, "app_sha256": "a" * 64,
            "layout_sha256": "b" * 64, "core": "3.2.1", "platform": "p",
            "linked": {"old.o": 512, "stable.a": 20}, "modules": ["FIRELAMP_PRO"],
            "dependencies": {"example": "1.0"}, **changes}


def center(points, **extra):
    return {"board": "FireLamp Pro", "version": "test", "records": [{"value": "PRIVATE"}],
            "points": [{"time": 2000*i, "uptime": 100+2*i, "fps": v, "id": k, "heap": 66000}
                       for i, (k, v) in enumerate(points)], **extra}


class Compare(unittest.TestCase):
    def test_source_modules(self):
        old=report(source_text={'modules/telegram':180,'old.cpp':90})
        new=report(source_text={'modules/telegram':198,'new.cpp':12})
        result=cb.compare(old,new)
        self.assertEqual(result['source_changes'],[('old.cpp',90,0,-90),('modules/telegram',180,198,18),('new.cpp',0,12,12)])
        self.assertIn('modules/telegram',cb.markdown(result))
        self.assertIsNone(cb.compare(report(),new)['source_changes'])
        with self.assertRaises(ValueError):cb.compare(old,report(source_text={'x':-1}))

    def test_compatibility(self):
        newer = report(application=42200, ota_free=9800, modules=["LAMP_FEATURE_MIC"],
                       layout_sha256="c"*64, dependencies={"a": "x"},
                       linked={"new.o": 600, "stable.a": 40})
        out = cb.compare(report(), newer)
        self.assertEqual([r["delta"] for r in out["linked"]], [600, -512, 20])
        self.assertEqual(out["unattributed"], 92)
        self.assertEqual(out["sizes"]["ota_free"]["delta"], -200)
        compat = out["compatibility"]
        self.assertEqual(compat["added"], ["LAMP_FEATURE_MIC"])
        self.assertEqual(compat["removed"], ["FIRELAMP_PRO"])
        self.assertEqual(compat["dependencies"], ["a", "example"])
        self.assertIn("layout_sha256", compat["changed"])
        self.assertIn("До OTA", cb.markdown(out))
        self.assertIsNone(out["fps"])

    def test_center(self):
        old = center([(1, 10), (1, 20), (2, 30), (4, 0), (4, 0)])
        new = center([(1, 15), (1, 25), (3, 20), (4, 0)])
        new["points"][2]["uptime"] = 1
        out = cb.compare(report(), report(), old, new)
        effects = out["fps"]["effects"]
        self.assertEqual(effects["1"]["delta"], 5)
        self.assertEqual(effects["1"]["before"]["approx_p95_ms"], 100)
        self.assertEqual(effects["1"]["before"]["below15"], 1)
        self.assertEqual(effects["1"]["after"]["below15"], 0)
        self.assertIn("мало точек", effects["1"]["issues"])
        self.assertEqual(out["fps"]["reboots"], [0, 1])
        self.assertEqual(effects["2"]["issues"], ["нет пары"])
        self.assertEqual(effects["3"]["issues"], ["нет пары"])
        self.assertEqual(effects["4"]["before"]["zero"], 2)
        self.assertIsNone(effects["4"]["before"]["approx_p95_ms"])
        self.assertIn("есть сброс", cb.markdown(out))
        self.assertNotIn("PRIVATE", json.dumps(out))

    def test_bench(self):
        summary = {"seconds": 30, "samples": 6, "fps_min": 15, "fps_median": 25,
                   "fps_max": 45, "elf": "private", "heap_delta_bytes": {"1": 35}}
        out = cb.compare(report(), report(), summary, summary)
        self.assertEqual(out["fps"]["effects"], {})
        self.assertNotIn("private", cb.markdown(out))
        self.assertIn("общая статистика", cb.markdown(out))
        samples = {"fps_by_effect": {"4": [15, 20, 25, 25, 30, 45]}, **summary}
        out = cb.compare(report(), report(), samples, samples)
        self.assertEqual(out["fps"]["effects"]["4"]["delta"], 0)
        self.assertEqual(out["fps"]["effects"]["4"]["issues"], [])
        self.assertEqual(out["fps"]["interval_ms"], [5000, 5000])
        with self.assertRaises(ValueError):
            cb.compare(report(), report(), samples, {**samples, "samples": 9})

    def test_rejections(self):
        p = center([(1, 35)])
        for bad in [center([]), center([(1, -1)]), center([(True, 1)]), center([(2, float("nan"))]),
                    {**p, "board": "FireLamp Lite"}, {**p, "app_sha256": "b"*64}]:
            with self.assertRaises(ValueError):
                cb.compare(report(), report(), p, bad)
        for r in [report(env="esp32"), report(linked={"a": -1}), report(layout_sha256="foo")]:
            with self.assertRaises(ValueError):
                cb.compare(report(), r)
        with self.assertRaises(ValueError):
            cb.compare(report(), report(), p)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            old, new, md, out = (root / s for s in ["old.json", "new.json", "pr.md", "delta.json"])
            old.write_text(json.dumps(report()), encoding="utf-8")
            new.write_text(json.dumps(report(linked={"<a>|@name\n": 15})), encoding="utf-8")
            subprocess.run([sys.executable, cb.__file__, old, new, "--out", md, "--json", out], check=True)
            text = md.read_text(encoding="utf-8")
            self.assertNotIn("<a>", text)
            self.assertNotIn("@name", text)
            self.assertEqual(cb.read(out)["sizes"]["application"]["delta"], 0)


if __name__ == "__main__":
    unittest.main()
