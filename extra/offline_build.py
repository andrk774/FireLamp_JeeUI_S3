"""Clean PlatformIO builds from existing dependencies on Linux without IP sockets."""
import argparse
import ctypes as c
import errno
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys

PROFILES = ('esp32', 'esp32_lite', 'esp32S3_16MiB')


def disconnect():
    """Restrict this process and all its children. Never run a build if the filter fails."""
    if sys.platform != 'linux':
        raise RuntimeError('Linux and libseccomp.so.2 required')
    lib = c.CDLL('libseccomp.so.2')
    lib.seccomp_init.restype = c.c_void_p
    lib.seccomp_syscall_resolve_name.restype = c.c_int
    lib.seccomp_rule_add.argtypes = [c.c_void_p, c.c_uint32, c.c_int, c.c_uint]
    lib.seccomp_load.argtypes = [c.c_void_p]
    lib.seccomp_release.argtypes = [c.c_void_p]
    ctx = lib.seccomp_init(0x7fff0000)  # SCMP_ACT_ALLOW
    if not ctx:
        raise RuntimeError('seccomp init failed')
    try:
        for name in (b'socket', b'connect', b'io_uring_setup'):
            number = lib.seccomp_syscall_resolve_name(name)
            if number < 0 or lib.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, number, 0):
                raise RuntimeError('cannot deny ' + name.decode())
        if lib.seccomp_load(ctx):
            raise RuntimeError('seccomp load failed')
    finally:
        lib.seccomp_release(ctx)
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise RuntimeError('socket filter inactive')
        except PermissionError as e:
            if e.errno != errno.EPERM:
                raise


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('output', type=Path, help='new build directory outside the checkout')
    p.add_argument('--jobs', type=int, default=4)
    a = p.parse_args()
    root = Path(__file__).resolve().parents[1]
    out = a.output.resolve()
    if root == out or root in out.parents or a.jobs < 1:
        p.error('supply a new directory outside the checkout and positive --jobs')
    disconnect()
    out.mkdir()
    env = dict(os.environ, PLATFORMIO_BUILD_DIR=str(out), PLATFORMIO_SETTING_ENABLE_TELEMETRY='no',
               PLATFORMIO_SETTING_CHECK_PLATFORMIO_INTERVAL='0', PLATFORMIO_SETTING_CHECK_PLATFORMS_INTERVAL='0',
               PLATFORMIO_SETTING_CHECK_LIBRARIES_INTERVAL='0', PIP_NO_INDEX='1', UV_OFFLINE='1')
    env.pop('PLATFORMIO_BUILD_CACHE_DIR', None)
    results = {}
    for profile in PROFILES:
        subprocess.run(['pio', 'run', '--disable-auto-clean', '-j', str(a.jobs), '-e', profile],
                       env=env, cwd=root, stdin=subprocess.DEVNULL, check=True)
        image = (out / profile / 'firmware.bin').read_bytes()
        if not image or image[0] != 233:
            raise ValueError('missing ESP image header')
        results[profile] = dict(size=len(image), sha256=hashlib.sha256(image).hexdigest())
    report = json.dumps(results, indent=2)
    (out / 'offline-build.json').write_text(report + '\n')
    print(report)


if __name__ == '__main__':
    main()
