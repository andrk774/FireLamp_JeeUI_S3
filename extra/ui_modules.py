"""Build two independent documents from the checked-in sources, without writing to a lamp."""
from pathlib import Path
import argparse
import re
import shutil

extra = Path(__file__).resolve().parent
data = extra.parent / 'data'


def standalone():
    scripts = []
    for name in re.findall(r'<script src="([a-z-]+.js)"></script>',
                           (data / 'workshop.html').read_text(encoding='utf-8')):
        source = (data/name).read_text(encoding='utf-8')
        if '</script' in source.lower():
            raise ValueError('script must not contain an HTML closing tag')
        scripts.append('<script>'+source+'</script>')
    if len(scripts) != 6:
        raise ValueError('unexpected workshop dependencies')
    return '''<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src blob: data:; connect-src 'none'; base-uri 'none'">
<title>FireLamp · Студия без подключения</title>
<body style="background:#081421;color:white;font:18px system-ui">
<main id="app" style="max-width:30em;margin:15vh auto;padding:20px">
<h1>Мастерская света</h1><p>Автономный режим. Прямой вывод на лампу отключён.</p>
<button id="reopen" style="font:inherit;padding:15px 24px;background:#66f4c4;border:0;border-radius:16px">Открыть мастерскую</button>
</main>''' + '\n'.join(scripts) + '''
<script>
const start=()=>openWorkshop({kind:'offline',id:'offline',name:'Мастерская'});
document.getElementById('reopen').onclick=start;start();
</script></body></html>'''


def build(out):
    page = standalone()
    out.mkdir()
    (out/'FireLamp-Workshop.html').write_text(page, encoding='utf-8')
    shutil.copy(extra/'mini.html', out/'mini.html')


if __name__=='__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('new_directory',type=Path)
    build(cli.parse_args().new_directory)
