from pathlib import Path
import hashlib
import json, sys, tempfile, re
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_profile import prepare, config, ROOT
with tempfile.TemporaryDirectory() as base:
    for mode, driver, lang in [('audio','rmt','ru'),('lamp','hub75','en'),('clock','both','all')]:
        folder=Path(base)/mode
        prepare(folder,'esp32S3_16MiB',mode,lang,driver)
        shared=Path('firmware/mini8266/src/balance.hpp')
        assert (folder/shared).read_bytes()==(ROOT/shared).read_bytes()
        source=(folder/'src/display.cpp').read_text()
        assert ('new ESP32HUB75_DisplayEngine' in source)==(driver!='rmt')
        assert 'LEDDisplay::' in source and not (folder/'include/user_config.h').exists()
        cfg=(folder/'platformio.ini').read_text()
        assert len(re.findall(r'github.com/[^\s#]+#[0-9a-f]{40}',cfg))==6
        assert ('-DLAMP_FEATURE_MIC' in cfg)==(mode=='audio')
        assert ('-DLAMP_FEATURE_REALTIME' in cfg)==(mode=='lamp')
        codec = folder/'vendor/esp_audio_codec'
        assert (codec/'LICENSE').is_file(), 'Missing ESP32-S3 audio codec license'
        for line in (codec/'SHA256SUMS').read_text().splitlines():
            digest, name = line.split()
            assert hashlib.sha256((codec/name).read_bytes()).hexdigest() == digest, name
        if lang!='all':
            assert list(json.loads((folder/'resources/html/js/ui.i18n.json').read_text()))==[lang]
        try:
            prepare(folder,'esp32','clock','all','both')
            raise AssertionError('must not overwrite')
        except ValueError: pass
print('Profile generator, both languages, isolated output OK')
