from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import sys
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from pixel_movie import inspect, timeline, packets, compile_movie, pack, unpack

for mode in ('332','565'):
    source=(Path(__file__).resolve().parents[2]/'data/animations'/('test.'+mode)).read_bytes()
    assert inspect(source,mode)[:3]==(16,16,36)
    assert pack(unpack(source[3:],mode),mode)==source[3:]
    for invalid in (source[:-1],source+b'!',b''):
        try:inspect(invalid,mode)
        except ValueError:pass
        else:raise AssertionError('invalid size')
    with TemporaryDirectory() as d:
        path=Path(d)/'check.gif'
        a=Image.new('RGB',(5,4),'red')
        b=Image.new('RGB',(5,4),'blue')
        a.save(path,save_all=True,append_images=[b],duration=[100,200])
        dest=path.with_suffix('.'+mode)
        opts=SimpleNamespace(source=[path],fps=10,output=dest,size=(5,4),crop=False,
                             dither=True,direction='forward',estimate=True)
        compile_movie(opts)
        assert not dest.exists()
        opts.estimate=False
        compile_movie(opts)
        data=dest.read_bytes()
        assert inspect(data,mode)[:3]==(5,4,3)
        checked=list(unpack(data[3:],mode))
        assert checked[0]==(255,0,0) and checked[-1]==(0,0,255)
assert timeline(3,'bounce')==[0,1,2,1] and timeline(2,'reverse')==[1,0]
chunks=list(packets(bytes(1443)))
assert len(chunks)==2 and chunks[0][0]==64 and chunks[1][0]==65
assert int.from_bytes(chunks[1][4:8],'big')==1440
print('RGB, GIF timings, validation and DDP packet offsets OK')

from pixel_scenes import render, STYLES, date
for scene in STYLES:
    frames=list(render(scene,16,12,9,date(2026,1,1)))
    assert len(frames)==9 and all(len(frame)==384 for frame in frames)
    assert len(set(frames))>1, scene
print(len(STYLES),'animated scenes OK')
