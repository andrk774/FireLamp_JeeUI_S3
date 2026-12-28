"""Compare two offline captures of 10 WLED API requests. No default or synthetic baseline."""
import argparse
import json
from pathlib import Path

CASES=[
    ({'on':True},'on'), ({'on':False},'on'), ({'on':'t'},'on'),
    ({'bri':1},'bri'), ({'bri':128},'bri'), ({'bri':255},'bri'),
    ({'seg':[{'fx':1}]},'seg.0.fx'), ({'seg':[{'pal':1}]},'seg.0.pal'),
    ({'nl':{'on':True,'dur':10}},'nl.on'), ({'nl':{'on':False}},'nl.on'),
]


def compare(left,right):
    if len(left)!=len(CASES) or len(right)!=len(CASES):
        raise ValueError('Supply ten records per device')
    result=[]
    for i,(cmd,key) in enumerate(CASES):
        values=[]
        for side in (left,right):
            if json.dumps(side[i]['post'],sort_keys=True)!=json.dumps(cmd,sort_keys=True):
                raise ValueError('Different command sequence')
            state=side[i]['state']
            for name in key.split('.'):
                state=state[int(name) if name.isdigit() else name]
            values.append(state)
        result.append(dict(post=cmd,field=key,reference=values[0],lamp=values[1],
                           same=type(values[0])==type(values[1]) and values[0]==values[1]))
    return result


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('files',type=Path,nargs='*')
    a=p.parse_args()
    if not a.files:
        print(json.dumps([dict(post=cmd,state={}) for cmd,_ in CASES],indent=2))
    elif len(a.files)==2:
        print(json.dumps(compare(*(json.loads(path.read_text(encoding='utf8')) for path in a.files)),indent=2))
    else:
        p.error('Provide reference.json and lamp.json')
