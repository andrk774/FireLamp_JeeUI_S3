"""Exercise actual in-place APK upgrades through a disposable Android emulator's UI.

Default: build the released Git revisions using one throwaway signing key.
The default chain includes a verified 1.7 fixture. Alternatively use signed local files:
    python3 extra/tests/remote_upgrade.py --apks v13.apk v14.apk v16.apk v17.apk v18.apk v19.apk v110.apk v111.apk v112.apk --voice
"""
import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from xml.etree import ElementTree
from zipfile import ZipFile

PACKAGE='ru.firelamp.remote'
REMOTE_18='7e5076dc865424c1926591b74ef1f4ca47c91e82'
REMOTE_19='5dc7db98c787476c33f0303e291827975d9dc5a2'
REMOTE_110='8f10f8219e7f8c6ac446691e3dfaf24514ee1944'
REMOTE_111='33155ddca68213288b889b493c2bfe128d69b43b'
REVISIONS=('b7126336954db42f803f2028e8536c8d7d525dde','2871f20c441a085743e540e07f2d2aac578bef56',
           '14f90a4926d205ea1498eb33959201f2b9c876ec',REMOTE_18,REMOTE_19,REMOTE_110,REMOTE_111,'HEAD')
TIMEOUT=100
SERIAL=os.environ.get('ANDROID_SERIAL','')
ROOM='UpgradeDemo'
POLL='Каждые 30 с'


def adb(*args):
    # Never silently switch from the selected emulator to a physical device.
    dest=['-s',SERIAL] if SERIAL else ['-e']
    return subprocess.check_output(['adb',*dest,*args],text=True,timeout=TIMEOUT).strip()


def tool(name):
    root=os.environ.get('BUILD_TOOLS') or str(Path(os.environ['ANDROID_HOME'])/'build-tools/35.0.0')
    return str(Path(root)/name)


def metadata(apk):
    badging=subprocess.check_output([tool('aapt'),'dump','badging',str(apk)],text=True)
    match=re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'",badging,re.M)
    if not match or match[1]!=PACKAGE:
        raise ValueError('Unexpected Android package')
    report=subprocess.check_output([tool('apksigner'),'verify','--print-certs',str(apk)],text=True)
    signers=re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$',report,re.M)
    if not signers:
        raise ValueError('Missing APK signer')
    return int(match[2]),match[3],sorted(signers)


def check_chain(apks):
    chain=[]
    previous=0
    signer=None
    for apk in apks:
        code,name,cert=metadata(apk)
        if code<=previous or signer and cert!=signer:
            raise ValueError('Expected strictly increasing version codes and identical signing certificates')
        chain.append((apk,name))
        previous,signer=code,cert
    return chain


def check_capability(apk):
    def tree(file):
        return subprocess.check_output([tool('aapt'),'dump','xmltree',str(apk),file],text=True)
    manifest=tree('AndroidManifest.xml')
    shortcuts=tree('res/xml/shortcuts.xml')
    if any(value not in manifest for value in ['android.app.shortcuts','android.intent.action.SEARCH',
                                                'android.intent.action.VIEW','"firelamp"','"room"']):
        raise ValueError('Missing search or shortcut registration')
    if any(value not in shortcuts for value in ['actions.intent.OPEN_APP_FEATURE','"feature"','"room"',
                                                 'firelamp://room/{room}','android.intent.action.VIEW']):
        raise ValueError('Missing feature-to-room binding')


def dump():
    # Capture only the disposable test app. Do not export screenshots or UI dumps.
    filename='/sdcard/firelamp-upgrade.xml'
    xml=adb('shell',f'uiautomator dump {filename} >/dev/null && cat {filename}')
    return ElementTree.fromstring(xml)


