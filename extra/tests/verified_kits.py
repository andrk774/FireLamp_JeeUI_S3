"""Validate measurement provenance and render only actual measurements."""
import csv
from datetime import date
import math
from pathlib import Path
import re

def validate(rows):
    seen=set()
    for row in rows:
        if len(row)!=11 or any(not re.fullmatch(r'[\w ./+-]{1,96}',v.strip()) for v in row):
            raise ValueError('Missing kit field or invalid characters')
        day,sample,board,matrix,receiver,version,n,v,a,hits,trials=row
        if date.fromisoformat(day)>date.today() or (day,sample,version) in seen:
            raise ValueError('Duplicate or future measurement')
        seen.add((day,sample,version))
        if not (int(n)>0 and 0<float(v)<100 and math.isfinite(float(a)) and float(a)>0
                and 0<=int(hits)<=int(trials) and int(trials)>0):
            raise ValueError('Invalid kit measurement')
        yield '| '+' | '.join(row)+' |'

if __name__=='__main__':
    with (Path(__file__).resolve().parents[2]/'doc/verified-kits.csv').open(encoding='utf-8') as f:
        reader=csv.reader(f)
        header=next(reader)
        if header!=['date','sample_id','board','matrix','receiver','firmware','led_count','supply_V','peak_A','ir_hits','ir_trials']:
            raise ValueError('Unexpected columns')
        results=list(validate(reader))
    print('### Испытанные комплекты')
    if results:
        print('| '+' | '.join(header)+' |')
        print('|'+'---|'*len(header))
        print('\n'.join(results))
    else:
        print('Измерений на физических образцах пока нет.')
