"""Preview OmniCron's next 10 events or a complete local day using CronoS on Linux."""
from datetime import date, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import json
import subprocess

ROOT=Path(__file__).resolve().parents[1]

def preview(file, day=None, examples=False):
    rules=json.loads(file.read_text(encoding='utf8'))['event']
    lib=next((ROOT/'.pio/libdeps').glob('*/CronoS/src/ccronexpr.c'),None)
    if lib is None:
        raise SystemExit('Install CronoS first with pio pkg install -e esp32S3_16MiB')
    start=int(datetime.combine(day,datetime.min.time()).timestamp()) if day else int(datetime.now().timestamp())
    end=int(datetime.combine(day+timedelta(days=1),datetime.min.time()).timestamp()) if day else start+366*86400*5
    events=[]
    with TemporaryDirectory() as tmp:
        app=Path(tmp)/'schedule'
        subprocess.run(['cc','-DCRON_USE_LOCAL_TIME','-I',lib.parent,ROOT/'extra/cron_preview.c',lib,'-o',app],check=True)
        for i,rule in enumerate(rules,1):
            if not (examples or rule['active']):continue
            result=subprocess.run([app,rule['crontab'],str(start-1),str(end),'100000' if day else '10'],
                                  capture_output=True,text=True,timeout=10)
            if result.returncode:
                raise ValueError(f"Rule {i}, {rule['crontab']}: {result.stderr or 'invalid or impossible schedule'}")
            for value in result.stdout.splitlines():
                events.append((int(value),i,rule['descr'],rule['active']))
    events.sort()
    return events if day else events[:10]

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path,nargs='?',default=ROOT/'data/omnicron.json')
    parser.add_argument('--day',type=date.fromisoformat)
    parser.add_argument('--examples',action='store_true',help='include disabled rules')
    args=parser.parse_args()
    events=preview(args.file,args.day,args.examples)
    for ts,i,label,active in events:
        print(datetime.fromtimestamp(ts).astimezone().isoformat(),i,label,'' if active else '(выключено)')
    if not events:print('Нет активных событий в заданном периоде')