def locate(root,label):
    for node in root.iter('node'):
        if node.get('package')!=PACKAGE:
            continue
        values=[node.get(k,'') for k in ('text','content-desc','class')]
        if not any(label==v or (label!='Настройки' and label in v) for v in values):
            continue
        bounds=re.findall(r'-?\d+',node.get('bounds',''))
        if len(bounds)==4:
            x,y,r,b=map(int,bounds)
            if r>x and b>y:
                return str((x+r)//2),str((y+b)//2)
    return None


def find(*labels):
    deadline=time.monotonic()+TIMEOUT
    while True:
        time.sleep(.55)
        try:
            root=dump()
            hits=[locate(root,label) for label in labels]
            if all(hits):
                return hits[0]
            # The welcome card added in 1.8 can push demo controls below the fold.
            if ROOM in labels and locate(root,'Попробовать демо'):
                adb('shell','input','tap',*locate(root,'Попробовать демо'))
        except (subprocess.CalledProcessError,ElementTree.ParseError):
            pass
        if time.monotonic()>deadline:
            raise RuntimeError('UI element not found: '+', '.join(labels))


def tap(label,*also):
    adb('shell','input','tap',*find(label,*also))


def start():
    result=adb('shell','am','start','-W','-n',PACKAGE+'/.MainActivity')
    if 'Error:' in result:
        raise RuntimeError('Cannot open Remote')


def prepare():
    print('Set demo name and interval through the Remote UI',flush=True)
    tap('Настройки')
    tap('Обновление данных')
    tap('30 с')
    tap('Настройки проекта',POLL)
    tap('android.widget.EditText')
    adb('shell','input','keyevent','123',*(['67']*15))
    adb('shell','input','text',ROOM)
    if 'mInputShown=true' in adb('shell','dumpsys','input_method'):
        adb('shell','input','keyevent','4')
    tap('Сохранить')
    time.sleep(2)


def check_ui(name):
    # The room title, power and brightness controls must be on the same panel.
    tap('Настройки',ROOM,'Питание','Яркость')
    find(ROOM,POLL)
    print('Remote '+name+' retained the room, control labels and 30 s interval',flush=True)


def voice():
    # No accounts, microphone, API keys or physical lamps needed.
    for action,options in [('SEARCH',['--es','query','AbsentTestRoom']),
                           ('VIEW',['-d','firelamp://room/AbsentTestRoom'])]:
        adb('shell','am','force-stop',PACKAGE)
        result=adb('shell','am','start','-W','-a','android.intent.action.'+action,*options,'-p',PACKAGE)
        if 'Error:' in result or PACKAGE not in result:
            raise RuntimeError('Android could not resolve '+action)
        find('Комната не найдена')
        print('Android '+action+' opened room search without issuing a lamp command',flush=True)


def prepare_17(app):
    # Version 1.7 shipped as a source archive without a separate Git commit.
    # Apply its small backwards delta to an isolated export of the pinned 1.8.
    fixtures=Path(__file__).resolve().with_name('remote_android')
    subprocess.run(['git','apply','--no-index','--unidiff-zero',fixtures/'v1.7.patch'],cwd=app,check=True)
    files=[app/'build.sh',app/'tools/city_slices.py']
    files.extend(p for p in (app/'app/src/main').rglob('*') if p.is_file())
    digest=hashlib.sha256()
    for path in sorted(files,key=Path.as_posix):
        digest.update(path.relative_to(app).as_posix().encode()+b'\0'+hashlib.sha256(path.read_bytes()).digest())
    if digest.hexdigest()!=(fixtures/'v1.7.sha256').read_text().strip():
        raise ValueError('Remote 1.7 build inputs differ from the archived release')


def build(folder,revisions):
    env=dict(os.environ,SIGN_DIR=str(folder/'sign'))
    apks=[]
    targets=[(rev,False) for rev in revisions]
    if tuple(revisions)==REVISIONS:
        targets.insert(REVISIONS.index(REMOTE_18),(REMOTE_18,True))
    for n,(revision,fixture) in enumerate(targets):
        if not re.fullmatch('[0-9a-f]{7,40}|HEAD',revision):
            raise ValueError('Use a commit hash or HEAD')
        archive=folder/'app.tar'
        subprocess.run(['git','archive','--output',str(archive),revision,'android/FireLampRemote'],check=True)
        dest=folder/str(n)
        dest.mkdir()
        exclude=['--exclude=*/assets/'+name+'.js' for name in ('personas','house-view','household')] if fixture else []
        subprocess.run(['tar','xf',str(archive),'-C',str(dest),*exclude],check=True)
        app=dest/'android/FireLampRemote'
        if fixture:
            prepare_17(app)
        subprocess.run(['bash','build.sh'],cwd=app,env=env,check=True)
        apks.append(app/'build/FireLamp-Remote.apk')
    return apks


def cold_web(folder,chain):
    """Verify the APK web assets using a fresh Chromium process for each release."""
    assets=[]
    for index,(apk,version) in enumerate(chain):
        if not re.fullmatch(r'[0-9]+(?:[.][0-9]+)*',version):
            raise ValueError('Unexpected version name')
        path=folder/('assets-'+str(index)+'-'+version)
        path.mkdir()
        with ZipFile(apk) as z:
            if b'https://app.local/index.html' not in z.read('classes.dex'):
                raise ValueError('The WebView origin has changed')
            for item in z.infolist():
                if re.fullmatch(r'assets/[A-Za-z0-9_-]+[.][a-z0-9]+',item.filename):
                    (path/Path(item.filename).name).write_bytes(z.read(item))
        assets.append(path)
    script=Path(__file__).with_name('remote_cold.cjs')
    subprocess.run(['node',script,folder/'web-profile',*assets],check=True)


def instrument(step):
    result=adb('shell','am','instrument','-w','-r','-e','step',step,
               'ru.firelamp.upgrade/ru.firelamp.upgrade.UpgradeRunner')
    # am instrument can exit zero for a failed test or a crashed target.
    if ('INSTRUMENTATION_RESULT: firelamp=passed' not in result.splitlines()
            or 'INSTRUMENTATION_CODE: -1' not in result.splitlines()):
        reason=next((s for s in result.splitlines() if s.startswith('INSTRUMENTATION_RESULT: firelamp=')),
                    'instrumentation failed or target exited')
        # Only the fresh CI emulator runs this path. Do not dump page contents,
        # personal data or an unfiltered system log into the public workflow.
        if os.environ.get('GITHUB_ACTIONS')=='true':
            for line in result.splitlines():
                if line.startswith(('INSTRUMENTATION_CODE:', 'INSTRUMENTATION_FAILED:',
                                    'INSTRUMENTATION_RESULT: shortMsg=')):
                    print(line[:180],flush=True)
            entries=adb('logcat','-d','-v','brief','-t','1500')
            relevant=[s[:240] for s in entries.splitlines()
                      if re.match(r'^[IEWF]/(FireLampTest|AndroidRuntime|libc|DEBUG)\s*\(',s)
                      and re.search(r'FireLampTest|ru\.firelamp|FATAL EXCEPTION|[Ee]xception|[Ee]rror|signal [0-9]+',s)]
            for line in relevant[-32:]:
                print(line,flush=True)
        raise RuntimeError(step+': '+reason)
    print('Android WebView '+step+' passed',flush=True)


def upgrade(args):
    with tempfile.TemporaryDirectory() as tmp:
        if args.instrumented and (args.apks or args.resume or args.installed_first or args.cold_web):
            raise ValueError('Instrumentation requires a fresh emulator and locally built revisions')
        chain=check_chain(args.apks or build(Path(tmp),args.revisions))
        if args.instrumented:
            subprocess.run(['bash',Path(__file__).with_name('remote_android')/'build_runner.sh',tmp],check=True)
        if args.voice:
            check_capability(chain[-1][0])
        print('Verified signing and version order: '+' → '.join(v for _,v in chain),flush=True)
        if args.cold_web:
            cold_web(Path(tmp),chain)
        if args.check_only or args.cold_web:
            return
        if (SERIAL and not re.fullmatch('emulator-[0-9]+',SERIAL)) or adb('shell','getprop','ro.kernel.qemu')!='1':
            raise RuntimeError('A disposable emulator is required')
        if adb('shell','getprop','sys.boot_completed')!='1':
            raise RuntimeError('Wait for the emulator to finish booting')
        installed='package:'+PACKAGE in adb('shell','pm','list','packages',PACKAGE).splitlines()
        if installed!=bool(args.installed_first or args.resume):
            raise RuntimeError('Unexpected emulator state. Start with a fresh emulator')
        if installed:
            info=adb('shell','dumpsys','package',PACKAGE)
            if 'versionName='+chain[0][1] not in info.split():
                raise RuntimeError('First APK and installed version differ')
        for i,(apk,name) in enumerate(chain):
            if i or not installed:
                if i:
                    adb('shell','am','force-stop',PACKAGE)
                print('Installing Remote '+name,flush=True)
                if 'Success' not in adb('install','--no-incremental',*(['-r'] if i else []),str(apk)):
                    raise RuntimeError('APK installation failed')
            if args.instrumented:
                if not i:
                    if 'Success' not in adb('install','--no-incremental','-t',str(Path(tmp)/'runner.apk')):
                        raise RuntimeError('Test-only APK installation failed')
                    instrument('seed')
                instrument('check')
                print('Remote '+name+' retained the demo room, five bindings and 30 s interval',flush=True)
                continue
            if not i and args.resume:
                adb('shell','am','force-stop',PACKAGE)
            if i or not args.installed_first:
                start()
            if not i and not args.resume:
                prepare()
            check_ui(name)
        if args.voice:
            if args.instrumented:
                instrument('search')
                instrument('view')
            else:
                voice()


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    source=cli.add_mutually_exclusive_group()
    source.add_argument('--apks',nargs='+',type=Path,help='Signed local APKs in upgrade order')
    source.add_argument('--revisions',nargs='+',default=REVISIONS,help='Git commits in upgrade order')
    state=cli.add_mutually_exclusive_group()
    state.add_argument('--installed-first',action='store_true',help='First APK already open on a clean emulator')
    state.add_argument('--resume',action='store_true',help='First APK already contains the upgrade test state')
    cli.add_argument('--instrumented',action='store_true',help='Check the real WebView using a separate, test-only APK')
    cli.add_argument('--voice',action='store_true',help='Verify packaged shortcuts and dispatch real SEARCH and VIEW intents')
    cli.add_argument('--cold-web',action='store_true',help='Verify APK assets across cold Chromium launches, without ADB')
    cli.add_argument('--check-only',action='store_true',help='Only verify APKs, without any ADB operations')
    cli.add_argument('--timeout',type=int,default=TIMEOUT,help='Seconds per operation on slow emulators')
    args=cli.parse_args()
    TIMEOUT=args.timeout
    upgrade(args)
