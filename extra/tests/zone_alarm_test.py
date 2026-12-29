import datetime as dt
import json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'extra'))
from zone_alarm import Zones,consensus,rtc
cfg=json.loads((root/'profiles/zones.json').read_text())
zones=Zones(cfg)
def frame(clock):
    return zones.frame(dt.datetime.fromisoformat('2027-01-04T'+clock+':00+05:00').timestamp())
a=frame('06:53')
b=frame('07:38')
assert any(a[:90]) and not any(a[90:]) and not any(b[:90]) and any(b[90:])
assert not any(frame('07:15')) and max(b)<=28
assert consensus({'a':.1,'b':.2,'c':12})['excluded']==['c']
assert rtc([[10,123],[4010,127]])['difference']==0
cfg['alarms'][1]['from']=28
for test in [lambda: Zones(cfg),lambda: consensus({'a':-2,'b':0,'c':5}),lambda: rtc([[0,1],[4000,1]]),lambda:rtc([[0,1],[2500,3],[4000,9]])]:
    try:test()
    except ValueError:pass
    else:raise AssertionError()
print('Independent wake zones, black interval, NTP outliers and stalled RTC passed')
