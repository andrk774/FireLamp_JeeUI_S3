"""Compile the real startup sequence for three profiles and exercise the alarm scheduler."""
from pathlib import Path
import subprocess
import tempfile

tests = Path(__file__).resolve().parent
root = tests.parents[1]
deps = root / '.pio/libdeps'
headers = next((deps / env / 'ArduinoJson/src' for env in ('esp32S3_16MiB', 'esp32')
                if (deps / env / 'ArduinoJson/src/ArduinoJson.h').is_file()), None)
if headers is None:
    raise SystemExit('Install the normal PlatformIO project dependencies first')


def run(source, *flags):
    with tempfile.TemporaryDirectory() as temp:
        target = Path(temp) / 'startup'
        subprocess.run(['g++', '-std=c++17', '-Wall', '-Wextra', '-Wno-unused-parameter', '-Wno-unused-function', '-Wno-unused-variable',
                        '-I' + str(headers), '-I' + str(tests / 'pro_stubs'), '-I' + str(tests),
                        *flags, '-x', 'c++', '-', '-o', target], input=source, text=True, check=True)
        subprocess.run([target], check=True, env={'TZ': 'UTC'})


module = (root / 'src/main.cpp').read_text(encoding='utf-8')
module = '\n'.join(line for line in module.splitlines() if not line.startswith('#include "'))
boot = Path(__file__).with_suffix('.cpp.in').read_text(encoding='utf-8')
for flags in ([], ['-DFIRELAMP_LITE'], ['-DFIRELAMP_PRO']):
    run(boot.replace('// PRODUCTION_MODULE', module), *flags)

# Reuse the existing host fixtures, including the actual studio_api.hpp implementation.
# Model the externally observable effect of the sleep timer, power(false), at the
# beginning or end of the scheduler's iteration. There is no simulated wall clock drift.
stubs = (tests / 'studio_api_test.cpp').read_text(encoding='utf-8').split('int main(')[0]
stubs = stubs.replace('int lastBri=', 'bool powered=false;unsigned wakes=0;int lastBri=')
stubs = stubs.replace('  if(type==evt::lamp_t::brightness)', '''
  if(type==evt::lamp_t::pwron){powered=true;++wakes;}
  if(type==evt::lamp_t::pwroff)powered=false;
  if(type==evt::lamp_t::brightness)''')
stubs = stubs.replace('bool getPwr(){return true;}', 'bool getPwr(){return powered;}')
run(stubs + r'''
int main(){
  using namespace studio;
  for(bool sleepFirst: {true,false}){
    time_t epoch=time(nullptr);
    std::tm stamp{};
    localtime_r(&epoch,&stamp);
    alarmConfig.minute=stamp.tm_hour*60+stamp.tm_min;
    alarmConfig.days=127;
    alarmConfig.duration=20;
    calendar.catchUp=1;
    wakes=0;lastDay=-1;nowMs=500000;powered=true;rising=false;
    if(sleepFirst)powered=false;
    tick();
    assert(wakes==1&&powered&&rising);
    if(!sleepFirst)powered=false;
    nowMs+=4000;
    tick();
    assert(wakes==1&&rising==sleepFirst&&powered==sleepFirst);
  }
  puts("Alarm coinciding with sleep: both scheduler orders tested, no repeated wake");
}
''')

fixtures = (tests / 'restore_test.cpp').read_text(encoding='utf-8').split('int main(')[0]
run(fixtures + (tests / 'bench_presets.cpp.in').read_text(encoding='utf-8'))
