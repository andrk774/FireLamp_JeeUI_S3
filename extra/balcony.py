"""Offline window clock, reed switch timer and two-point 5 V bench measurements.

Reads FireLamp-Balcony.html JSON. No packets unless --lamp and --apply are both
specified. Optional Pi sensors use gpiozero (reed on GPIO17) and smbus2 (two
ADS1115 boards), not the ESP32's onboard buses. See doc/BALCONY.md for wiring.
"""
import argparse
import json
import math
from pathlib import Path
import socket
import time

from fleet import local
from pixel_movie import packets


def read_plan(plan):
    if not isinstance(plan,dict) or plan.get('version') != 1:
        raise ValueError('Нужен JSON раскроя FireLamp с версией 1')
    sides=plan.get('sides')
    if not isinstance(sides,list) or len(sides)!=4 or not all(type(n) is int and n>0 for n in sides):
        raise ValueError('Неверные размеры сторон')
    total=sum(sides)
    if not 60 <= total <= 480 or total!=plan.get('total'):
        raise ValueError('Допустимо 60–480 LED по сумме четырёх сторон')
    if total>256 and not any(total%n==0 for n in range(2,33)):
        raise ValueError('Нельзя собрать одну строку из равных плиток FireLamp')
    return sides


def folded_addresses(plan):
    """Version 1 plans without per-piece metadata remain valid."""
    sides=read_plan(plan)
    if 'pieces' not in plan:
        return set()
    if not isinstance(plan['pieces'],list):
        raise ValueError('Неверный список секций')
    pos=0
    closed=set()
    for piece in plan['pieces']:
        if not isinstance(piece,dict) or type(piece.get('folded',False)) is not bool:
            raise ValueError('Неверное состояние секции')
        first,last=piece.get('first'),piece.get('last')
        if (type(first) is not int or type(last) is not int or first!=pos or
                not first<=last<sum(sides) or piece.get('count')!=last-first+1):
            raise ValueError('Нарушен порядок секций в раскрое')
        if piece.get('folded'):
            closed.update(range(first,last+1))
        pos=last+1
    if pos!=sum(sides):
        raise ValueError('Неполный список секций')
    return closed


