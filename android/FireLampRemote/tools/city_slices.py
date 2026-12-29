"""Prepare country slices in the APK. Keep the standalone demo self-contained."""
import json
from pathlib import Path
import re
import shutil
import sys


def build(target):
    here = Path(__file__).resolve().parent
    shutil.copytree(here.parent / 'app/src/main/assets', target)
    table = target / 'radio-cities.js'
    source = table.read_text(encoding='utf-8')
    head, rest = source.split('  const entries=`')
    cities, rest = rest.split(r"`.split('\n').map(row=>{")
    parser, rest = rest.split('  });\n  function lookup(')
    grouped = {}
    for order, row in enumerate(cities.splitlines()):
        code = row.split('|', 1)[0]
        if not re.fullmatch('[A-Z]{2}', code):
            raise ValueError('invalid country')
        grouped.setdefault(code, bytearray()).extend(f'{order}|{row}\n'.encode('utf-8'))
    regions = {}
    with (target / 'cities.dat').open('wb') as out:
        for code, block in sorted(grouped.items()):
            regions[code] = [out.tell(), len(block)]
            out.write(block)
        regions[''] = [0, out.tell()]
        if out.tell() > 256*1024:
            raise ValueError('index exceeds the Android bridge limit')
    js = (here / 'city_slices.js').read_text(encoding='utf-8')
    js = js.replace('REGIONS', json.dumps(regions, separators=(',', ':')))
    rest = rest.replace('of entries)', 'of load(country))')
    if 'of load(country))' not in rest:
        raise ValueError('unexpected lookup code')
    table.write_text(head + js + '  function parse(row) {' + parser +
                     '  }\n  function lookup(' + rest, encoding='utf-8')


if __name__ == '__main__':
    build(Path(sys.argv[1]))
