"""FireLamp timetable. Default is local simulation. --run uses a single private LAN lamp."""
import argparse
import datetime as dt
import json
import math
import time
import urllib.parse
from pathlib import Path
from zoneinfo import ZoneInfo
import fleet

UTC=dt.timezone.utc

def sunset(day, lat, lon, zone):
    """Approximate apparent sunset for a local date, no network lookup."""
    if not (-90 < lat < 90 and -180 <= lon <= 180):
        raise ValueError('invalid coordinates')
    a = 2 * math.pi / 365 * (day.timetuple().tm_yday - 1)
    eq = 229.18*(.000075+.001868*math.cos(a)-.032077*math.sin(a)-.014615*math.cos(2*a)-.040849*math.sin(2*a))
    decl = (.006918-.399912*math.cos(a)+.070257*math.sin(a)-.006758*math.cos(2*a)
            +.000907*math.sin(2*a)-.002697*math.cos(3*a)+.00148*math.sin(3*a))
    phi=math.radians(lat)
    cos_h=math.cos(math.radians(90.833))/(math.cos(phi)*math.cos(decl))-math.tan(phi)*math.tan(decl)
    if abs(cos_h)>1:
        return None
    when=dt.datetime.combine(day,dt.time(),UTC)+dt.timedelta(minutes=round(720-4*lon-eq+4*math.degrees(math.acos(cos_h))))
    local=when.astimezone(zone)
    return (when+dt.timedelta(days=(day-local.date()).days)).astimezone(zone)

def number(value, low, high):
    if type(value) is not int or not low<=value<=high:
        raise ValueError(f'expected integer {low}..{high}')
    return value

def commands(rule):
    if rule.get('off') is True:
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

def timeline(config, day, days=1):
    zone=ZoneInfo(config['zone'])
    ignored=set(config.get('except',[]))
    result={}
    start=dt.datetime.combine(day,dt.time(),zone)
    end=start+dt.timedelta(days=days)
    for offset in range(-1,days+1):
        date=day+dt.timedelta(days=offset)
        if date.isoformat() in ignored:
            continue
        for i,rule in enumerate(config['rules']):
            if date.isoweekday() not in rule.get('days',range(1,8)):
                continue
            if rule['at']=='sunset':
                when=sunset(date,config['latitude'],config['longitude'],zone)
                if when is None:
                    continue
            else:
                wall=dt.datetime.strptime(rule['at'],'%H:%M').time()
                when=dt.datetime.combine(date,wall,zone).replace(fold=0)
                if when.astimezone(UTC).astimezone(zone).time()!=wall:
                    continue  # missing hour on spring change
            priority=number(rule.get('priority',0),0,100)
            for minute,cmd in commands(rule):
                at=int(when.timestamp())//60+minute+number(rule.get('offset',0),-120,120)
                local=dt.datetime.fromtimestamp(at*60,zone)
                if not start<=local<end or local.date().isoformat() in ignored:
                    continue
                if at not in result or priority>result[at]['priority']:
                    result[at]=dict(time=local.isoformat(),priority=priority,rule=i+1,cmd=cmd)
    return dict(sorted(result.items()))

def run(config,host,journal):
    zone=ZoneInfo(config['zone'])
    host=fleet.local(host)
    if len(config['rules'])>100:
        raise ValueError('too many rules')
    state=json.loads(journal.read_text()) if journal.exists() else {}
    until=state.get(host,0)
    date=None
    while True:
        now=int(time.time())//60
        today=dt.datetime.fromtimestamp(now*60,zone).date()
        if date!=today:
            date=today
            plan=timeline(config,date)
        if now>until and now in plan:
            # Commit before dispatch to avoid duplicate on a timeout or restart.
            state[host]=until=now
            pending=journal.with_suffix('.pending')
            pending.write_text(json.dumps(state))
            pending.replace(journal)
            try:
                fleet.request(host,'/cmd?'+plan[now]['cmd'])
                print(plan[now]['time'],'OK',flush=True)
            except (OSError,RuntimeError):
                print(plan[now]['time'],'connection failed, no retry',flush=True)
        time.sleep(2)

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('file',type=Path)
    cli.add_argument('--date',type=dt.date.fromisoformat)
    cli.add_argument('--days',type=int,default=1)
    cli.add_argument('--run',metavar='LAN_IP')
    cli.add_argument('--journal',type=Path,default=Path.home()/'.firelamp-minutes.json')
    args=cli.parse_args()
    config=json.loads(args.file.read_text(encoding='utf-8'))
    if args.run:
        if args.date or args.days!=1:cli.error('do not combine a simulation with --run')
        run(config,args.run,args.journal)
    else:
        now=args.date or dt.datetime.now(ZoneInfo(config['zone'])).date()
        print(json.dumps(list(timeline(config,now,number(args.days,1,366)).values()),indent=2))
