#!/usr/bin/env python3
"""Build the offline Radio Browser city index. Input snapshots and licenses in licenses/radio-cities.txt."""
from collections import Counter
from pathlib import Path
from zipfile import ZipFile
import argparse
import json
import re

ROOT = Path(__file__).resolve().parents[1]
NEAR = set('AM AZ BY EE GE KG KZ LT LV MD TJ TM UA UZ'.split())
EXTRA = {
    'CA': 'Vancouver|Montreal|Quebec', 'AU': 'Brisbane|Adelaide|Perth',
    'CH': 'Zurich|Geneva|Basel', 'DE': 'Hamburg|Dresden|Leipzig|Cologne|Dusseldorf|Frankfurt|Munich',
    'IT': 'Milan|Naples|Venice|Florence', 'GB': 'Manchester|Birmingham|Edinburgh|Liverpool',
    'ES': 'Barcelona|Valencia|Malaga', 'FI': 'Tampere|Turku', 'FR': 'Marseille|Lyon|Nice',
    'NL': 'Rotterdam|The Hague', 'PL': 'Krakow|Gdansk|Wroclaw', 'US': 'Miami|Boston|San Francisco|Seattle',
    'IL': 'Tel Aviv|Haifa', 'TR': 'Antalya|Izmir|Alanya', 'RS': 'Novi Sad',
    'SS':'Juba','MO':'Macau','BI': 'Gitega', 'TZ': 'Dodoma', 'BJ': 'Porto-Novo', 'PS': 'Ramallah', 'CY': 'Limassol',
    'CZ': 'Brno', 'TH': 'Pattaya|Phuket', 'AE': 'Dubai|Sharjah', 'PT': 'Porto',
    'UZ': 'Samarkand', 'GE': 'Batumi', 'GR': 'Thessaloniki',
}
# Use local qualifiers for distinct cities with the same name inside Russia.
REGION = {
    '04':'Алтайский край','38':'Краснодарский край','72':'Тамбовская обл.',
    '76':'Тульская обл.', '61':'Ростовская обл.', '93':'Забайкалье',
    '06':'Архангельская обл.', '08':'Башкортостан', '13':'Челябинская обл.',
    '23':'Калининградская обл.', '25':'Калужская обл.', '29':'Кузбасс',
    '32':'ХМАО', '33':'Кировская обл.', '41':'Курская обл.', '42':'Ленинградская обл.',
    '47':'Московская обл.', '48':'Москва', '49':'Мурманская обл.', '57':'Пензенская обл.',
    '63':'Якутия', '66':'Санкт-Петербург', '67':'Саратовская обл.', '71':'Свердловская обл.',
    '83':'Владимирская обл.', '86':'Воронежская обл.', '91':'Красноярский край',
}
# Duplicate or ambiguous records in the GeoNames snapshot.
SKIP = {'2016308','510225','501215','831165','6853140','8521440','13645359','13631665','11238229','12750521'}
ALIASES = {
    'Петергоф':'Petrodvorets', 'Кёльн':'Köln|Koln', 'Москва':'Moskva|МСК|MSK', 'Санкт-Петербург':'St Petersburg|Sankt Peterburg|Sankt Petersburg|Питер|СПб|Петербург|Ленинград|SPB',
    'Миасс':'Миас', 'Челябинск':'Челяба|Cheliabinsk', 'Екатеринбург':'Ekaterinburg|Свердловск|Екб',
    'Нижний Новгород':'Nizhny Novgorod|Н. Новгород|Горький', 'Великий Новгород':'Veliky Novgorod|Новгород',
    'Петропавловск-Камчатский':'Petropavlovsk-Kamchatskiy', 'Набережные Челны':'Челны|Naberezhnye Chelny',
    'Ростов-на-Дону':'Rostov na Donu|Rostov-on-Don|РнД', 'Новосибирск':'НСК|Новосиб',
    'Волгоград':'Сталинград', 'Самара':'Куйбышев', 'Ульяновск':'Ulyanovsk|Симбирск',
    'Орёл':'Oryol', 'Йошкар-Ола':'Ioshkar Ola', 'Тольятти':'Togliatti', 'Тюмень':'Tiumen',
    'Чебоксары':'Cheboksary', 'Улан-Удэ':'Ulan Ude', 'Южно-Сахалинск':'Yuzhno Sakhalinsk',
    'Астана':'Нур-Султан|Astana', 'Алматы':'Алма-Ата|Almaty', 'Актобе':'Aktobe|Актюбинск',
    'Шымкент':'Чимкент', 'Семей':'Семипалатинск', 'Костанай':'Kostanay|Кустанай',
    'Караганда':'Karaganda', 'Актау':'Aktau', 'Киев':'Київ|Kiev', 'Львов':'Львів',
    'Одесса':'Одеса|Odesa', 'Днепр':'Дніпро|Днепропетровск', 'Харьков':'Харків|Kharkov',
    'Запорожье':'Запоріжжя|Zaporizhzhia', 'Минск':'Мінск', 'Гродно':'Grodno', 'Гомель':'Gomel',
    'Могилёв':'Mogilev', 'Витебск':'Vitebsk', 'Кишинёв':'Chisinau|Kishinev', 'Таллин':'Таллинн',
    'Нью-Йорк':'NYC|New York', 'Лос-Анджелес':'LA', 'Вашингтон':'Washington DC',
    'Стамбул':'Istanbul', 'Пекин':'Peking', 'Мюнхен':'Munich|München', 'Вена':'Wien',
    'Рим':'Roma', 'Токио':'Tokyo', 'Прага':'Praha', 'Афины':'Athens', 'Варшава':'Warszawa',
    'Бангкок':'Bangkok', 'Дубай':'Dubai', 'Стокгольм':'Stockholm', 'Пхукет':'Phuket',
    'Конаев':'Капчагай|Konaev', 'Иерусалим':'Jerusalem', 'Белград':'Beograd', 'Бишкек':'Фрунзе',
}


