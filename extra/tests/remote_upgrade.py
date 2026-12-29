"""Check the signed 1.3 to 1.4 upgrade on a fresh disposable Android emulator."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from xml.etree import ElementTree

PACKAGE='ru.firelamp.remote'
REVISIONS=('b7126336954db42f803f2028e8536c8d7d525dde','2871f20c441a085743e540e07f2d2aac578bef56')

def adb(*args):
    return subprocess.check_output(['adb','-e',*args],text=True,timeout=80).strip()

def find(label):
    for _ in range(10):
        time.sleep(.5)
        adb('shell','uiautomator','dump','/sdcard/firelamp-screen.xml')
        root=ElementTree.fromstring(adb('exec-out','cat','/sdcard/firelamp-screen.xml'))
        for node in root.iter('node'):
            values=[node.get(k,'') for k in ('text','content-desc','class')]
            if any(label==v or (label!='Настройки' and label in v) for v in values):
                x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
                if r>x and b>y:
                    return str((x+r)//2),str((y+b)//2)
    raise RuntimeError('UI element not found: '+label)

def tap(label):
    adb('shell','input','tap',*find(label))

def start():
    adb('shell','am','start','-W','-n',PACKAGE+'/.MainActivity')
    tap('Настройки')

def upgrade():
    if adb('shell','getprop','ro.kernel.qemu')!='1' or PACKAGE in adb('shell','pm','list','packages',PACKAGE):
        raise RuntimeError('A fresh emulator without an existing installation is required')
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)
        env=dict(os.environ,SIGN_DIR=str(folder/'sign'))
        apks=[]
        for revision in REVISIONS:
            archive=folder/'app.tar'
            subprocess.run(['git','archive','--output',str(archive),revision,'android/FireLampRemote'],check=True)
            dest=folder/revision
            dest.mkdir()
            subprocess.run(['tar','xf',str(archive),'-C',str(dest)],check=True)
            app=dest/'android/FireLampRemote'
            subprocess.run(['bash','build.sh'],cwd=app,env=env,check=True)
            apks.append(str(app/'build/FireLamp-Remote.apk'))
        adb('install',apks[0])
        start()
        tap('Обновление данных')
        tap('30 с')
        find('Каждые 30 с')
        tap('Настройки проекта')
        tap('android.widget.EditText')
        adb('shell','input','keyevent','123',*(['67']*15))
        adb('shell','input','text','UpgradeDemo')
        adb('shell','input','keyevent','4')
        tap('Сохранить')
        find('UpgradeDemo')
        time.sleep(2)
        adb('shell','am','force-stop',PACKAGE)
        adb('install','-r',apks[1])
        start()
        find('UpgradeDemo')
        find('Каждые 30 с')
        print('Remote 1.3 to 1.4 retained the renamed demo and polling interval')

if __name__=='__main__':
    upgrade()
