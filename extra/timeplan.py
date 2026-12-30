"""FireLamp timetable. Default is local simulation. --run uses a single private LAN lamp."""
import argparse
import http.client
import datetime as dt
import json
import math
import time
import random
import heapq
from collections import Counter
from pathlib import Path
from zoneinfo import ZoneInfo
import fleet

UTC=dt.timezone.utc

def solar(day, lat, lon):
    """Approximate equation of time and declination for a local date, no network lookup."""
    if not (-90 < lat < 90 and -180 <= lon <= 180):
        raise ValueError('invalid coordinates')
    a = 2 * math.pi / 365 * (day.timetuple().tm_yday - 1)
    eq = 229.18*(.000075+.001868*math.cos(a)-.032077*math.sin(a)-.014615*math.cos(2*a)-.040849*math.sin(2*a))
    decl = (.006918-.399912*math.cos(a)+.070257*math.sin(a)-.006758*math.cos(2*a)
            +.000907*math.sin(2*a)-.002697*math.cos(3*a)+.00148*math.sin(3*a))
    phi=math.radians(lat)
    return eq,decl,phi

def sunset(day, lat, lon, zone, zenith=90.833, rising=False):
    eq,decl,phi=solar(day,lat,lon)
    cos_h=math.cos(math.radians(zenith))/(math.cos(phi)*math.cos(decl))-math.tan(phi)*math.tan(decl)
    if abs(cos_h)>1:
        return None
    when=dt.datetime.combine(day,dt.time(),UTC)+dt.timedelta(minutes=round(720-4*lon-eq+(-4 if rising else 4)*math.degrees(math.acos(cos_h))))
    local=when.astimezone(zone)
    return (when+dt.timedelta(days=(day-local.date()).days)).astimezone(zone)

def number(value, low, high):
    if type(value) is not int or not low<=value<=high:
        raise ValueError(f'expected integer {low}..{high}')
    return value

def is_off(rule):
    value = rule.get('off', False)
    if type(value) is not bool:
        raise ValueError('off must be a JSON boolean')
    return value

def commands(rule):
    if is_off(rule):
        return [(0,'off')]
    effect=number(rule['effect'],0,65535)
    level=number(rule['level'],1,100)
    commands=[(0,f'effect={effect}&brtpct={level}&on')]
    for minutes, percent in rule.get('fade',[]):
        delay=number(minutes,1,1440)
        pct=number(percent,0,100)
        if delay<=commands[-1][0] or pct>=level:
            raise ValueError('fade must dim progressively')
        commands.append((delay,'brtpct='+str(pct) if pct else 'off'))
        level=pct
    return commands

def wall_time(date, clock, zone, fold=0, issues=None):
    wall = dt.datetime.strptime(clock, '%H:%M').time()
    plain = dt.datetime.combine(date, wall)
    first = plain.replace(tzinfo=zone)
    second = first.replace(fold=1)
    if first.astimezone(UTC).astimezone(zone).replace(tzinfo=None) != plain:
        if issues is not None:
            issues.append([str(date),clock,'missing hour'])
        return None
    if first.utcoffset() != second.utcoffset():
        if issues is not None:
            issues.append([str(date),clock,'repeated hour',fold])
        return second if fold else first
    return first

def active(date, rule, ignored):
    if date.isoformat() in ignored or date.isoweekday() not in rule.get('days',range(1,8)):
        return False
    if 'dates' in rule and date.isoformat() not in rule['dates']:
        return False
    if 'shift' in rule:
        start,work,rest = rule['shift']
        number(work,1,366)
        number(rest,1,366)
        if (date-dt.date.fromisoformat(start)).days % (work+rest) >= work:
            return False
    if rule.get('lastWorking'):
        if date.weekday() > 4:
            return False
        check=date+dt.timedelta(days=1)
        while check.month==date.month:
            if check.weekday()<5 and check.isoformat() not in ignored:
                return False
            check+=dt.timedelta(days=1)
    return True

def clock_minutes(value):
    stamp=dt.datetime.strptime(value,'%H:%M')
    return stamp.hour*60+stamp.minute

