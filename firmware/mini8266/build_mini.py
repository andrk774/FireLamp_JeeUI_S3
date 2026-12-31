"""Build all five Mini firmware images from the same sources and pinned libraries."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parents[1] / 'extra'))
from autoinstall import installer

PIO = {installer.MINI: 'nodemcuv2', installer.D1LITE: 'd1_mini_lite',
       installer.D1PRO: 'd1_mini_pro'}
ARDUINO = {installer.C3MINI: 'lolin_c3_mini', installer.S2MINI: 'lolin_s2_mini'}


def source_revision():
    # GitHub and git archive ZIPs contain the sources, without repository metadata.
    if not (ROOT.parents[1] / '.git').exists():
        return 'source-archive'
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    if subprocess.run(['git', 'status', '--porcelain', '--', '.'], cwd=ROOT,
                      check=True, capture_output=True).stdout:
        revision += '-dirty'
    return revision


def build(work, jobs):
    subprocess.run(['pio', 'run', '-d', ROOT, '-j', str(jobs)], check=True)
    images = {p: ROOT / '.pio/build' / env / 'firmware.bin' for p, env in PIO.items()}
    # Arduino CLI needs an .ino matching the sketch directory. Keep the actual
    # implementation in C++ so its prototypes and includes are the same as PIO.
    sketch = work / 'Mini'
    sketch.mkdir(parents=True, exist_ok=True)
    (sketch / 'Mini.ino').touch(exist_ok=True)
    for file in (ROOT / 'src').iterdir():
        if file.is_file():
            shutil.copy2(file, sketch / file.name)
    libs = ROOT / '.pio/libdeps/nodemcuv2'
    for profile, variant in ARDUINO.items():
        dest = work / variant
        subprocess.run([os.environ.get('ARDUINO_CLI', 'arduino-cli'), 'compile',
                        '--fqbn', 'esp32:esp32:' + variant, '--libraries', libs,
                        '--build-path', dest, '--jobs', str(jobs), sketch], check=True)
        images[profile] = dest / 'Mini.ino.merged.bin'
    return images


def package(images, out, revision):
    if images.keys() != installer.MINI_TARGETS.keys():
        raise ValueError('Incomplete Mini board list')
    out.mkdir(parents=True, exist_ok=True)
    for profile, path in images.items():
        data = path.read_bytes()
        installer.check_layout(profile, data)
        (out / profile.filename).write_bytes(data)
        info = {'revision': revision, 'sha256': hashlib.sha256(data).hexdigest()}
        slug = installer.MINI_TARGETS[profile]
        (out / f'report-{slug}.json').write_text(json.dumps(info) + '\n')
        print(f'{profile.label}: {profile.filename} ({len(data)} bytes) {info["sha256"]}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / '.pio/images')
    parser.add_argument('--work', type=Path, default=ROOT / '.pio/arduino')
    parser.add_argument('--jobs', type=int, default=3)
    args = parser.parse_args()
    revision = source_revision()
    package(build(args.work.resolve(), args.jobs), args.output, revision)
