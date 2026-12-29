"""Cycle the unmodified Session::pump under ASan with the existing mock codecs."""
import os
from pathlib import Path
import subprocess
import tempfile

root=Path(__file__).resolve().parents[2]
fixture=(root/'tests/radio_player_test.cpp').read_text(encoding='utf-8')
assert fixture.count('int main(){')==1
source=fixture.split('int main(){')[0]+r'''
extern "C" size_t __sanitizer_get_current_allocated_bytes();
int main(){
    Bytes mp3Data,aacData,broken={'I','D','3',4,0,0,0,0,0,128};
    mp3(mp3Data,4);
    aac(aacData,4);
    auto cycle=[&](){
        for(auto* good:{&mp3Data,&aacData}){
            {
                Run player;
                assert(!player.go(*good));
                assert(player.s.ready && drv.attempts==4 && drv.releases==1);
            }
            {
                Run stopped;
                drv.cancel=Cancel::write;
                stopped.go(*good);
                assert(drv.releases==1 && levels==0);
            }
            {
                Run rejected;
                const char* error=rejected.go(broken);
                assert(error && !rejected.s.ready && drv.attempts==0);
            }
        }
        // Drop any allocations retained by test vectors before sampling.
        reset();
    };
    for(int i=0;i<4;++i)cycle();
    const auto baseline=__sanitizer_get_current_allocated_bytes();
    for(int i=0;i<128;++i){
        cycle();
        assert(__sanitizer_get_current_allocated_bytes()==baseline);
    }
    std::cout<<"128 MP3/AAC/cancel/broken-header cycles, 768 sessions. Stable live heap after warm-up.\n";
}
'''
with tempfile.TemporaryDirectory() as tmp:
    binary=Path(tmp)/'radio-reuse'
    command=[os.getenv('CXX','g++'),'-std=c++17','-O1','-g','-ffunction-sections',
             '-fdata-sections','-Wl,--gc-sections','-fsanitize=address,undefined',
             '-fno-sanitize-recover=all','-fno-omit-frame-pointer','-no-pie','-DFIRELAMP_PRO',
             '-DLAMP_FEATURE_RADIO','-Itests/radio_player_mocks','-Ivendor/esp_audio_codec',
             '-Itests','-x','c++','-','-o',str(binary)]
    subprocess.run(command,input=source,text=True,cwd=root,check=True)
    subprocess.run([binary],env=dict(os.environ,ASAN_OPTIONS='detect_leaks=1'),timeout=60,check=True)
