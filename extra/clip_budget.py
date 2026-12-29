"""Estimate the indexed versus RGB payload of a local FireLamp Lite clip."""
import argparse
import collections
import json
from pathlib import Path

from pixel_movie import unpack, inspect


def compare(blob,mode,limit):
    if limit not in (2,4,16,256):
        raise ValueError('palette: 2, 4, 16 or 256 colors')
    w,h,n,_=inspect(blob,mode)
    freq=collections.Counter(unpack(blob[3:],mode))
    # Weighted median cut. Color bounds remain deterministic even for tied counts.
    boxes=[list(freq)]
    def span(colors):
        return max((max(c[i] for c in colors)-min(c[i] for c in colors),i) for i in range(3))
    def score(colors):
        return span(colors)[0]*sum(freq[c] for c in colors)
    while len(boxes)<min(limit,len(freq)):
        box=max(boxes,key=score)
        boxes.remove(box)
        channel=span(box)[1]
        box.sort(key=lambda c:c[channel])
        target=sum(freq[c] for c in box)/2
        for j,c in enumerate(box[:-1],1):
            target-=freq[c]
            if target<=0:break
        boxes.extend((box[:j],box[j:]))
    palette=[]
    worst=total=0
    for group in boxes:
        count=sum(freq[c] for c in group)
        mean=tuple(round(sum(c[i]*freq[c] for c in group)/count) for i in range(3))
        palette.append(bytes(mean).hex())
        for color in group:
            error=[abs(a-b) for a,b in zip(color,mean)]
            worst=max(worst,*error)
            total+=freq[color]*sum(error)
    bits=max(1,(len(palette)-1).bit_length())
    cells=w*h*n
    return {'geometry':[w,h,n],'originalFileBytes':len(blob),'fullRGBBytes':3+cells*3,
            'indexedBytes':3+1+3*len(palette)+(bits*cells+7)//8,'indexBits':bits,
            'meanChannelError':round(total/(3*cells),4),'peakChannelError':worst,'palette':palette}


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('clip',type=Path)
    opt=cli.parse_args()
    mode=opt.clip.suffix[1:]
    if opt.clip.stat().st_size>33554433:cli.error('file too large')
    data=opt.clip.read_bytes()
    print(json.dumps([compare(data,mode,num) for num in (2,4,16,256)],indent=2))