def minute_address(sides,minute):
    return (sides[0]//2+minute*sum(sides)//60)%sum(sides)


class Vent:
    def __init__(self):
        self.start=None

    def update(self, opened, now):
        if not opened:
            self.start=None
        elif self.start is None:
            self.start=now
        return None if self.start is None else now-self.start


def render(sides,minute,age,closed=(),budget=None):
    # At most 12/255 per channel. No dependence on the controller's limiter.
    count=sum(sides)
    colors=[(0,0,0)]*count
    for tick in range(0,60,5):
        colors[minute_address(sides,tick)]=(0,0,2)
    if age is not None:
        for i in range(7):
            colors[(int(age*10)-i)%count]=(0,12-i,8-i)
    focus=minute_address(sides,minute)
    colors[focus]=(12,6,0)
    for i in closed:
        colors[i]=(0,0,0)
    if budget is not None:
        # First reserve enough channel units for the minute, then scale the rest.
        mark=sum(colors[focus])
        background=sum(map(sum,colors))-mark
        dim=min(1,max(0,budget-mark)/max(1,background))
        bright=min(1,budget/max(1,mark))
        colors=[tuple(int(c*(bright if i==focus else dim)) for c in rgb)
                for i,rgb in enumerate(colors)]
    return bytes(c for pixel in colors for c in pixel)


def voltage(data):
    # ADS1115 PGA ±4.096 V, 125 microvolts per count, 1:1 divider on each input.
    raw=int.from_bytes(bytes(data),'big',signed=True)
    if len(data)!=2 or not 0<=raw<=24000:
        raise ValueError('Напряжение вне диапазона стенда 0–6 В')
    return raw*0.00025


def measure(bus,dmm=None):
    # Start both single shots before waiting. MUX=000 (AIN0 − AIN1),
    # PGA=001 (±4.096 V), single shot, 128 samples/s, comparator disabled.
    addresses=(0x48,0x49)
    for addr in addresses:
        bus.write_i2c_block_data(addr,1,[0x83,0x83])
    time.sleep(.015)
    def read(addr):
        if bus.read_i2c_block_data(addr,1,2)!=[0x83,0x83]:
            raise ValueError('Проверьте готовность и адреса двух ADS1115')
        return voltage(bus.read_i2c_block_data(addr,0,2))
    return compare(read(0x48),read(0x49),dmm)


def compare(vin,end,dmm=None):
    if not all(math.isfinite(v) and 0<=v<=6 for v in (vin,end)):
        raise ValueError('Ожидаются измерения стенда 0–6 В')
    delta=round(vin-end,5)
    result={'vin_V':vin,'vend_V':end,'drop_V':delta}
    if dmm is not None:
        if not math.isfinite(dmm) or abs(dmm)>6:
            raise ValueError('Неверная контрольная разность')
        result.update(meter_V=dmm,error_V=round(abs(delta-dmm),5))
    return result


def channel_limit(plan,light_ma,amp_ma):
    if light_ma is None and amp_ma==0:
        return None
    ma=plan.get('ma')
    if type(ma) is not int or not 1<=ma<=150 or light_ma is None or not 0<=amp_ma<=light_ma<=10000:
        raise ValueError('Проверьте ток LED и бюджет 0–10000 мА. Резерв не выше бюджета.')
    # Pessimistically charge one full pixel's current for each full channel.
    return (light_ma-amp_ma)*255//ma


def play(args,sides,closed=(),budget=None):
    host=local(args.lamp) if args.lamp else None
    if host and host.split('.')[-1] in ('0','255'):
        raise ValueError('Укажите адрес одной лампы в локальной сети')
    button=None
    if args.reed:
        from gpiozero import Button
        # NC while closed: switch to ground, input is pulled high while open.
        button=Button(17,pull_up=True,bounce_time=.05)
    timer=Vent()
    start=time.monotonic()
    previous=None
    count=0
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
            while True:
                now=time.monotonic()
                if now-start>=args.duration:
                    break
                opened=not button.is_pressed if button else args.demo_open
                age=timer.update(opened,now)
                minute=time.localtime().tm_min if args.minute is None else args.minute
                frame=render(sides,minute,age,closed,budget)
                status=(minute, None if age is None else int(age))
                if status!=previous:
                    print(json.dumps({'minute':minute,'led':minute_address(sides,minute),
                                      'open_s':status[1],'open_min':None if age is None else int(age/60),
                                      'leds':len(frame)//3,'send':args.apply,
                                      'folded_leds':len(closed),'rgb_units':sum(frame)}),flush=True)
                    previous=status
                if args.apply:
                    for packet in packets(frame):
                        sock.sendto(packet,(host,4048))
                count+=1
                time.sleep(.1)
    finally:
        if button:button.close()
    return count


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='mode',required=True)
    clock=sub.add_parser('clock',help='Часы и проветривание')
    clock.add_argument('plan',type=Path)
    clock.add_argument('--duration',type=int,default=5)
    clock.add_argument('--minute',type=int,choices=range(60),metavar='0..59')
    clock.add_argument('--light-ma',type=int,help='Бюджет подсветки и звука сверх тока покоя, мА')
    clock.add_argument('--amp-ma',type=int,default=0,help='Резерв усилителя, мА')
    source=clock.add_mutually_exclusive_group()
    source.add_argument('--reed',action='store_true',help='Геркон на Raspberry Pi GPIO17')
    source.add_argument('--demo-open',action='store_true',help='Открытая створка на макете')
    clock.add_argument('--lamp',help='IPv4 конкретного контроллера FireLamp')
    clock.add_argument('--apply',action='store_true',help='Разрешить временную передачу DDP')
    meter=sub.add_parser('voltage',help='Отдельная проверка напряжения под стабильной нагрузкой')
    measurements=meter.add_mutually_exclusive_group(required=True)
    measurements.add_argument('--ads',action='store_true',help='Два ADS1115 на отдельной шине Pi')
    measurements.add_argument('--values',type=float,nargs=2,metavar=('ВХОД','КОНЕЦ'))
    meter.add_argument('--dmm',type=float,help='Контрольная разность по мультиметру, В')
    args=parser.parse_args()
    try:
        if args.mode=='voltage':
            if args.ads:
                from smbus2 import SMBus
                with SMBus(1) as bus: result=measure(bus,args.dmm)
            else: result=compare(*args.values,args.dmm)
            print(json.dumps(result))
        else:
            if bool(args.lamp)!=args.apply:
                parser.error('Для отправки укажите вместе --apply и --lamp. Без них работает макет.')
            if not 1<=args.duration<=86400:
                parser.error('Допустимая длительность 1–86400 секунд')
            plan=json.loads(args.plan.read_text(encoding='utf-8'))
            play(args,read_plan(plan),folded_addresses(plan),channel_limit(plan,args.light_ma,args.amp_ma))
    except (ValueError,OSError,ImportError) as error:
        parser.error(str(error))


if __name__=='__main__':
    main()
