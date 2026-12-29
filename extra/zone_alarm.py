"""Pair of independent dim wake zones. Run on Linux with FireLamp DDP. Default is a local preview."""
import argparse
import datetime as dt
import json
import math
from pathlib import Path
import socket
import statistics
import time
from zoneinfo import ZoneInfo
from timeplan import number,wall_time
from pixel_movie import packets
from fleet import local


def consensus(measurements,tolerance=.25):
    """Review independent NTP offsets in seconds. Never alter the system clock."""
    if not isinstance(measurements,dict) or len(measurements)<3 or not 0<tolerance<=2:
        raise ValueError('at least three independent server readings are required')
    if any(type(n) not in (int,float) or not math.isfinite(n) for n in measurements.values()):
        raise ValueError('invalid time reading')
    center=statistics.median(measurements.values())
    kept={k:v for k,v in measurements.items() if abs(v-center)<=tolerance}
    if len(kept)*2<=len(measurements) or max(kept.values())-min(kept.values())>tolerance*2:
        raise ValueError('no NTP majority')
    return {'offset':statistics.median(kept.values()),'excluded':sorted(set(measurements)-set(kept))}


def rtc(samples):
    """Compare [monotonic_ms,RTC_seconds] samples captured at startup before network sync."""
    if len(samples)<2 or len(samples)>10000:
        raise ValueError('expected a short startup trace')
    worst=0
    for (a,x),(b,y) in zip(samples,samples[1:]):
        if any(type(n) is not int for n in (a,x,b,y)) or b<=a or y<x:
            raise ValueError('clock went backwards')
        elapsed=(b-a)/1000
        if elapsed>=2 and x==y:
            raise ValueError('stalled RTC')
        worst=max(worst,abs((y-x)-elapsed))
    total=(samples[-1][0]-samples[0][0])/1000
    delta=samples[-1][1]-samples[0][1]
    if total<3 or delta<=0 or max(worst,abs(delta-total))>1.1:
        raise ValueError('RTC interval does not match timer')
    return {'seconds':total,'difference':delta-total}


class Zones:
    def __init__(self,config):
        self.zone=ZoneInfo(config['zone'])
        self.length=number(config['pixels'],2,480)
        self.alarms=config['alarms']
        number(len(self.alarms),2,2)
        occupied=set()
        for r in self.alarms:
            first=number(r['from'],0,self.length-1)
            count=number(r['count'],1,self.length-first)
            where=set(range(first,first+count))
            if occupied&where:
                raise ValueError('overlapping zones')
            occupied|=where
            number(r['seconds'],10,7200)
            number(r['peak'],1,40)
            number(r.get('fold',0),0,1)
            if not r.get('days') or not all(number(day,1,7) for day in r['days']):
                raise ValueError('empty weekday list')
            dt.datetime.strptime(r['at'],'%H:%M')

    def frame(self,ts):
        today=dt.datetime.fromtimestamp(ts,self.zone).date()
        image=bytearray(self.length*3)
        for rule in self.alarms:
            for day in (today,today-dt.timedelta(days=1)):
                if day.isoweekday() not in rule['days']:
                    continue
                at=wall_time(day,rule['at'],self.zone,rule.get('fold',0))
                if at is None:
                    continue
                phase=(ts-at.timestamp())/rule['seconds']
                if not 0<=phase<1:
                    continue
                level=rule['peak']*min(1,phase*1.5,(1-phase)*8)
                rgb=bytes([round(level),round(level*(.2+.52*phase)),round(level*.19*phase)])
                first=rule['from']*3
                image[first:first+rule['count']*3]=rgb*rule['count']
        return bytes(image)

    def launch(self,address):
        active=False
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as out:
            while True:
                frame=self.frame(time.time())
                lit=any(frame)
                if lit or active:
                    for packet in packets(frame):
                        out.sendto(packet,(address,4048))
                active=lit
                time.sleep(.2)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path)
    group=parser.add_mutually_exclusive_group()
    group.add_argument('--apply',type=local)
    group.add_argument('--time',type=dt.datetime.fromisoformat)
    group.add_argument('--clocks',action='store_true')
    opts=parser.parse_args()
    config=json.loads(opts.file.read_text(encoding='utf-8'))
    if opts.clocks:
        print(json.dumps({'ntp':consensus(config['ntp']),'rtc':rtc(config['rtc'])}))
    else:
        zones=Zones(config)
        if opts.apply:
            zones.launch(opts.apply)
        else:
            stamp=opts.time or dt.datetime.now(zones.zone)
            if not stamp.tzinfo:
                parser.error('include an explicit UTC offset')
            v=zones.frame(stamp.timestamp())
            print(json.dumps([v[i:i+3].hex() for i in range(0,len(v),3)]))
