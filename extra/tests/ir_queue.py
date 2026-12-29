"""Drive the real Pro GPIO ISR and task loop with a deterministic host queue."""
from pathlib import Path
import subprocess
import tempfile

root=Path(__file__).resolve().parents[2]
module=(root/'src/modules/irremote/irremote.cpp').read_text()
defines='\n'.join(line for line in module.splitlines() if line.startswith('#define IR_REPEAT_'))
methods=module[module.index('void IRAM_ATTR IRRemote::_isr'):module.index('void IRRemote::_on_code')]
source=r'''
#include <cstdint>
#include <cassert>
#include <deque>
#include <vector>
#include <functional>
#include "ir_profiles.hpp"
using namespace handset;
#define FIRELAMP_PRO
#define IRAM_ATTR
#define pdMS_TO_TICKS(x) (x)
using BaseType_t=int;
enum {pdFALSE=0,pdTRUE=1,LOW=0};
uint64_t us=500000;
uint32_t millis(){return us/1000;}
int64_t esp_timer_get_time(){return us;}
int pin=1;
int digitalRead(int){return pin;}
void portYIELD_FROM_ISR(){}
void vTaskDelete(void*){}
std::deque<uint32_t> queue;
std::deque<std::function<void()>> steps;
int xQueueSendFromISR(int,uint32_t* v,int*){
  if(queue.size()>=192)return pdFALSE;
  queue.push_back(*v);return pdTRUE;
}
void xQueueReset(int){queue.clear();}
int xQueueReceive(int,uint32_t* v,int);
namespace gear {bool childLocked;int cfg[1]{};enum {rc5Mode};}
struct Lamp {bool on=true;bool getPwr(){return on;}} myLamp;
struct IRRemote{
  int64_t _change=0,_last_edge=0,_last_frame=0;
  uint32_t _bits=0,_data=0;
  bool _rx=false,_run=true;
  int _q=0,_gpio=0;
  void *_task_h=nullptr;
  enum class action_t {count=43};
  static void _isr(void*);
  void _loop();
  std::vector<int> executed;
  void _exec(action_t a,bool){executed.push_back(int(a));}
  void _on_code(uint32_t,bool){assert(false);}
  void edge(unsigned dt){us+=dt;pin=!pin;_isr(this);}
  void nec(bool repeat=false){
    edge(20000);edge(9000);edge(repeat?2250:4500);
    if(!repeat)for(int i=0;i<32;i++){edge(560);edge((0xba45ff00u>>i)&1?1680:560);}
    edge(560);
  }
} ir;
int xQueueReceive(int,uint32_t* v,int){
  if(queue.empty()){
    if(steps.empty()){ir._run=false;return pdFALSE;}
    auto f=steps.front();steps.pop_front();f();
    if(queue.empty()){us+=15000;return pdFALSE;}
  }
  *v=queue.front();queue.pop_front();return pdTRUE;
}
''' +defines+'\n'+methods+r'''
int main(){
  auto &key=profiles.keys[0];
  key.type=NEC;key.value[1]=255;key.value[2]=0x45;key.value[3]=0xba;
  key.gesture[0]={{1,2,3}};
  online=true;
  auto press=[](){ir.nec();};
  auto idle=[](){};
  auto busy=[](){us+=210000;ir.edge(16000);ir.edge(560);};
  steps={
    press,idle,busy,busy,idle,
    [](){assert((ir.executed==std::vector<int>{1,2,3}));},
    press,idle,[](){myLamp.on=false;ir.nec(true);},idle,busy,idle,
    [](){assert(ir.executed.size()==4);myLamp.on=true;},
    press,idle,[&](){++version;busy();},idle,
    [](){assert(ir.executed.size()==5);},
    press,idle,[&](){assert(startLearning(millis()));busy();},idle,press,idle,
    [](){assert(ir.executed.size()==6&&learned.value==0xba45ff00u&&!armed);},
    [](){ir.nec();for(int i=0;i<160;++i)ir.edge(560);},idle,
    [](){assert(dropped.load()>0&&ir.executed.size()==6);},
    [](){profiles.enabled=0;},press,idle,
    [](){assert(ir.executed.size()==6&&filtered==1);profiles.enabled=511;profiles.knownOnly=true;profiles.keys[0].value[0]=1;},press,idle,
    [](){assert(ir.executed.size()==6&&filtered==2);},
    [](){pin=0;us+=300000;},[](){assert(stuck);pin=1;},idle,[](){assert(!stuck);}
  };
  ir._loop();
}
'''
with tempfile.TemporaryDirectory() as td:
    exe=Path(td)/'queue'
    subprocess.run(['g++','-std=c++17','-I'+str(root/'src'),'-x','c++','-','-o',exe],
                   input=source,text=True,check=True)
    subprocess.run([exe],check=True)
print('IR: Pro ISR, overflow, repeats, delayed actions, profile edit and learn OK')
