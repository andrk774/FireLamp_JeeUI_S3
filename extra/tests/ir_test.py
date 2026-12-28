"""Exercise the real falling-edge ISR and queue loop using simulated NEC timings."""
from pathlib import Path
import subprocess
import tempfile

code = (Path(__file__).resolve().parents[2] / 'src/modules/irremote/irremote.cpp').read_text()
defines = '\n'.join(line for line in code.splitlines() if line.startswith('#define IR_REPEAT_'))
methods = code[code.index('void IRAM_ATTR IRRemote::_isr'):code.index('void IRRemote::_on_code')]
test = r'''
#include <cassert>
#include <cstdint>
#include <deque>
#include <vector>
#define IRAM_ATTR
using BaseType_t=int;
enum {pdFALSE=0,pdTRUE=1,portMAX_DELAY=0};
int64_t clockUs=500000;
int64_t esp_timer_get_time(){return clockUs;}
void portYIELD_FROM_ISR(){}
void vTaskDelete(void*){}
std::deque<uint32_t> events;
void xQueueSendFromISR(int,uint32_t* v,int*){events.push_back(*v);}
int xQueueReceive(int,uint32_t* v,int){*v=events.front();events.pop_front();return pdTRUE;}
struct IRRemote {
  int64_t _last_edge=0,_last_frame=0;
  unsigned _bits=0,_data=0;
  bool _rx=false,_run=true;
  int _q=0;
  void* _task_h=nullptr;
  std::vector<uint32_t> presses;
  static void _isr(void*);
  void _loop();
  void _on_code(uint32_t code,bool repeat){
    presses.push_back(code);
    assert(repeat==(presses.size()==2));
    if(events.empty())_run=false;
  }
  void edge(int dt){clockUs+=dt;_isr(this);}
  void send(uint32_t n){
    edge(50000);edge(13500);
    for(int i=0;i<32;i++)edge((n>>i)&1?2250:1125);
  }
};
''' + defines + '\n' + methods + r'''
int main(){
  IRRemote ir;
  ir.send(0x12345678);assert(events.empty());
  ir.edge(13500);ir.edge(1650);assert(!ir._rx);
  ir.send(0xba45ff00); // command 0x45, high bit set
  ir.edge(41000);ir.edge(11250);
  ir.edge(350000);ir.edge(11250); // expired repeat
  ir.send(0x00ff1234); // extended address
  assert(events.size()==3);
  ir._loop();
  assert((ir.presses==std::vector<uint32_t>{0xba45ff00,0xba45ff00,0x00ff1234}));
}
'''
with tempfile.TemporaryDirectory() as work:
    target = Path(work)/'ir'
    subprocess.run(['g++','-std=c++17','-x','c++','-','-o',target],input=test,text=True,check=True)
    subprocess.run([target],check=True)
print('NEC decoding, repeats, noise and extended address OK')
