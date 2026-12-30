from pathlib import Path
import sys
import json
import datetime as dt
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import timeplan as clock
from zoneinfo import ZoneInfo
from unittest import TestCase

def quiet_hours():
    allowed = [['UTC','08:00','21:00']]
    rule = dict(at='02:00', effect=2, level=20, allowed=allowed)
    def events(**overrides):
        return clock.timeline(dict(zone='UTC', rules=[dict(rule, **overrides)]), dt.date(2026,1,5))
    assert not events() and not events(off=False)
    assert next(iter(events(off=True).values()))['cmd'] == 'off'
    for value in ['false', 'true', 1, 0, None, {}, []]:
        with TestCase().assertRaises(ValueError):
            events(off=value)
    with TestCase().assertRaises(ValueError):
        events(replace={'from':'2030-01-01','through':'2030-02-01','rule':dict(rule,off='false')})

def ics_case():
    from care_calendar import reminders
    ics = '''begin:vevent
UiD:Room1
dtstart:20260101T120000
rrule:freq=daily;count=4
exdate;value=DATE-TIME:20260102T120000
summary:Dry Soil
end:vevent
begin:vevent
uid:Room1
recurrence-id:20260103T120000
status:cancelled
end:vevent
begin:vevent
uid:room1
recurrence-id:20260104T120000
status:cancelled
end:vevent'''
    assert reminders(ics, '2026-01') == [
        {'time':'2026-01-01T12:00:00', 'label':'Dry Soil'},
        {'time':'2026-01-04T12:00:00', 'label':'Dry Soil'}]
    with TestCase().assertRaises(ValueError):
        reminders(ics.replace('value=DATE-TIME','tzid=Europe/Berlin'), '2026-01')
    with TestCase().assertRaises(ValueError):
        reminders(ics.replace('summary:','SUMMARY:Other\nsummary:'), '2026-01')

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

def extended():
    from care_calendar import reminders
    D=dt.date.fromisoformat
    cfg={'zone':'Europe/Berlin'}
    def events(date='2026-06-22',days=1,**rule):
        cfg['rules']=[{'at':'08:30','effect':2,'level':10,**rule}]
        return list(clock.timeline(cfg,D(date),days).values())
    assert events('2026-10-25',at='02:30',fold=1)[0]['time'].endswith('+01:00')
    assert events('2026-10-25',at='02:30')[0]['time'].endswith('+02:00')
    report=clock.audit(cfg,2026)
    assert len(report['issues'])==2 and report['events']==364
    assert [e['time'][5:10] for e in events('2027-02-27',6,shift=['2027-02-27',2,2])]==['02-27','02-28','03-03','03-04']
    cfg['except']=['2026-06-30','2028-02-29']
    assert events(days=9,lastWorking=True)[0]['time'].startswith('2026-06-29')
    assert clock.audit(cfg,2028)['days']==366
    def leap_exceptions(year):
        return [v[0] for v in clock.audit(cfg,year)['issues'] if v[1]=='leap day exception']
    assert leap_exceptions(2027)==[]
    assert leap_exceptions(2028)==['2028-02-29']
    assert [e['time'][8:10] for e in events('2026-06-24',6,weekly=2)]==['29']
    cfg.update(latitude=87,longitude=10)
    assert events(at='dusk',fallback='19:15')[0]['time'][11:16]=='19:15'
    cfg.update(latitude=52.52,longitude=13.41)
    assert '22:1' in events(at='dusk')[0]['time'] or '22:2' in events(at='dusk')[0]['time']
    assert events(at='window',bearing=180,radius=10) and not events(at='window',bearing=0,radius=10)
    cfg.update(anchors={'night':'00:15'},bellDays={'2026-06-22':'short'},bells={'short':['07:00','08:00'],'normal':['07:00','08:15']})
    assert events(at='@night',offset=-30)[0]['time'][11:16]=='23:45'
    assert [e['time'][11:16] for e in events(days=2,at='lesson',lesson=2)]==['08:00','08:15']
    windows=[['Europe/Berlin','09:30','10:00'],['UTC','07:40','08:10']]
    assert not events(allowed=windows,maxWait=69)
    assert events(allowed=windows,maxWait=70)[0]['time'][11:16]=='09:40'
    assert not events(allowed=windows+[['UTC','12:00','13:30']],maxWait=720)
    sample=events(at='random',window=['08:15','08:50'])
    assert sample==events(at='random',window=['08:15','08:50']) and '08:15'<=sample[0]['time'][11:16]<='08:50'
    assert [e['cmd'] for e in events(days=3,replace={'from':'2026-06-23','through':'2026-06-23','rule':{'at':'12:00','off':True}})].count('off')==1
    cfg['rules']=[dict(at='22:00',effect=2,level=10,fade=[[20,0]]),dict(at='22:15',effect=3,level=8)]
    assert len(clock.timeline(cfg,D('2026-06-22')))==2
    assert events(at='23:45',dates=['2026-06-20'],offset=30,fade=[[1440,0]])[0]['cmd']=='off'
    ics='''BEGIN:VCALENDAR
BEGIN:VEVENT
UID:a
DTSTART:20260101T091500
SUMMARY:Полив
RRULE:FREQ=WEEKLY;COUNT=6
EXDATE:20260108T091500
END:VEVENT
BEGIN:VEVENT
UID:a
RECURRENCE-ID:20260122T091500
STATUS:CANCELLED
END:VEVENT
END:VCALENDAR'''
    assert [e['time'][8:10] for e in reminders(ics,'2026-01')]==['01','15','29']
    for bad in ['WEEKLY;INTERVAL=0','MONTHLY','WEEKLY;BYDAY=WE']:
        try: reminders(ics.replace('WEEKLY',bad),'2026-01')
        except ValueError: pass
        else: raise AssertionError(bad)
    print('Calendar and solar rules, ICS, collision cancellation, annual and DST previews passed')

if __name__=='__main__':
    extended()
    quiet_hours()
    ics_case()
