import json,sys,types
from pathlib import Path
from tempfile import TemporaryDirectory
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'extra'))
import migrate_check as m
backup={'format':2,'scope':'full','files':{'/eff/fireveil.json':(root/'data/eff/fireveil.json').read_text(),
    '/omnicron.json':json.dumps({'event':[{'active':False,'crontab':'0 0 9 * * *','cmd':'10=1','clip':'test.332'}]})}}
links=json.loads((root/'profiles/scene-links.json').read_text())
def run():
    return m.audit(backup,links,root/'data/animations')
a=run()
assert a['referenced']==['test.332','test.565'] and not any(a[k] for k in ['errors','missing','candidates']),a
links['scenes']['rest'].update(next='absent',colors=['invalid'],clip='x.332')
a=run()
assert 'buttons.bedtime missing absent' in a['errors'] and 'scenes.rest.colors[0]' in a['errors']
assert a['missing']==['x.332'] and not a['candidates']
links['scenes']['rest']['next']='night'
assert 'buttons.bedtime cycle night' in run()['errors']
backup['files']['/omnicron.json']='{"event":[{}]}'
assert '/omnicron.json.event[0]' in run()['errors']
with TemporaryDirectory() as tmp:
    identity=Path(tmp)/'board'
    serial=lambda port:m.serial_id(port,lambda *a,**k:types.SimpleNamespace(returncode=0,stdout='MAC: 00:11:22:33:44:55\n'))
    m.match('COM5',identity,True,serial)
    assert m.match('/dev/ttyUSB0',identity,False,serial)['matched']
    try:m.match('COM5',identity,False,lambda p:'other')
    except ValueError:pass
    else:raise AssertionError('different ESP accepted')
print('Portable files, inactive calendar references, missing clip, link cycle and device replacement OK')