# Cities not included in the Natural Earth selection. Keep GeoNames country codes.
SUPPLEMENT = {
    'UA':{'Simferopol':'Симферополь', 'Sevastopol':'Севастополь', 'Yalta':'Ялта',
          'Kerch':'Керчь','Yevpatoriya':'Евпатория', 'Feodosiya':'Феодосия'},
    'NR':{'Yaren':'Ярен'},'PW':{'Ngerulmud':'Нгерулмуд'},'XK':{'Pristina':'Приштина'},
    'GQ':{'Ciudad de la Paz':'Сьюдад-де-ла-Пас'},
}


def geonames(places, names):
    with ZipFile(places) as z:
        records = {}
        for row in z.read('cities5000.txt').decode().splitlines():
            f = row.split('\t')
            if f[7] not in {'PPL','PPLA','PPLA2','PPLA3','PPLC'} or f[0] in SKIP:
                continue
            if f[8]=='RU' and (f[10]=='13' or int(f[14])>=12000 or f[7] in ('PPLA','PPLC')):
                records[f[0]]=f
            if f[2] in SUPPLEMENT.get(f[8],{}) and (f[7]=='PPLC' or int(f[14])>=15000):
                yield SUPPLEMENT[f[8]][f[2]],f[8],float(f[4]),float(f[5]),[f[2]],int(f[14])
    ru = {}
    with ZipFile(names) as z, z.open('RU.txt') as stream:
        for row in stream:
            fields=row.decode().rstrip('\r\n').split('\t')
            if len(fields)<8 or fields[1] not in records or fields[2]!='ru' or fields[7]=='1':
                continue
            key, name=fields[1], fields[3].replace('\u0301','')
            if re.search('[А-Яа-яЁё]',name) and (key not in ru or fields[4]=='1'):
                ru[key]=name
    ru.update({'501320':'Рошаль'})
    counts=Counter(n.replace('ё','е') for n in ru.values())
    for key, name in ru.items():
        if key not in records:
            continue
        f=records[key]
        alias=[f[2].replace("'","")]
        if counts[name.replace('ё','е')]>1 and f[7]!='PPLA':
            alias.append(name)
            name+=' ('+REGION[f[10]]+')'
        lat,lon=(43.167,44.805) if name=='Магас' else (float(f[4]),float(f[5]))
        yield name,'RU',lat,lon,alias,int(f[14])


