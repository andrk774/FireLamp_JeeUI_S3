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
