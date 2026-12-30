"""Package the actual FireLamp Дом panel as a self-contained, offline role demo."""
import argparse
import json
from pathlib import Path
import re

from family_panel import DURATIONS, RIGHTS

FOLDER=Path(__file__).resolve().parent/'family'
POLICY=("default-src 'none'; connect-src 'none'; img-src data:; "
        "style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
        "base-uri 'none'; form-action 'none'; object-src 'none'")
STYLE="""
#demoSwitcher{max-width:1120px;margin:0 auto;padding:16px 20px 0;color:#edf4fc;
 font:14px/1.4 system-ui,sans-serif;box-sizing:border-box}
#demoSwitcher *{box-sizing:border-box}
#demoSwitcher .demoIntro{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;color:#b3c1d2;font-size:13px}
#demoSwitcher .demoIntro b{font-size:12px;font-weight:740;letter-spacing:.09em;color:#76ebc0}
#demoSwitcher .demoIntro b:before{content:'';display:inline-block;border-radius:50%;width:7px;height:7px;
 background:currentColor;box-shadow:0 0 9px #76ebc062;vertical-align:2px;margin-right:8px}
#demoPeople{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:10px 0;
 max-height:206px;overflow-y:auto;scroll-padding:5px}
#demoPeople button{font-family:inherit;color:inherit;background:#192432;border:1px solid #334156;padding:8px 12px;min-width:0;margin:0;
 display:flex;align-items:center;text-align:left;gap:10px;cursor:pointer;min-height:56px;border-radius:15px;
 line-height:1.3;font-size:15px;font-weight:650}
#demoPeople button:focus-visible{outline:3px solid #ffce78;outline-offset:-3px}
#demoPeople button[aria-pressed=true]{border-color:var(--badge);background:linear-gradient(110deg,#20333d,#172532)}
#demoPeople button:enabled:hover{border-color:var(--badge)}
#demoPeople button:disabled{opacity:.5;cursor:default}
#demoPeople .demoInitial{background:var(--badge);color:#0e141e;width:34px;height:34px;flex:none;
 display:grid;place-items:center;border-radius:50%;font-size:16px;font-weight:800}
#demoPeople .demoName,#demoPeople small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
#demoPeople small{font-size:12px;color:#b0c0d1;font-weight:450;margin-top:1px}
#demoPeople button[aria-pressed=true] small{color:var(--badge)}
#demoSwitcher .demoNote{font-size:13px;color:#ffce78;margin-bottom:5px}
#demoSwitcher .demoNote:empty{display:none}
@media(max-width:740px){
 #demoSwitcher{padding:12px 14px 0}
 #demoPeople{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:195px}
 #demoPeople button{gap:7px;padding:7px 9px;font-size:14px;min-height:52px}
 #demoPeople .demoInitial{width:29px;height:29px;font-size:14px}
 #demoSwitcher .demoIntro{font-size:12px}
}
"""


def demo_script():
    settings={'roles':{role:sorted(values) for role,values in RIGHTS.items()},'durations':DURATIONS}
    demo=(FOLDER/'demo.js').read_text(encoding='utf-8')
    return demo.replace('/*DEMO_RULES*/null',json.dumps(settings,ensure_ascii=False))


def render():
    def read(file):
        return (FOLDER/file).read_text(encoding='utf-8')

    html=read('index.html')
    css=read('panel.css')
    # Keep the shared renderer, leaving out the LAN bootstrap and HTTP transport.
    js,guard,_=read('panel.js').partition('\nif(!window.FireHomeDemo&&')
    demo=demo_script()
    if not guard or 'id="family"' not in html or 'window.FireHome=' not in js:
        raise ValueError('Expected the mountable FireLamp family panel')
    if re.search('</script',demo+js,re.I) or re.search('</style',css,re.I):
        raise ValueError('Unsafe inline closing tag')
    html=html.replace('<script src="/qr.js"></script>','')
    html=html.replace('</title>',' · Локальное демо</title>')
    sheet='<link rel="stylesheet" href="/panel.css">'
    script='<script src="/panel.js"></script>'
    if html.count(sheet)!=1 or html.count(script)!=1:
        raise ValueError('Unexpected panel template')
    html=html.replace(sheet,f'<meta http-equiv="Content-Security-Policy" content="{POLICY}">\n'
                      f'<style>\n{css}\n{STYLE}\n</style>')
    html=html.replace(script,f'<script id="demoModel">\n{demo}\n</script>\n'
                       f'<script>\n{js}\n</script>\n<script>window.bootFireHomeDemo();</script>')
    if re.search(r'<(?:script|link)\b[^>]*\b(?:src|href)\s*=',html,re.I):
        raise ValueError('Unexpected external resource')
    return html


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    destination=parser.parse_args().output
    if destination.suffix.lower()!='.html' or destination.resolve().is_relative_to(FOLDER):
        parser.error('Use an HTML file outside extra/family')
    content=render()
    destination.parent.mkdir(parents=True,exist_ok=True)
    destination.write_text(content,encoding='utf-8')
    print(destination)