def international(geojson):
    for feature in json.loads(geojson.read_text(encoding='utf-8'))['features']:
        f=feature['properties']
        code=f['ISO_A2']
        if code=='RU' or len(code)!=2 or not f['NAME_RU']:
            continue
        include=EXTRA.get(code,'').split('|')
        if not (f['ADM0CAP'] or f['POP_MAX']>=1_000_000 or
                (code in NEAR and f['POP_MAX']>=25_000) or
                any(f[k] in include for k in ('NAME','NAMEASCII','NAME_EN'))):
            continue
        name={'Нур-Султан':'Астана','Алма-Ата':'Алматы','Капчагай':'Конаев'}.get(f['NAME_RU'],f['NAME_RU'])
        if name=='Вила-Велья' and f['LATITUDE']>0:
            continue
        if name=='Вэньчжоу' and f['NAMEASCII']=='Wanzhou':
            name='Ваньчжоу'
        if name=='Сучжоу' and f['ADM1NAME']=='Anhui':
            name='Сучжоу (Аньхой)'
        aliases=[f['NAME_EN'] or f['NAMEASCII'],f['NAMEASCII']]
        yield name, code, f['LATITUDE'], f['LONGITUDE'], aliases, f['POP_MAX']


def render(cities):
    rows=[]
    for name,code,lat,lon,aliases,pop in sorted(cities,key=lambda c:(c[1]!='RU',-c[-1],c[0])):
        fields=[code,name,str(round(lat,3)),str(round(lon,3))]
        for value in aliases+ALIASES.get(name,'').split('|'):
            alias=' '.join((value or '').split())
            if alias and alias not in fields:
                fields.append(alias)
        if any(re.search(r'[|\\$<>\x60\r\n]',x) for x in fields):
            raise ValueError(fields)
        rows.append('|'.join(fields))
    data=chr(96)+'\n'.join(rows)+chr(96)
    js=TEMPLATE.replace('CITY_RECORDS',data)
    if len(js.encode())>95000:
        raise ValueError('City asset over 95 KB: '+str(len(js.encode())))
    (ROOT/'data/radio-cities.js').write_text(js,encoding='utf-8')
    print(len(cities),'cities',sum(c[1]=='RU' for c in cities),'RU',len(js.encode()),'bytes')


TEMPLATE=r"""// Generated by extra/radio_cities.py. Modified GeoNames data (https://www.geonames.org/)
// CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ and Natural Earth (public domain).
// Rounded coordinates and additional aliases. See licenses/radio-cities.txt.
(function (root) {
  'use strict';
  function key(value) {
    return String(value || '').toLowerCase().normalize('NFC')
      .replace(/ё/g,'е').replace(/ł/g,'l').replace(/ß/g,'ss')
      .replace(/[à-ž]/g,c=>c.normalize('NFD')).replace(/[\u0300-\u036f]/g,'')
      .replace(/[\s.,'’()\-‐‑–—]/g,'');
  }
  const entries=CITY_RECORDS.split('\n').map(row=>{
    const [code,name,lat,lon,...aliases]=row.split('|');
    const city=Object.freeze({name,code,lat:+lat,lon:+lon,aliases:Object.freeze(aliases)});
    return {city, keys:[name,...aliases].map(key)};
  });
  function lookup(text,countryCode,limit,exact) {
    const query=key(text);
    const country=String(countryCode || '').trim().toUpperCase();
    if ((!query && (exact || String(text || '').trim())) || !Number.isFinite(limit) || limit<1) return [];
    const groups=[[],[],[],[]];
    for (const item of entries) {
      if (country && item.city.code!==country) continue;
      let best=4;
      for (let i=0;i<item.keys.length;i++) {
        const index=item.keys[i].indexOf(query);
        if (index<0) continue;
        if (query===item.keys[i]) best=Math.min(best,i===0?0:1);
        else if (!exact) best=Math.min(best,index===0?2:3);
      }
      if (best<4) groups[best].push(item.city);
    }
    if (exact) return groups[0].length?groups[0]:groups[1];
    return groups[0].concat(groups[1],groups[2],groups[3]).slice(0,limit);
  }
  root.RadioCities=Object.freeze({
    suggest(text,countryCode,limit=15) {return lookup(text,countryCode,limit,false);},
    match(text,countryCode) {
      const matches=lookup(text,countryCode,1,true);
      return matches.length===1?matches[0]:null;
    }
  });
})(typeof window==='undefined'?globalThis:window);
"""


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('cities5000_zip',type=Path)
    p.add_argument('ru_zip',type=Path)
    p.add_argument('natural_earth_geojson',type=Path)
    args=p.parse_args()
    render([*geonames(args.cities5000_zip,args.ru_zip), *international(args.natural_earth_geojson)])
