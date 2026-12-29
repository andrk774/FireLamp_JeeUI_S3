"""Generate the printable wiring atlas and GitHub diagrams from the same pin lists."""
from pathlib import Path
from wiring_pins import validate
import argparse
from html import escape
from textwrap import wrap
from xml.etree import ElementTree as ET

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1]/'doc'/'wiring')
out = parser.parse_args().output
out.mkdir(exist_ok=True)
index = ['# Подключение FireLamp', '',
         'Примеры для ESP32-S3 N16R8 и ESP32-WROOM-32. Это логические соединения по маркировке, порядок контактов на разъёме может отличаться.',
         '', '[Открыть файл для скачивания и печати](atlas.html) · [Обучить ИК-пульт](../IR.md)', '']
intro = [
    'Отключите питание и USB. Сверьте распиновку именно вашей платы. Подключайте по одному модулю. Назначьте показанные GPIO в настройках. Первыми проверьте общий GND и напряжение сигналов.',
    'ESP32 допускает логику 3,3 В. Не подавайте 5 В на GPIO. Красный провод обозначает отдельную линию 5 В, оранжевый — 3,3 В, серый — общую землю. Не соединяйте выходы разных источников питания.',
    'Питайте светодиоды от отдельного БП через предохранители по сечению провода. Не пропускайте ток ленты через плату или USB. Начинайте с яркости 5 %. Для расчёта тока см. инструкцию «Балкон».',
    'Общая схема показывает один совместимый комплект. Остальные карточки — отдельные варианты. Перед совмещением проверьте занятость GPIO, I²S, питание и адреса I²C. HUB75 заменяет WS2812B.',
    'На S3 N16R8 не занимайте линии памяти 26–37 и USB 19/20. Назначьте I²C на 8 и 9 до подключения TM1637 и ключа питания. На LOLIN S3 стандартные I²C 42 и 41 конфликтуют с этими примерами. Для классической ESP32 примеры рассчитаны на WROOM без PSRAM. GPIO 34–39 работают только на вход, без внутренних подтяжек.',
    'На I²C подключайте модули параллельно, с общей землёй и подтяжками к 3,3 В. Учитывайте суммарное сопротивление подтяжек. Показаны готовые платы с подходящим питанием, не голые микросхемы.',
    'Пометка Pro означает поддержку в esp32S3_16MiB. На обычной плате такая карточка показывает лишь электрическое подключение для разработки. Lite исключает микрофон, расширенный ИК-редактор и радио на плате.'
]
index += intro+['']
html=['''<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FireLamp · Атлас подключения</title>
<style>body{background:#0e1827;color:#eff6ff;font:17px/1.5 system-ui;max-width:940px;padding:16px;margin:auto}a{color:#63e9cc}nav{display:flex;gap:20px;flex-wrap:wrap}svg{width:100%;height:auto;display:block;margin:22px auto;break-inside:avoid}article{break-inside:avoid}@media print{body{color:#123;background:white}a{color:inherit}svg{max-height:23cm;print-color-adjust:exact}}</style>
<h1>FireLamp · Атлас подключения</h1><nav><a href="#s3">ESP32-S3 N16R8</a><a href="#classic">ESP32 WROOM</a></nav>''']
html += ['<p>'+p+'</p>' for p in intro]
for pro,board,slug in [(True,'ESP32-S3 N16R8','s3'),(False,'ESP32 WROOM','classic')]:
    items=[]
    def add(name,title,wires,note):
        validate(slug, name, wires)
        items.append((name,title,wires,note))
    def pins(nums,labels):
        return [('GPIO '+str(n),s) for n,s in zip(nums,labels.split('|'),strict=True)]
    low=[('3V3','VCC'),('GND','GND')]
    high=[('БП 5 В','5V'),('Общий GND','GND')]
    led,ir,button,a,b,sda,scl=(18,7,10,11,12,8,9) if pro else (18,27,32,25,26,21,22)
    bus=pins([sda,scl],'SDA|SCL')
    amp=[4,5,6] if pro else [14,13,23]
    mic=[13,14,15] if pro else [14,13,34]
    group=high[:1]+[('3V3','ИК + датчики'),('Общий GND','Все GND')]
    ports=[led,ir,button,a,b,sda,scl]+(amp if pro else [])
    group+=pins(ports,'Буфер → WS DIN|HX1838 S|Кнопка SW|Энкодер A|Энкодер B|I²C SDA|I²C SCL'+('|MAX BCLK|MAX LRC|MAX DIN' if pro else ''))
    group[0]=('БП 5 В','LED + буфер'+(' + MAX' if pro else ''))
    add('kit','Общая сборка',group,'Питание контроллера по USB. Детали буфера, кнопки и питания каждого модуля см. ниже. Сначала настройте ленту, затем ИК, органы управления и датчики.')
    add('hx1838','TZT HX1838 · ИК 38 кГц',[('3V3','+ / VCC'),('GND','− / GND'),('GPIO '+str(ir),'S / OUT')],'Проверьте надписи на модуле и допустимость питания 3,3 В. Не ориентируйтесь на цвет шлейфа. Включите модуль ИК и сохраните GPIO '+str(ir)+'. '+('Выберите HX1838 · 17 в редакторе.' if pro else 'Обучите NEC в настройках модуля.'))
    add('strip','WS2812B · лента и матрица',high+pins([led],'74AHCT125 · 1A')+[('Буфер 1Y','330 Ω → DIN'),('БП 5 В','Буфер VCC'),('Общий GND','Буфер GND, /1OE'),('Общий GND','10 кΩ → вход 1A')],'Вход DIN по стрелке. 100 нФ у VCC буфера, 500–1000 мкФ ≥ 10 В у ленты с правильной полярностью. Неиспользуемые входы буфера зафиксируйте. Если питание ленты отключается отдельно, отключайте выход буфера через /1OE до выключения. На схеме лента и буфер питаются вместе.')
    hub=[4,5,6,7,8,9,10,11,12,13,14,15,16,17] if pro else [13,14,16,17,18,19,21,22,23,25,26,27,32,33]
    add('hub75','HUB75 · отдельный вариант',high+pins(hub,'R1|G1|B1|R2|G2|B2|A|B|C|D|E|LAT|OE|CLK'),'Для 14 сигналов нужны два 74AHCT245. Питание 5 В, направление A → B от платы к IN панели, DIR на 5 В, /OE буферов на GND. OE панели — сигнал GPIO. Зафиксируйте неиспользуемые входы. Подключите все земли. Для 1/16 без E оставьте E отключённым. Проверьте тип развёртки.')
    add('button','Кнопка без фиксации',pins([button],'Контакт 1')+[('GND','Контакт 2'),('3V3','10 кΩ → контакт 1')],'Активный уровень LOW. Выберите этот GPIO в настройках кнопки. При наличии энкодера используйте его SW вместо отдельной кнопки.')
    add('encoder','Энкодер EC11 / KY-040',low+pins([a,b,button],'A / CLK|B / DT|SW'),'Для механического EC11 общий контакт и второй вывод кнопки соедините с GND, A, B и SW подтяните к 3,3 В по 10 кΩ. При обратном направлении поменяйте A и B.')
    add('mic','Микрофон INMP441',low+pins(mic,'SCK / BCLK|WS / LRCLK|SD / DOUT')+[('GND','L/R')],'Левый канал. Включите модуль микрофона и эффект спектра. Для Lite недоступно. Не делите выводы с усилителем.')
    add('amp','MAX98357A · Pro', [('БП 5 В','VIN'),('Общий GND','GND')]+pins(amp,'BCLK|LRC|DIN')+[('SPK+','Динамик +'),('SPK−','Динамик −')],'Динамик 4–8 Ω подходящей мощности между выходами. Не заземляйте SPK−. Настройте аудиовыход радио в Pro. На обычной ESP32 воспроизводите радио на телефоне.')
    add('dfplayer','DFPlayer Mini', [('БП 5 В','VCC'),('Общий GND','GND')]+pins([16,17],'RX платы ← TX|TX платы → 1 кΩ → RX')+[('SPK1','Динамик +'),('SPK2','Динамик −')],'GPIO 16 — RX ESP32, GPIO 17 — TX ESP32. Проверьте уровень TX модуля до подключения. Карта microSD, UART 9600. Не объединяйте выходы динамика с MAX98357A.')
    add('tm1637','Индикатор TM1637',low+pins([40,41] if pro else [16,17],'CLK|DIO'),'Для версии 3,3 В. При питании 5 В нужен двунаправленный преобразователь уровней. На WROOM выводы совпадают с примером DFPlayer.')
    add('fet','Ключ питания матрицы',[('БП 5 В','Ключ VIN+'),('Общий GND','GND + LED −')]+pins([42 if pro else 23],'EN')+[('Ключ OUT+','LED +')],'Используйте готовый верхний ключ с входом EN 3,3 В, подтяжкой в выключенное состояние и запасом по току. Укажите активный уровень. Не подключайте силовую нагрузку напрямую к GPIO.')
    for name,title,addr in [
      ('bme','BME280 / BMP280','0x76 или 0x77 · температура и давление. Влажность только у BME280.'),
      ('si','Si7021 / HTU21D / SHT2x','0x40 · конфликт с INA226. Выберите одно устройство.'),
      ('sgp','SGP30','0x58 · только плата со стабилизатором и согласованием уровней.'),
      ('rtc','DS3231','0x68 · конфликт с MPU6050. Не заряжайте одноразовую батарейку.'),
      ('bm','BM8563','0x51 · выберите модель в настройках RTC.'),
      ('lux','BH1750 · Pro','0x23 · ADDR на GND. Автояркость.'),
      ('rgb','TCS34725 · Pro','0x29 · датчик цвета.'),
      ('motion','MPU6050 · Pro','0x68 · AD0 на GND. Не совмещайте с DS3231 или DS1307.'),
      ('co2','SCD40 / SCD41 · Pro','0x62 · CO₂, температура и влажность.'),
      ('temp','TMP117 · Pro','0x48 · контроль температуры корпуса.')]:
        add(name,title,low+bus,'I²C · '+addr+' Проверьте адрес и активируйте нужный датчик.')
    add('ds1307','DS1307 · часы',[('БП 5 В','VCC'),('Общий GND','GND')]+pins([sda,scl],'LV1 ↔ HV1 ↔ SDA|LV2 ↔ HV2 ↔ SCL')+[('3V3','LV'),('БП 5 В','HV'),('Общий GND','GND преобразователя')],'I²C 0x68. Двунаправленный преобразователь уровней с подтяжками каждой стороны к её напряжению и общим GND. Не совмещайте с MPU6050.')
    add('ina','INA226 · Pro',low+bus+[('БП + через защиту','IN+'),('Нагрузка +','IN−'),('Нагрузка −','Общий GND'),('IN−','VBUS')],'Адрес 0x40. VBUS соедините с IN−, если нет перемычки. Сверьте ток, мощность шунта и предел ±81,92 мВ. Не пускайте большой ток через макетную плату. Не совмещайте с Si7021.')
    index+=['## '+board,'']
    html.append(f'<h2 id="{slug}">{board}</h2>')
    for num,(name,title,rows,note) in enumerate(items,1):
        lines=wrap(note,65)
        y=155+len(rows)*44
        height=y+len(lines)*30+32
        svg=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 {height}" role="img" aria-label="{escape(title)}" font-family="DejaVu Sans, sans-serif" fill="#edf5ff">',
             '<rect width="100%" height="100%" rx="24" fill="#101d30"/>',
             f'<text x="36" y="43" fill="#71e4cd" font-size="20">FIRELAMP   /   {num:02}    ·    {board}</text>',
             f'<text x="36" y="89" font-weight="bold" font-size="32">{title}</text>']
        for x in [32,544]:
            svg.append(f'<rect x="{x}" y="110" width="324" height="{len(rows)*44+14}" rx="16" fill="#21334d"/>')
        for j,(left,right) in enumerate(rows):
            color={'3V3':'#ffba62','БП':'#ff6c78','GND':'#a9b4cc','Общий':'#a9b4cc'}.get(left.split()[0],['#64ecd1','#8ab9ff','#cd99ff'][j%3])
            cy=139+j*44
            for x,label in [(50,left),(566,right)]:
                svg.append(f'<text x="{x}" y="{cy+8}" font-size="{min(22,485//len(label))}">{escape(label)}</text>')
            svg.append(f'<path d="M350 {cy}H550" stroke="{color}" stroke-width="6"/><circle cx="350" cy="{cy}" r="8" fill="{color}"/><circle cx="550" cy="{cy}" r="8" fill="{color}"/>')
        for j,line in enumerate(lines):
            svg.append(f'<text x="36" y="{y+j*30}" font-size="21" fill="#c6d8ee">{escape(line)}</text>')
        svg.append('</svg>')
        content='\n'.join(svg)
        ET.fromstring(content)
        file=f'{slug}-{name}.svg'
        (out/file).write_text(content+'\n')
        index += ['### '+title,'',f'![{title}]({file})','',note,'']
        html.append(f'<article>{content}</article>')
(out/'README.md').write_text('\n'.join(index))
(out/'atlas.html').write_text('\n'.join(html)+ '</html>\n')
