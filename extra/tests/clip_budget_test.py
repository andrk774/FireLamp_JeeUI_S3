from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from clip_budget import compare
for mode in ('332','565'):
    clip=bytes([32,8,1])+bytes(range(256))
    if mode=='565':
        clip=clip[:3]+b''.join(bytes([i,i]) for i in range(256))
    exact=compare(clip,mode,256)
    assert exact['meanChannelError']==0 and exact['peakChannelError']==0
    tiny=compare(clip,mode,4)
    assert tiny['indexedBytes']==80 and tiny['peakChannelError']>0
    assert compare(bytes([8,8,1])+bytes(64*(1+(mode=='565'))),mode,16)['peakChannelError']==0
print('Indexed palette size and loss on RGB565 and RGB332 passed')
