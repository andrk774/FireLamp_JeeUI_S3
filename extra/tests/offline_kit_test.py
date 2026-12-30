"""Exercise interrupted copies and migration on a disposable LittleFS image."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from littlefs import LittleFS
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from offline_kit import bundle,transfer,restore,compare,HERE,digest
from fs_assets import prepare

with TemporaryDirectory() as tmp:
    base=Path(tmp)
    ui=base/'ui'
    stage=base/'next'
    prepare(HERE.parent/'data',ui)
    index,refs=bundle(ui)
    assert 'ir.js' in refs['ir.html'] and 'workshop.js' in refs['workshop.html']
    all_files=transfer(ui,stage)
    assert all_files['files'][-1]['name']=='ui-version.txt' and not stage.exists()
    transfer(ui,stage,['ir.html'],apply=True)
    assert not (stage/'ui-version.txt').exists()
    pending=transfer(ui,stage,apply=True)
    assert 0<pending['bytes']<all_files['bytes']
    assert transfer(ui,stage)['bytes']==0
    (stage/index['ir.js']['name']).write_bytes(b'broken')
    assert transfer(ui,stage,apply=True)['files']==[index['ir.js']]
    (stage/index['ir.js']['name']).unlink()
    try: bundle(stage)
    except ValueError as e:assert 'ir.js' in str(e)
    else:raise AssertionError('missing dependency')
    fs=LittleFS(block_size=4096,block_count=208,prog_size=256,read_size=256,cache_size=256)
    with fs.open('/clock.json','wb') as f:f.write(b'{}')
    image=base/'littlefs.bin'
    image.write_bytes(fs.context.buffer)
    orig=digest(image)
    backup=base/'backup.json'
    backup.write_text(json.dumps({'files':{'/clock.json':json.dumps({'name':'z'*6000})}}))
    result=restore(image,backup)
    assert result['initialFree']-result['stagingFree']>=8192 and digest(image)==orig
    for name in ['/../file.json','/eff/controls.json','///.json']:
        backup.write_text(json.dumps({'files':{name:'{}'}}))
        try:restore(image,backup)
        except ValueError:pass
        else:raise AssertionError('illegal filename')
    assert 'spiffs → app0' in compare(HERE/'esp32_4MiB.csv',HERE/'default_16MB.csv')
print('Offline UI, interrupted transfers, dependency preflight, partition map and LittleFS staging passed')

# Prove that a complete project can be staged on a blank volume without
# consulting the original installation. No file is opened on a controller.
from unittest.mock import patch
from offline_kit import rehearse
import hashlib
import shutil

with TemporaryDirectory() as tmp:
    base=Path(tmp)
    backup=base/'backup.json'
    links=base/'map.json'
    root=base/'assets'
    (root/'animations').mkdir(parents=True)
    (root/'fonts').mkdir()
    clip=root/'animations/test.565'
    shutil.copy(HERE.parent/'data/animations/test.565',clip)
    (root/'fonts/lcd.bin').write_bytes(b'font')
    (root/'layout.json').write_text('{"font":"/fonts/lcd.bin"}')
    files={'/eff/fireveil.json':(HERE.parent/'data/eff/fireveil.json').read_text(),
           '/clock.json':'{"file":"/layout.json"}',
           '/omnicron.json':'{"event":[{"cmd":"10=1","active":false,"crontab":"0 0 9 * * *","scene":"night"}]}'}
    project=json.loads((HERE.parent/'profiles/scene-links.json').read_text())
    project['scenes']['night']['schedule']=0
    project['resources']={'/fonts/lcd.bin':hashlib.sha256(b'font').hexdigest()}
    def write(content=files,refs=project,**extra):
        backup.write_text(json.dumps(dict(format=2,scope='full',files=content,**extra)))
        links.write_text(json.dumps(refs))
    write()
    before={f:digest(f) for f in base.rglob('*') if f.is_file()}
    for profile in ('esp32','esp32_lite','esp32S3_16MiB'):
        check=rehearse(backup,root,links,profile)
        assert check['ready'] and check['image']['files']==6 and check['image']['verified']==6,check
        assert not check['errors'] and not check['missing']
    assert before=={f:digest(f) for f in base.rglob('*') if f.is_file()}
    with patch('offline_kit._stage',side_effect=AssertionError('wrote before validation')):
        def rejected(expected):
            result=rehearse(backup,root,links,'esp32')
            assert not result['ready'] and 'image' not in result and expected in json.dumps(result),result
        write({key:v for key,v in files.items() if key!='/omnicron.json'})
        rejected('/omnicron.json')
        write({**files,'/omnicron.json':'{"event":[]}'})
        rejected('night.schedule')
        write({**files,'/omnicron.json':'{"event":[{}]}'})
        rejected('event[0]')
        write(refs={**project,'resources':{'/animations/extra.332':'f'*64}})
        rejected('extra.332')
        write(refs={**project,'buttons':{'missing':None}})
        rejected('invalid target')
        write(refs={**project,'buttons':{'missing':'absent'}})
        rejected('missing absent')
        write({**files,'/clock.json':'{"file":"../escape.bin"}'})
        rejected('unsafe')
        write({**files,'/clock.json':'{"url":"https://example.invalid/private/hidden.mp3"}'})
        rejected('network')
        assert 'private' not in json.dumps(rehearse(backup,root,links,'esp32'))
        write(skipped=['/omitted.json'])
        rejected('"skipped": 1')
        write()
        clip.write_bytes(b'broken')
        rejected('test.565 size')
        clip.unlink()
        (root/'fonts/lcd.bin').unlink()
        rejected('test.565')
        rejected('fonts/lcd.bin')
        (root/'fonts/lcd.bin').write_bytes(b'changed')
        rejected('checksum')
        (root/'fonts/lcd.bin').unlink()
        (root/'fonts/lcd.bin').symlink_to(backup)
        rejected('unsafe')
        write(refs={**project,'resources':{}})
        (root/'layout.json').write_text('{"file":"nested/missing.dat"}')
        rejected('nested/missing.dat')
print('Clean-image migration and dependency failures before staging OK')
