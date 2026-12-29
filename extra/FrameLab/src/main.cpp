// FireLamp FrameLab. Standalone bench, no Wi-Fi, NVS or flash writes by the app.
#include <Arduino.h>
#include <Wire.h>
#include <atomic>
#include <esp32-hal-rmt.h>
#include "engine.h"

namespace {
using namespace lab;
constexpr int dataPin=5,irPin=4,adcPin=1,encA=6,encB=7,sdaPin=8,sclPin=9;
constexpr unsigned frameUs=40000,irDepth=128;
constexpr uint8_t plusCommand=0x18,minusCommand=0x52;
StaticQueue_t irControl;
uint32_t pulseStore[irDepth];
QueueHandle_t edges;
std::atomic<unsigned> dropped{0};
uint32_t lastEdge=0;
void ARDUINO_ISR_ATTR falling(){
    const uint32_t t=micros();
    uint32_t dt=t-lastEdge;
    lastEdge=t;
    BaseType_t wake=pdFALSE;
    if(xQueueSendFromISR(edges,&dt,&wake)!=pdTRUE)dropped.fetch_add(1,std::memory_order_relaxed);
    if(wake)portYIELD_FROM_ISR();
}
Scene scene;
Palette localColors;
Color *external=nullptr;
Nec decoder;
Encoder encoder;
Journal journal;
bool matrix=false,ir=false,knob=false,sensor=false,mic=false;
uint32_t extraUs=0,tick=0,nextFrame=0,nextIcon=0,minuteAt=0;
unsigned streamed=presets,irCount=0;
int lastKey=-1;
rmt_data_t pulses[pixels*24];
bool show(){
    if(!matrix)return true;
    unsigned offset=0;
    // Row 0 starts at top left. Neighbouring rows run in opposite directions.
    for(unsigned y=0;y<height;++y)for(unsigned x=0;x<width;++x){
        auto c=scene.frame[y*width+((y&1)?width-1-x:x)];
        for(uint8_t channel:{c.g,c.r,c.b})for(unsigned mask=128;mask;mask>>=1){
            auto &bit=pulses[offset++];
            bit.level0=1;
            bit.level1=0;
            bit.duration0=(channel&mask)?8:4;
            bit.duration1=(channel&mask)?5:9;
        }
    }
    if(!rmtWrite(dataPin,pulses,offset,25)){
        journal.record(4,millis());
        // Never reuse the RMT buffer while a timed-out transfer can still own it.
        rmtDeinit(dataPin);
        matrix=false;
        return false;
    }
    delayMicroseconds(300);
    return true;
}
std::atomic<int> simulation{-1};
struct Bus {
    bool online=false;
    bool write(uint8_t command){
        if(simulation.load()>=0)return simulation.load()!=(command==1?1:2);
        if(!online)return false;
        Wire.beginTransmission(0x23);
        Wire.write(command);
        return Wire.endTransmission()==0;
    }
    bool read(uint16_t &value){
        if(simulation.load()>=0){value=120;return simulation.load()!=3;}
        if(!online || Wire.requestFrom(uint8_t(0x23),size_t(2))!=2)return false;
        const int high=Wire.read(),low=Wire.read();
        if(high<0||low<0)return false;
        value=(high<<8)|low;return true;
    }
};
struct Reading {uint32_t attempts,errors;uint16_t raw;uint8_t icon,lastError;};
QueueHandle_t readings;
Reading reading{};
void measureLight(void *){
    Bus bus;
    LightSensor bh;
    Journal log;
    bh.next=millis();
    for(;;){
        if(simulation.load()<0 && !bus.online && due(millis(),bh.next)){
            bus.online=Wire.begin(sdaPin,sclPin,100000);
            if(bus.online)Wire.setTimeOut(12);
        }
        bh.poll(millis(),bus,log);
        const uint8_t error=log.count?log.at(log.count-1).code:0;
        const Reading data{bh.attempts,bh.failures,bh.raw,bh.icon,error};
        xQueueOverwrite(readings,&data);
        delay(5);
    }
}

struct Audio {uint32_t epoch;int16_t buffer[samples];};
QueueHandle_t blocks;
std::atomic<uint32_t> wanted{0};
uint32_t generation=0;
bool wantAudio=false,waitAudio=false;
Audio sound{};
void capture(void *){
    // Independent ADC sampler. Nominal 8 kHz, no clock-accuracy guarantee.
    Audio part{};
    for(;;){
        if(!(part.epoch=wanted.load())){delay(10);continue;}
        uint32_t next=micros();
        int32_t sum=0;
        for(unsigned i=0;i<samples;++i){
            const int32_t gap=int32_t(next-micros());
            if(gap>0)delayMicroseconds(gap);
            part.buffer[i]=analogRead(adcPin);sum+=part.buffer[i];
            next+=125;
        }
        for(auto &item:part.buffer)item-=sum/int32_t(samples);
        if(wanted.load()==part.epoch)xQueueOverwrite(blocks,&part);
        delay(3);
    }
}
void syncAudio(){
    const bool active=mic && scene.mode==Music && scene.brightness.pending.level;
    if(active==wantAudio)return;
    if(!++generation)++generation;
    wantAudio=active;
    waitAudio=active;
    wanted.store(active?generation:0);
}
void drain(){
    if(ir){
        uint32_t d;
        for(unsigned n=0;n<irDepth && xQueueReceive(edges,&d,0)==pdTRUE;++n){
            const int key=decoder.accept(d);
            if(key<0)continue;
            lastKey=key;++irCount;
            if(key==plusCommand)scene.brightness.step(Infrared,1);
            if(key==minusCommand)scene.brightness.step(Infrared,-1);
        }
    }
    if(knob){
        const int direction=encoder.update((digitalRead(encA)<<1)|digitalRead(encB));
        if(direction)scene.brightness.step(Knob,direction);
    }
    syncAudio();
}
void draw(){
    syncAudio();
    if(scene.mode==Music && scene.brightness.pending.level){
        if(mic){
            if(xQueueReceive(blocks,&sound,0)!=pdTRUE||sound.epoch!=generation)return;
            waitAudio=false;
        }else{
            for(unsigned j=0;j<samples;++j)
                sound.buffer[j]=int16_t(700*std::sin(6.2831853f*(1+((tick/8)%8))*j/samples));
        }
    }
    const auto start=micros();
    if(scene.render(tick++,localColors,sound.buffer)){
        if(extraUs && scene.brightness.applied.level)delay(extraUs/1000);
        show();
        scene.stats.measure(micros()-start,frameUs);
    }
}
void status(){
    const auto &s=scene.stats;
    const auto &b=scene.brightness;
    Serial.printf("{\"frameLab\":1,\"simulation\":%d,\"mode\":%u,\"preset\":%u,\"minute\":%u,\"level\":%u,\"seq\":%u,\"source\":%u,\"pending\":%u,\"commits\":%u,"
                  "\"matrix\":%d,\"ir\":%d,\"knob\":%d,\"irKey\":%d,\"irCount\":%u,\"irDrops\":%u,"
                  "\"frames\":%u,\"skips\":%u,\"budgetUs\":%u,\"worstUs\":%u,\"late\":%u,\"latePercent\":%.3f,\"detailStep\":%u,"
                  "\"arenaBytes\":%u,\"glyphHits\":%u,\"glyphLoads\":%u,\"transforms\":%u,\"mic\":%d,\"waitingMic\":%d,"
                  "\"sensor\":%d,\"sensorReads\":%u,\"sensorErrors\":%u,\"valid\":%d,\"rawLight\":%u,\"psram\":%d}\n",
                  simulation.load(),unsigned(scene.mode),scene.deck.current.id,scene.minute,unsigned(b.applied.level),unsigned(b.applied.seq),
                  unsigned(b.applied.source),unsigned(b.pending.seq),unsigned(b.commits),
                  int(matrix),int(ir),int(knob),lastKey,irCount,dropped.load(),
                  unsigned(s.frames),unsigned(scene.skipped),frameUs,unsigned(s.worst),unsigned(s.late),s.percent(),unsigned(s.detail),
                  scene.scratch.peak,scene.glyphs.hits,scene.glyphs.misses,unsigned(scene.transforms),int(mic),int(waitAudio),
                  int(sensor),unsigned(reading.attempts),unsigned(reading.errors),int(reading.icon==1),unsigned(reading.raw),int(external!=nullptr));
}
// Both passes use the very same sequence and discard LED I/O. The checksum is
// observable and computed inside the timed loop for both memory locations.
void compare(){
    if(!external){Serial.println("ERR PSRAM unavailable");return;}
    static Scene trial;
    for(unsigned pass=0;pass<4;++pass){
        const bool slow=pass==1 || pass==2;
        trial.select(Waves);
        trial.time(759);
        trial.deck.choose(3009);
        uint32_t hash=2166136261U;
        trial.render(0,slow?external:localColors);
        const auto start=micros();
        for(unsigned n=0;n<512;++n){
            trial.render(n,slow?external:localColors);
            for(auto c:trial.frame){
                hash=(hash^c.r)*16777619U;
                hash=(hash^c.g)*16777619U;
                hash=(hash^c.b)*16777619U;
            }
        }
        const auto duration=micros()-start;
        Serial.printf("{\"pass\":%u,\"psram\":%d,\"frames\":512,\"us\":%u,\"checksum\":%u}\n",
                      pass,int(slow),unsigned(duration),unsigned(hash));
        delay(1);
    }
}
bool command(const char *text){
    if(!strcmp(text,"?")){status();return true;}
    if(!strcmp(text,"catalog")){streamed=0;return true;}
    if(!strcmp(text,"bench")){compare();return true;}
    if(!strcmp(text,"log")){
        Serial.print("[");
        for(unsigned n=0;n<journal.count;++n){
            const auto &r=journal.at(n);
            Serial.printf("%s[%u,%u,%u,%u]",n?",":"",unsigned(r.code),unsigned(r.first),unsigned(r.last),unsigned(r.times));
        }
        Serial.println("]");
        return true;
    }
    if(!strcmp(text,"changes")){
        auto &b=scene.brightness;
        const unsigned size=std::min(16u,unsigned(b.pending.seq));
        Serial.print("[");
        for(unsigned i=size;i>0;--i){
            auto c=b.last[(b.pending.seq+1-i)%16];
            Serial.printf("%s[%u,%u,%u]",i<size?",":"",unsigned(c.seq),unsigned(c.source),unsigned(c.level));
        }
        Serial.println("]");
        return true;
    }
    if(!strcmp(text,"clock")){scene.select(Clock);return true;}
    if(!strcmp(text,"waves")){scene.select(Waves);return true;}
    if(!strcmp(text,"music")){scene.select(Music);return true;}
    if(!strcmp(text,"clear")){scene.stats={};scene.dirty=true;return true;}
    if(!strcmp(text,"matrix")&&!matrix){
        if(!rmtInit(dataPin,RMT_TX_MODE,RMT_MEM_NUM_BLOCKS_1,10000000))return false;
        matrix=true;
        return show();
    }
    if(!strcmp(text,"ir")&&!ir&&edges){
        pinMode(irPin,INPUT_PULLUP);
        attachInterrupt(irPin,falling,FALLING);
        ir=true;return true;
    }
    if(!strcmp(text,"knob")&&!knob){
        pinMode(encA,INPUT_PULLUP);pinMode(encB,INPUT_PULLUP);
        encoder.prev=(digitalRead(encA)<<1)|digitalRead(encB);
        knob=true;return true;
    }
    if(!strcmp(text,"sensor")&&!sensor&&readings){
        sensor=xTaskCreatePinnedToCore(measureLight,"lab-light",4096,nullptr,1,nullptr,0)==pdPASS;
        return sensor;
    }
    if(!strcmp(text,"mic")&&!mic&&blocks){
        mic=xTaskCreatePinnedToCore(capture,"lab-audio",4096,nullptr,1,nullptr,0)==pdPASS;
        return mic;
    }
    if(strlen(text)<3||text[1]!=' ')return false;
    unsigned n=0;
    for(auto p=text+2;*p;++p){
        if(*p<'0'||*p>'9'||n>=10000)return false;
        n=n*10+unsigned(*p-'0');
    }
    if(text[0]=='F' && n<=3 && (!sensor || simulation.load()>=0)){
        simulation.store(n);
        if(!sensor)return command("sensor");
        return true;
    }
    if(text[0]=='P'  && scene.deck.choose(n)){scene.dirty=true;return true;}
    if(text[0]=='B'||text[0]=='M')return scene.brightness.set(text[0]=='B'?SerialInput:Mqtt,n);
    if(text[0]=='T'&&n/100<24&&n%100<60){scene.time((n/100)*60+n%100);minuteAt=millis();return true;}
    if(text[0]=='D'&&n<=60){extraUs=n*1000;return true;}
    return false;
}

void serialInput(){
    static char line[40];
    static size_t n=0;
    static bool bad=false;
    if(streamed<presets){
        char fragment[88];
        const int size=catalog(fragment,sizeof fragment,streamed);
        if(size<0){streamed=presets;return;}
        static unsigned offset=0;
        static uint32_t lastProgress=0;
        if(!Serial || (lastProgress && millis()-lastProgress>2000)){
            streamed=presets;
            offset=lastProgress=0;
            return;
        }
        if(!lastProgress)lastProgress=millis();
        const int space=Serial.availableForWrite();
        if(space>0){
            const size_t chunk=std::min(unsigned(space),unsigned(size)-offset);
            const auto sent=Serial.write(reinterpret_cast<uint8_t*>(fragment)+offset,chunk);
            if(sent){offset+=sent;lastProgress=millis();}
            if(offset==unsigned(size)){
                offset=0;
                if(++streamed==presets)lastProgress=0;
            }
        }
        return;
    }
    for(unsigned i=0;i<128&&Serial.available();++i){
        const int c=Serial.read();
        if(c<0)return;
        if(c=='\r')continue;
        if(c=='\n'){
            line[n]=0;
            if(bad||(n&&!command(line)))Serial.println("ERR command");
            n=0;bad=false;
            if(streamed<presets)return;
        }else if(c<32||c>126||n+1>=sizeof line)bad=true;
        else line[n++]=char(c);
    }
}
}

