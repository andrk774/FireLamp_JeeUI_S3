"""Rebuild the optional local diagnostic fixture using only FFmpeg and raw PCM."""
import math
from pathlib import Path
import struct
import subprocess


def fixture():
    # A single low-level test frequency, no music, no third-party audio.
    # 24 cycles per Layer III frame at 44100 Hz, peak below -30 dBFS.
    pcm = b''.join(struct.pack('<h', round(960*math.sin(n*math.tau/48)))
                   for n in range(12*1152))
    return subprocess.check_output([
        'ffmpeg', '-nostdin', '-v', 'error', '-f', 's16le', '-ar', '44100',
        '-ac', '1', '-i', 'pipe:0', '-map_metadata', '-1', '-codec:a', 'libmp3lame',
        '-reservoir', '0', '-b:a', '128k', '-write_xing', '0',
        '-id3v2_version', '0', '-f', 'mp3', 'pipe:1'
    ],input=pcm)


if __name__=='__main__':
    Path(__file__).with_name('tone.mp3').write_bytes(fixture())
