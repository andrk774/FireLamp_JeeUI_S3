"""Pack an offline, self-contained preview and a verified archive of lamp clips."""
import argparse
from base64 import b64encode
import hashlib
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

from PIL import Image
from pixel_movie import inspect, unpack

def build(paths, dest):
    gallery, hashes, clips = [], [], {}
    for path in sorted(paths, key=lambda p: p.stat().st_size):
        if path.name in clips:
            raise ValueError('Duplicate filename')
        raw = path.read_bytes()
        mode = path.suffix[1:]
        w,h,n,stride = inspect(raw, mode)
        clips[path.name] = raw
        hashes.append(hashlib.sha256(raw).hexdigest()+'  '+path.name)
        strip = Image.new('RGB', (w*min(n,16),h*((n+15)//16)))
        for i in range(n):
            frame = Image.new('RGB',(w,h))
            frame.putdata(list(unpack(raw[3+i*stride:3+(i+1)*stride],mode)))
            strip.paste(frame,(i%16*w,i//16*h))
        out = BytesIO()
        strip.save(out,'PNG')
        gallery.append([path.name,w,h,n,len(raw),b64encode(out.getvalue()).decode()])
    page = Path(__file__).with_name('pixel_gallery.html').read_text(encoding='utf8')
    data = json.dumps(gallery).replace('<',r'\u003c')
    with ZipFile(dest,'x',compression=ZIP_DEFLATED) as archive:
        for name, raw in clips.items():
            archive.writestr(name, raw)
        archive.writestr('SHA256SUMS','\n'.join(hashes)+'\n')
        archive.writestr('index.html',page.replace('/*CLIPS*/[]',data))

if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('output',type=Path)
    cli.add_argument('clips',nargs='+',type=Path)
    args = cli.parse_args()
    build(args.clips,args.output)