void setup(){
    // The IR edge queue is statically provisioned before optional tasks exist.
    edges=xQueueCreateStatic(irDepth,sizeof(uint32_t),reinterpret_cast<uint8_t*>(pulseStore),&irControl);
    Serial.begin(115200);
    readings=xQueueCreate(1,sizeof(Reading));
    blocks=xQueueCreate(1,sizeof(Audio));
    fillTable(localColors);
    if(psramFound()){
        external=static_cast<Color*>(heap_caps_malloc(sizeof(Palette),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
        if(external)fillTable(external);
    }
    minuteAt=millis();nextFrame=micros();nextIcon=millis();
}
void loop(){
    serialInput();
    drain();
    const auto t=millis();
    if(t-minuteAt>=60000){
        minuteAt+=60000;
        scene.time((scene.minute+1)%1440);
    }
    if(due(t,nextIcon)){
        nextIcon=t+250;
        const auto errors=reading.errors;
        if(sensor&&xQueueReceive(readings,&reading,0)==pdTRUE){
            if(reading.errors!=errors)journal.record(reading.lastError,t);
            scene.sensor(reading.icon);
        }
    }
    uint32_t us=micros();
    if(due(us,nextFrame)){
        nextFrame+=frameUs;
        if(due(us,nextFrame))nextFrame=us+frameUs;
        draw();
    }
    delay(1);
}
