"""Convert a local, floating-time care calendar to non-executable reminders for one month."""
import argparse
import calendar
import datetime as dt
import json
from pathlib import Path
import re


def stamp(text):
    if not re.fullmatch(r'\d{8}(?:T\d{6})?', text):
        raise ValueError('expected floating local date or time without a zone')
    return dt.datetime.strptime(text, '%Y%m%dT%H%M%S' if 'T' in text else '%Y%m%d')


def reminders(content, month, limit=100):
    if len(content)>512*1024 or not 1<=limit<=100:
        raise ValueError('input or limit too large')
    start=dt.datetime.strptime(month,'%Y-%m')
    end=start+dt.timedelta(days=calendar.monthrange(start.year,start.month)[1])
    rows=re.sub(r'\r?\n[ \t]', '', content).splitlines()
    events=[]
    event=None
    cancelled=set()
    for row in rows:
        # iCalendar names and enum tokens are case insensitive. Keep UID and text intact.
        field,_,value=row.partition(':')
        fields=field.split(';')
        key=fields[0].upper()
        if key=='BEGIN' and value.upper()=='VEVENT':
            if event is not None or len(events)>=500:
                raise ValueError('bad VEVENT count or nesting')
            event={'except':set()}
        elif key=='END' and value.upper()=='VEVENT':
            if event is None:
                raise ValueError('unexpected END')
            if 'RECURRENCE-ID' in event:
                if event.get('STATUS')!='CANCELLED' or not event.get('UID'):
                    raise ValueError('only cancelled overrides with a UID are supported')
                cancelled.add((event['UID'],stamp(event['RECURRENCE-ID'])))
            elif event.get('STATUS')!='CANCELLED':
                events.append(event)
            event=None
        elif event is not None:
            if key in ('BEGIN','END','RDATE','EXRULE') or any(
                    item.partition('=')[0].upper()=='TZID' for item in fields[1:]):
                raise ValueError('unsupported calendar feature '+field)
            if key=='EXDATE':
                event['except'].update(map(stamp,value.split(',')))
            elif key in ('DTSTART','RRULE','STATUS','SUMMARY','UID','RECURRENCE-ID'):
                if key in event:
                    raise ValueError('duplicate '+key)
                event[key]=value.upper() if key in ('STATUS','RRULE') else value
    if event is not None:
        raise ValueError('incomplete VEVENT')
    result=[]
    for event in events:
        first=stamp(event['DTSTART'])
        rule=dict(x.split('=',1) for x in event.get('RRULE','FREQ=DAILY;COUNT=1').split(';'))
        if set(rule)-{'FREQ','COUNT','UNTIL','INTERVAL'} or rule.get('FREQ') not in ('DAILY','WEEKLY'):
            raise ValueError('only daily or weekly recurrence from DTSTART is supported')
        step=(7 if rule['FREQ']=='WEEKLY' else 1)*int(rule.get('INTERVAL',1))
        count=int(rule.get('COUNT',10**8))
        until=stamp(rule['UNTIL']) if 'UNTIL' in rule else end
        if not 1<=step<=3660 or count<1:
            raise ValueError('invalid interval or count')
        for day in range((end-start).days):
            at=(start+dt.timedelta(days=day)).replace(hour=first.hour,minute=first.minute,second=first.second)
            gap=(at-first).days
            if gap<0 or gap%step or gap//step>=count or at>until:
                continue
            if at in event['except'] or (event.get('UID'),at) in cancelled:
                continue
            result.append({'time':at.isoformat(),'label':event.get('SUMMARY','Уход')[:120]})
            if len(result)>limit:
                raise ValueError('too many reminders in selected month')
    return sorted(result,key=lambda r:r['time'])


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path)
    parser.add_argument('month',help='YYYY-MM')
    opts=parser.parse_args()
    if opts.file.stat().st_size>512*1024:
        parser.error('calendar exceeds 512 KiB')
    print(json.dumps(reminders(opts.file.read_text(encoding='utf-8-sig'),opts.month),ensure_ascii=False,indent=2))
