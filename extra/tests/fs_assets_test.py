"""Exercise packed UI, OTA headroom and 32 KiB staging on a disposable 4 MB layout."""
import gzip
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from littlefs import LittleFS
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from release_check import filesystem,ROOT
from fs_assets import prepare

with TemporaryDirectory() as td:
    root=Path(td)
    out=root/'ui'
    prepare(ROOT/'data',out)
    fs=LittleFS(block_size=4096,block_count=208,prog_size=256,read_size=256,cache_size=256)
    for asset in out.iterdir():
        if asset.suffix=='.gz' and asset.name.endswith('.js.gz'):
            assert gzip.decompress(asset.read_bytes())==(ROOT/'data'/asset.stem).read_bytes()
        if asset.is_file():
            with fs.open('/'+asset.name,'wb') as f:
                f.write(asset.read_bytes())
    image=root/'littlefs.bin'
    original=bytes(fs.context.buffer)
    image.write_bytes(original)
    assert filesystem(image)>=49152
    assert image.read_bytes()==original
    with fs.open('/test.json','wb') as f:
        while (fs.fs_stat().block_count-fs.used_block_count)>9:
            f.write(b'x'*4096)
            f.flush()
    image.write_bytes(fs.context.buffer)
    try:
        filesystem(image)
        raise AssertionError('Missing headroom accepted')
    except ValueError as e:
        assert '48 KiB' in str(e)
    src=root/'src'
    src.mkdir()
    (src/'a.js').write_text('test')
    (src/'a.js.gz').write_bytes(b'old')
    try:
        prepare(src,root/'invalid')
        raise AssertionError('Conflicting assets accepted')
    except ValueError as e:
        assert 'Conflicting' in str(e)
print('LittleFS: compressed assets, readback, full volume and stale gzip OK')
