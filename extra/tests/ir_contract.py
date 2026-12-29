"""Stable wire indices for saved NVS profiles, EmbUI and both Handsets clients."""
import re
from pathlib import Path

root=Path(__file__).resolve().parents[2]
ir=root/'src/modules/irremote'

def indices():
    body=(ir/'irremote.hpp').read_text().split('enum class action_t : uint8_t {')[1].split('count')[0]
    identifiers=re.findall(r'\b[a-zA-Z][a-zA-Z0-9]*\b',re.sub(r'^#.*','',body,flags=re.M))
    strings=(ir/'irremote.cpp').read_text().split('action_names = {')[1].split('};')[0]
    return identifiers,re.findall(r'"([^"]+)"',strings)

def ui(source):
    return source.split("const labels='")[1].split("'")[0].split('|')

if __name__=='__main__':
    rows=[line.split('|') for line in Path(__file__).with_suffix('.txt').read_text().splitlines()]
    assert len(rows)==43
    ids,embui,client=map(list,zip(*rows))
    assert indices()==(ids,embui),'Action enum / firmware labels changed'
    for folder in ('data','android/FireLampRemote/app/src/main/assets'):
        source=(root/folder/'ir.js').read_text()
        assert ui(source)==client,folder
        assert source.split("const actions='")[1].split("'")[0].split('|')==ids,folder
    print('43 action identifiers, firmware labels and both clients agree')
