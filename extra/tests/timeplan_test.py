from pathlib import Path
import sys
import json
import datetime as dt
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import timeplan as clock
from zoneinfo import ZoneInfo

def run():
    config=json.loads((Path(__file__).resolve().parents[2]/'profiles/timeplan.json').read_text())
    sec=clock.sunset(dt.date(2026,6,21),52.52,13.41,ZoneInfo('Europe/Berlin'))
    assert sec.hour==21 and 24<sec.minute<45
    assert clock.sunset(dt.date(2026,6,21),87,10,ZoneInfo('UTC')) is None
    result=clock.timeline(config,dt.date(2026,6,22))
    assert list(result.values())[-1]['rule']==4
    assert list(result.values())[-1]['cmd']=='off'
    assert not clock.timeline(config,dt.date(2027,1,1))
    config['rules']=[{'at':'02:30','effect':4,'level':7}]
    assert len(clock.timeline(config,dt.date(2026,10,25)))==1
    assert not clock.timeline(config,dt.date(2026,3,29))
    config['rules'][0]['effect']='100&on'
    try:clock.timeline(config,dt.date(2026,10,24))
    except ValueError: pass
    else: raise AssertionError()
    print('Sunset, polar day, priority, vacation, DST, sleep stages and schema passed')
if __name__=='__main__':run()
