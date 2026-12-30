"""Feed actual endpoint events to Gateway.accept with its HTTP lamp double."""
import json
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/'tests'))
from lamp_gateway_test import CFG, Lamp, gateway

events=json.load(sys.stdin)
lamp=Lamp()
lamp.state['on']=False
db=sqlite3.connect(':memory:')
online=True

def fetch(*args,**kwargs):
    if not online:
        raise TimeoutError('simulated link loss')
    return lamp(*args,**kwargs)

gw=gateway.Gateway(CFG,db,lambda *args:None,fetch)
def deliver(e):
    return gw.accept('matter',json.dumps(e),now=e['ts'])

assert len(events)==4 and len({e['id'] for e in events})==4
for event in events[:3]:
    assert deliver(event)['result']=='confirmed'
    assert lamp.state['on'] and lamp.state['bri']==round(event['data']['level']*255/254)
assert lamp.status['showRGB']==int.from_bytes(bytes(events[2]['data']['rgb']),'big')
before=len(lamp.posts)
assert deliver(events[2])['duplicate'] and len(lamp.posts)==before
online=False
assert deliver(events[3])['result']=='uncertain'
online=True
assert deliver(events[3])['duplicate'] and lamp.state['on']
assert deliver(dict(events[3],id='fresh_off'))['result']=='confirmed'
assert not lamp.state['on']
db.close()
print('power, brightness, color, duplicate, disconnect and fresh command OK')
