"""Test the bundled weekday and weekend schedules using CronoS."""
from datetime import date, datetime
from pathlib import Path
import sys
import os
import time

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from cron_preview import preview, ROOT

os.environ['TZ']='UTC'
time.tzset()
file=ROOT/'data/omnicron.json'
assert not preview(file)
assert len(preview(file,examples=True))==10
for day,size,expected in [(4,68,[(5,'09:00')]),(5,116,[(4,'23:35')])]:
    events=preview(file,date(2026,1,day),True)
    assert len(events)==size
    assert [(i,datetime.fromtimestamp(t).strftime('%H:%M')) for t,i,_,_ in events if i in (4,5)]==expected
print('CronoS: sample rules, next ten, Sunday and Monday OK')
