"""Run standalone FrameLab core on host including streamed JSON and I2C errors."""
from http.client import HTTPConnection
import json
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]/'FrameLab'
sys.path.insert(0, str(root))
import observer

with tempfile.TemporaryDirectory() as tmp:
    test = str(Path(tmp)/'frame')
    subprocess.run(['g++','-std=c++17','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',
                    '-fno-sanitize-recover=all','-no-pie','simulate.cpp','-o',test],check=True,cwd=root)
    catalog = json.loads(subprocess.check_output([test],timeout=30))
    assert [x['id'] for x in catalog] == list(range(4096))
    assert catalog[-1] == dict(id=4095,shade=252,speed=8,spacing=15,vertical=1)

assert observer.packet(b'4') == b'M 4\n'
assert observer.packet(b'16',True) is None
for invalid in (b'',b'17',b'-1',b'1\nB 9',b'123456789'):
    assert observer.packet(invalid) is None
for invalid in ('8.8.8.8','224.0.0.2','127.0.0.1'):
    try:
        observer.private(invalid)
    except ValueError:
        continue
    raise AssertionError(invalid)

class Device:
    def write(self, payload):
        assert payload == b'?\n'
    def readline(self, limit):
        return json.dumps(dict(frameLab=1,simulation=phase,valid=not phase)).encode()

server = observer.serve(0, max_streams=1)
try:
    for phase in (1,2,3,0):
        server.snapshot = observer.query(Device())
        client = HTTPConnection('127.0.0.1',server.server_port,timeout=2)
        client.request('GET','/state')
        result = client.getresponse()
        assert result.status==200
        state = json.loads(result.read())
        assert state['simulation']==phase and state['valid']==(not phase)
        client.close()
    def connect():
        conn = HTTPConnection('127.0.0.1', server.server_port, timeout=2)
        conn.request('GET', '/events')
        return conn, conn.getresponse()
    c1, stream = connect()
    assert stream.status == 200 and stream.readline().startswith(b'data: ')
    c2, rejected = connect()
    assert rejected.status == 429 and rejected.getheader('Retry-After') == '2'
    assert b'limit' in rejected.read()
    c2.close()
    server.snapshot = b'{"next":true}'
    for _ in range(12):
        if b'"next":true' in stream.readline():
            break
    else:
        raise AssertionError('existing stream stalled')
    stream.close()
    c1.close()
    import time
    for _ in range(20):
        time.sleep(.1)
        c3, replacement = connect()
        status = replacement.status
        replacement.close()
        c3.close()
        if status == 200:
            break
    assert status == 200
finally:
    server.shutdown()
    server.server_close()
print('FrameLab: 4096 presets, NEC/knob/level stress, sensor errors, local HTTP, allocation and rendering checks passed')
