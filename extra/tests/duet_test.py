from pathlib import Path
import io
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from duet import Duet, nearest
from PIL import Image

def lines(show,i):
    a,b=show.frame(i)
    return a[::3],b[::3]

show=Duet('relay',(4,6),(False,True))
assert lines(show,3)==(bytes([0,0,0,32]),bytes(6))
assert lines(show,4)==(bytes(4),bytes([0,0,0,0,0,32]))
assert lines(show,9)[1][0]==32
show=Duet('canon',(15,15),lag=3)
assert all(lines(show,i)[0]==lines(show,i+3)[1] for i in range(15))
show=Duet('dialog',(14,14),lag=4)
for t in range(show.period):
    a,b=map(any,lines(show,t))
    assert not (a and b) and (a or b)==(t%18<14)
show=Duet('handoff',(10,10))
assert abs(show.part(9,0)[0]-show.part(10,0)[0])<.5
assert show.part(9,0)[1]!=show.part(10,0)[1]
out=io.BytesIO()
show.preview(out)
assert Image.open(out).width>=21
clock=[0]
def advance(delta):clock[0]+=delta
sent=[]
hosts=['192.168.2.2','192.168.2.3']
show.play(hosts,10,lambda data,dest:sent.append((data,dest,clock[0])),lambda:clock[0],advance)
assert len(sent)==(show.period+1)*2 and all(not any(r[0][10:]) for r in sent[-2:])
assert sent[8][2]==sent[9][2]==.4
for invalid in (hosts[:1],hosts[:1]*2,[hosts[0],'1.1.1.1']):
    try:show.play(invalid,10,None)
    except ValueError:pass
    else:raise AssertionError(invalid)
red,delta=nearest([53.2408,80.0925,67.2032])
assert red==b'\xff\x00\x00' and delta<.001
color,delta=nearest([120,0,0])
assert color==bytes([255]*3) and abs(delta-20)<.001
print('Duet: four scores, seam, quiet gaps, DDP, simulated time, CIE76 OK')