def permitted(instant, windows):
    for name,start,end in windows:
        local=instant.astimezone(ZoneInfo(name))
        at=60*local.hour+local.minute
        a,b=clock_minutes(start),clock_minutes(end)
        if not (a<=at<b if a<=b else at>=a or at<b):
            return False
    return True

def facade(date, lat, lon, zone, bearing, radius):
    """First illuminated minute. Compass degrees clockwise from north, unobstructed sky."""
    number(bearing,0,359)
    number(radius,1,90)
    eq,decl,phi=solar(date,lat,lon)
    start=int(dt.datetime.combine(date,dt.time(),zone).timestamp())//60
    end=int(dt.datetime.combine(date+dt.timedelta(days=1),dt.time(),zone).timestamp())//60
    for minute in range(start,end):
        h=math.radians((minute%1440+eq+4*lon)/4-180)
        altitude=math.sin(phi)*math.sin(decl)+math.cos(phi)*math.cos(decl)*math.cos(h)
        if altitude<=0:
            continue
        az=180+math.degrees(math.atan2(math.sin(h),math.cos(h)*math.sin(phi)-math.tan(decl)*math.cos(phi)))
        if abs((az-bearing+180)%360-180)<=radius:
            return dt.datetime.fromtimestamp(minute*60,zone)
    return None

def moment(config,rule,date,zone,issues):
    label=rule['at']
    if label in ('sunset','dusk','dawn','sunrise','window'):
        args=(date,config['latitude'],config['longitude'],zone)
        if label=='window':
            when=facade(*args,rule['bearing'],rule.get('radius',45))
        else:
            when=sunset(*args,zenith=96 if label in ('dusk','dawn') else 90.833,
                       rising=label in ('dawn','sunrise'))
        if when or 'fallback' not in rule:
            return when
        label=rule['fallback']
    elif label=='random':
        a,b=map(clock_minutes,rule['window'])
        if b<a:
            raise ValueError('random interval must fit in a day')
        seed=f"{config.get('seed','FireLamp')}:{date}:{rule.get('name','')}:{a}:{b}"
        minute=random.Random(seed).randint(a,b)
        label=f'{minute//60:02d}:{minute%60:02d}'
    elif label=='lesson':
        grid=config['bellDays'].get(str(date),config.get('defaultBell','normal'))
        times=config['bells'][grid]
        label=times[number(rule['lesson'],1,len(times))-1]
    elif label.startswith('@'):
        label=config['anchors'][label[1:]]
    return wall_time(date,label,zone,number(rule.get('fold',0),0,1),issues)

def timeline(config, day, days=1, issues=None):
    zone=ZoneInfo(config['zone'])
    ignored={dt.date.fromisoformat(s).isoformat() for s in config.get('except',[])}
    result={}
    start=dt.datetime.combine(day,dt.time(),zone)
    end=start+dt.timedelta(days=number(days,1,366))
    rules=config['rules']
    number(len(rules),0,100)
    # Reject unsafe types even in replacement rules outside the current preview.
    for base in rules:
        is_off(base)
        if 'replace' in base:
            is_off(base['replace']['rule'])
    # Recompute the entire ISO week so the result does not depend on preview length.
    # Include the preceding Sunday for fades after midnight and positive offsets.
    pending=[]
    for offset in range(-day.weekday()-2,days+2):
        date=day+dt.timedelta(days=offset)
        for i,base in enumerate(rules):
            rule=base
            if 'replace' in base:
                substitute=base['replace']
                a,b=[dt.date.fromisoformat(substitute[k]) for k in ('from','through')]
                if b<a:
                    raise ValueError('empty replacement period')
                if a<=date<=b:
                    rule=substitute['rule']
            stages=commands(rule)
            priority=number(rule.get('priority',0),0,100)
            if not active(date,rule,ignored):
                continue
            report=issues if day<=date<end.date() else None
            when=moment(config,rule,date,zone,report)
            if when is None:
                continue
            at=int(when.timestamp())//60+number(rule.get('offset',0),-720,720)
            windows=rule.get('allowed',[])
            if windows and not is_off(rule):
                latest=at+number(rule.get('maxWait',0),0,720)
                while at<=latest and not permitted(dt.datetime.fromtimestamp(at*60,UTC),windows):
                    at+=1
                if at>latest:
                    if report is not None:
                        report.append([str(date),i+1,'no common time',windows])
                    continue
            if dt.datetime.fromtimestamp(at*60,zone).date().isoformat() in ignored:
                continue
            heapq.heappush(pending,(at,-priority,i,0,date,stages,rule))
    repeats={}
    last=None
    while pending:
        at,negative,i,stage,date,stages,rule=heapq.heappop(pending)
        local=dt.datetime.fromtimestamp(at*60,zone)
        if local>=end or local.date().isoformat() in ignored:
            continue
        if stage and last!=(i,at-stages[stage][0]):
            continue  # Cancel remaining fade when another scene takes over.
        if at in result:
            if issues is not None and local>=start:
                issues.append([local.isoformat(),i+1,'superseded',result[at]['rule']])
            continue
        if not stage:
            if 'weekly' in rule:
                key=(local.date().isocalendar()[:2],rule.get('quotaGroup',i))
                if repeats.get(key,0)>=number(rule['weekly'],1,100):
                    continue
                repeats[key]=repeats.get(key,0)+1
            last=(i,at)
        result[at]=dict(time=local.isoformat(),priority=-negative,rule=i+1,cmd=stages[stage][1])
        if stage+1<len(stages):
            following=at+stages[stage+1][0]-stages[stage][0]
            heapq.heappush(pending,(following,negative,i,stage+1,date,stages,rule))
    return {k:v for k,v in result.items() if k>=start.timestamp()/60}

