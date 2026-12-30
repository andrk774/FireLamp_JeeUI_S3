"""Run real RoomWidget.target on a JVM using minimal Intent and Uri value objects.

This covers the bridge while CI has no Android emulator. The launch and APK
registrations themselves are exercised by remote_upgrade.py --voice.
"""
import json
import os
from pathlib import Path
import subprocess
import tempfile

SOURCE=Path(__file__).resolve().parents[2]/'android/FireLampRemote/app/src/main/java/ru/firelamp/remote'
INTENT="""package android.content;
public final class Intent {
    private final String action, value;
    public Intent(String action,String value) { this.action=action; this.value=value; }
    public String getAction(){return action;}
    public String getDataString(){return value;}
    public String getStringExtra(String key){return "query".equals(key)?value:null;}
}"""
URI="""package android.net;
public final class Uri {
    public static String decode(String s) throws Exception {
        return java.net.URLDecoder.decode(s.replace("+","%2B"),"UTF-8");
    }
}"""
TEST="""package ru.firelamp.remote;
import android.content.Intent;
final class IntentRoutes {
    public static void main(String[] args){
        for(String query:args){
            String action=query.startsWith("firelamp:")?"VIEW":"SEARCH";
            System.out.println(RoomWidget.target(null,new Intent("android.intent.action."+action,query)));
        }
    }
}"""


def routes():
    jar=os.environ.get('ANDROID_JAR') or str(Path(os.environ['ANDROID_HOME'])/'platforms/android-35/android.jar')
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)
        sources={'MainActivity':'package ru.firelamp.remote; class MainActivity {}',
                 'Intent':INTENT,'Uri':URI,'IntentRoutes':TEST}
        for name,source in sources.items():
            (folder/(name+'.java')).write_text(source)
        def compile_java(*files):
            subprocess.run(['javac','--release','11','-classpath',os.pathsep.join([tmp,jar]),'-d',tmp,*files],
                           cwd=folder,check=True)
        compile_java(SOURCE/'RoomWidget.java','MainActivity.java')
        compile_java('Intent.java','Uri.java','IntentRoutes.java')
        out=subprocess.check_output(['java','-cp',os.pathsep.join([tmp,jar]),'ru.firelamp.remote.IntentRoutes',
                                     ' FIRST ','firelamp://room/First','firelamp://room/No%20Match',
                                     'firelamp://room/First/off','firelamp://room/First?on=1','a'*61],text=True)
        result=out.splitlines()
        assert result==['find: FIRST ','find:First','find:No Match','invalid','invalid','invalid'],result
        return result[:3]


if __name__=='__main__':
    print(json.dumps(routes()))
