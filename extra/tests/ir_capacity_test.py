"""Simulated reset and readback, with zero network or USB interaction."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import bench
from ir_capacity import run, profiles, full

class Board:
    def __init__(self):
        self.ir={'keys':[],'layout':[17,24,44],'version':5}
        self.initial=profiles(self.ir)
    def get(self,url):
        if url=='/api/ir':
            return self.ir.copy()
        assert url=='/state'
        return dict(profile='FireLamp Pro',chip='ESP32-S3',elf='demo',uptime_s=40,effect=1,
                    heap_now=83000,engine_bri=20,fps=30)
    def post(self,data):
        assert self.ir['version']==data['version']
        assert len(json.dumps(data,separators=(',',':')))<8192
        self.ir=dict(data,version=data['version']+1)
    def restart(self):
        assert profiles(self.ir)==full()
        self.ir['version']=123
        return True

with TemporaryDirectory() as d:
    for issue in ('normal','timeout','foreign','reboot'):
        board=Board()
        def restart():
            if issue=='foreign':
                board.ir['keys']=board.ir['keys'][:1]
            if issue=='reboot':
                raise bench.Failure('Restart failed')
            return board.restart()
        def write(data):
            board.post(data)
            if issue=='timeout' and len(data['keys'])==132:
                raise TimeoutError()
        backup=Path(d)/issue
        try:
            assert run(board.get,write,restart,backup) and issue=='normal'
        except (bench.Failure,TimeoutError):
            assert issue!='normal'
        assert json.loads(backup.read_text())==board.initial
        if issue=='foreign':
            assert len(board.ir['keys'])==1
        else:
            assert profiles(board.ir)==board.initial
print('132 slots, simulated restart, interrupted write, conflict and backup OK')