def audit(config,year):
    issues=[]
    first=dt.date(year,1,1)
    days=(dt.date(year+1,1,1)-first).days
    for date in config.get('except',[]):
        if date.startswith(f'{year:04d}-') and date.endswith('-02-29'):
            issues.append([date,'leap day exception'])
    plan=timeline(config,first,days,issues)
    counts=Counter(event['rule'] for event in plan.values())
    for i in range(len(config['rules'])):
        if not counts[i+1]:
            issues.append([i+1,'no events'])
    return {'year':year,'days':days,'events':len(plan),'byRule':counts,'issues':issues}

def run(config,host,journal,dispatch=None,on_ready=None):
    zone=ZoneInfo(config['zone'])
    host=fleet.local(host)
    if len(config['rules'])>100:
        raise ValueError('too many rules')
    state=json.loads(journal.read_text()) if journal.exists() else {}
    if not isinstance(state,dict) or any(type(v) is not int or v<0 for v in state.values()):
        raise ValueError('invalid schedule journal')
    until=state.get(host,0)
    date=None
    while True:
        now=int(time.time())//60
        today=dt.datetime.fromtimestamp(now*60,zone).date()
        if date!=today:
            date=today
            plan=timeline(config,date)
            if on_ready is not None:
                on_ready()
                on_ready=None
        if now>until and now in plan:
            # Commit before dispatch to avoid duplicate on a timeout or restart.
            state[host]=until=now
            pending=journal.with_suffix('.pending')
            pending.write_text(json.dumps(state))
            pending.replace(journal)
            try:
                (dispatch or fleet.request)(host,'/cmd?'+plan[now]['cmd'])
                print(plan[now]['time'],'OK',flush=True)
            except (OSError,RuntimeError,http.client.HTTPException,ValueError):
                print(plan[now]['time'],'connection failed, no retry',flush=True)
        time.sleep(2)

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('file',type=Path)
    cli.add_argument('--date',type=dt.date.fromisoformat)
    cli.add_argument('--days',type=int,default=1)
    cli.add_argument('--audit-year',type=int)
    cli.add_argument('--run',metavar='LAN_IP')
    cli.add_argument('--journal',type=Path,default=Path.home()/'.firelamp-minutes.json')
    args=cli.parse_args()
    config=json.loads(args.file.read_text(encoding='utf-8'))
    if args.audit_year is not None:
        if args.run or args.date or args.days!=1:
            cli.error('use --audit-year alone')
        print(json.dumps(audit(config,number(args.audit_year,1971,9997)),indent=2))
    elif args.run:
        if args.date or args.days!=1:cli.error('do not combine a simulation with --run')
        run(config,args.run,args.journal)
    else:
        now=args.date or dt.datetime.now(ZoneInfo(config['zone'])).date()
        print(json.dumps(list(timeline(config,now,number(args.days,1,366)).values()),indent=2))
