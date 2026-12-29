#pragma once
#include <Arduino.h>
#include <driver/gpio.h>
#include <Preferences.h>
#include <Wire.h>
#include <atomic>
#include "devices.h"
#include "ranger.h"

namespace field {
constexpr gpio_num_t wirePin=GPIO_NUM_38; // Check board revision. Must be unused.
constexpr gpio_num_t dataPin=GPIO_NUM_18,clockPin=GPIO_NUM_21;
static_assert(wirePin!=dataPin&&wirePin!=clockPin);

struct RangeBus {
    static constexpr uint8_t address=0x29;
    bool select(uint16_t reg){
        Wire.beginTransmission(address);
        return Wire.write(uint8_t(reg>>8))==1&&Wire.write(uint8_t(reg))==1;
    }
    bool put(uint16_t reg,const uint8_t *bytes,size_t n){
        const bool queued=select(reg)&&Wire.write(bytes,n)==n;
        return Wire.endTransmission()==0&&queued;
    }
    bool set(uint16_t reg,uint8_t value){return put(reg,&value,1);}
    bool get(uint16_t reg,uint8_t *bytes,size_t n){
        const bool queued=select(reg);
        if(Wire.endTransmission()!=0||!queued||Wire.requestFrom(address,n)!=n)return false;
        for(size_t i=0;i<n;i++){
            const int value=Wire.read();
            if(value<0)return false;
            bytes[i]=uint8_t(value);
        }
        return true;
    }
};

struct Scale {
    Platform model;
    bool active=false;
    unsigned settling=0;
    uint32_t last=0;
    int32_t value=0;
    portMUX_TYPE lock=portMUX_INITIALIZER_UNLOCKED;
    void start(){
        model={};
        pinMode(dataPin,INPUT_PULLUP);
        pinMode(clockPin,OUTPUT);
        gpio_set_level(clockPin,0);
        last=millis();settling=5;active=true;
    }
    void stop(){
        if(active){
            gpio_set_level(clockPin,0);
            pinMode(clockPin,INPUT);pinMode(dataPin,INPUT);
        }
        model={};
        active=false;
    }
    int poll(uint32_t now){
        if(!active)return 0;
        if(now-last>1500){stop();return -1;}
        if(gpio_get_level(dataPin))return 0;
        uint32_t bits=0;
        // Interrupts cannot stretch the clock-high time into a power-down.
        portENTER_CRITICAL(&lock);
        for(unsigned n=0;n<24;++n){
            gpio_set_level(clockPin,1);delayMicroseconds(1);
            bits=(bits<<1)|unsigned(gpio_get_level(dataPin));
            gpio_set_level(clockPin,0);delayMicroseconds(1);
        }
        // Pulse 25 selects channel A, gain 128 for the next conversion.
        gpio_set_level(clockPin,1);delayMicroseconds(1);
        gpio_set_level(clockPin,0);delayMicroseconds(2);
        const bool released=gpio_get_level(dataPin);
        portEXIT_CRITICAL(&lock);
        if(!released){stop();return -1;}
        value=signed24(bits);last=now;
        if(settling){--settling;return 0;}
        if(value<=-8388608||value>=8388607){stop();return -1;}
        return model.feed(value,now)?1:0;
    }
};

struct DallasLine {
    portMUX_TYPE lock=portMUX_INITIALIZER_UNLOCKED;
    bool begin(){
        gpio_config_t cfg{};
        cfg.pin_bit_mask=1ULL<<wirePin;
        cfg.mode=GPIO_MODE_INPUT_OUTPUT_OD;
        return gpio_config(&cfg)==ESP_OK&&gpio_set_level(wirePin,1)==ESP_OK;
    }
    void release(){gpio_set_level(wirePin,1);}
    void low(){gpio_set_level(wirePin,0);}
    bool sample(){return gpio_get_level(wirePin);}
    bool reset(){
        release();delayMicroseconds(10);
        if(!sample())return false;
        low();delayMicroseconds(490);
        portENTER_CRITICAL(&lock);
        release();delayMicroseconds(68);
        const bool present=!sample();
        portEXIT_CRITICAL(&lock);
        delayMicroseconds(415);
        return present&&sample();
    }
    void writeBit(bool one){
        portENTER_CRITICAL(&lock);
        low();delayMicroseconds(one?6:62);release();
        portEXIT_CRITICAL(&lock);
        delayMicroseconds(one?64:8);
    }
    bool readBit(){
        portENTER_CRITICAL(&lock);
        low();delayMicroseconds(3);release();delayMicroseconds(9);
        const bool bit=sample();
        portEXIT_CRITICAL(&lock);
        delayMicroseconds(55);
        return bit;
    }
    void byte(uint8_t n){for(unsigned i=0;i<8;++i)writeBit((n>>i)&1);}
};

struct Batch {
    Inventory devices;
    int16_t raw[thermometers]{};
    bool good[thermometers]{};
    uint32_t epoch=0,measured=0;
    int error=0;
};
struct Thermometers {
    QueueHandle_t mailbox=nullptr;
    std::atomic<uint32_t> epoch{0};
    uint32_t ticket=0;
    Batch latest;
    static void work(void *arg){
        auto &self=*static_cast<Thermometers*>(arg);
        DallasLine wire;
        bool attached=false;
        uint32_t next=0,seen=0;
        for(;;){
            const uint32_t current=self.epoch.load();
            if(!current){
                if(attached){gpio_reset_pin(wirePin);attached=false;}
                delay(40);continue;
            }
            if(current==seen&&int32_t(millis()-next)<0){delay(20);continue;}
            seen=current;
            Batch sample;
            sample.epoch=current;
            if(!attached)attached=wire.begin();
            if(!attached||!enumerate(wire,sample.devices))sample.error=1;
            else if(!convert(wire))sample.error=2;
            else {
                // Maximum DS18B20 conversion at 12 bits is 750 ms.
                for(int i=0;i<40&&self.epoch.load()==current;++i)delay(20);
                if(self.epoch.load()!=current)continue;
                if(!wire.readBit())sample.error=3;
                else for(unsigned i=0;i<sample.devices.n;++i){
                    sample.good[i]=readOne(wire,sample.devices.ids[i],sample.raw[i]);
                    delay(1);
                }
            }
            sample.measured=millis();
            if(self.epoch.load()==current)xQueueOverwrite(self.mailbox,&sample);
            next=sample.measured+1000;
        }
    }
    bool start(){
        if(epoch.load())return false;
        if(!mailbox){
            mailbox=xQueueCreate(1,sizeof(Batch));
            if(!mailbox)return false;
            if(xTaskCreatePinnedToCore(work,"ds18",4096,this,1,nullptr,0)!=pdPASS){
                vQueueDelete(mailbox);mailbox=nullptr;return false;
            }
        }
        if(!++ticket)++ticket;
        epoch.store(ticket);
        return true;
    }
    void stop(){epoch.store(0);latest={};}
    bool bind(const char *id,const char *alias){
        if(!epoch.load()||latest.error||millis()-latest.measured>3500||!label(alias))return false;
        const auto rom=latest.devices.lookup(id);
        if(!rom||!validRom(rom))return false;
        char key[14];
        nameKey(rom,key);
        Preferences prefs;
        if(!prefs.begin("deckTemp",false))return false;
        char old[17]{};
        prefs.getString(key,old,sizeof(old));
        bool ok=!std::strcmp(old,alias);
        if(!ok)ok=std::strcmp(alias,"-")?prefs.putString(key,alias)==std::strlen(alias):prefs.remove(key);
        prefs.end();
        return ok;
    }
    void poll(){
        if(!epoch.load()||!mailbox)return;
        Batch next;
        if(xQueueReceive(mailbox,&next,0)!=pdTRUE||next.epoch!=epoch.load())return;
        latest=next;
        if(latest.error){
            Serial.printf("DS error=%d\n",latest.error);
            return;
        }
        Preferences prefs;
        const bool opened=prefs.begin("deckTemp",true);
        for(unsigned i=0;i<latest.devices.n;++i){
            char key[14],id[17],alias[17]{};
            nameKey(latest.devices.ids[i],key);
            printId(latest.devices.ids[i],id);
            if(opened)prefs.getString(key,alias,sizeof(alias));
            Serial.printf("DS %s %s ",id,label(alias)?alias:"-");
            if(latest.good[i])Serial.printf("%.4f C\n",latest.raw[i]/16.);
            else Serial.println("invalid");
        }
        if(opened)prefs.end();
    }
};

struct Peripherals {
    Ranger hand;
    RangeBus range;
    Lid lid;
    Scale scale;
    Thermometers therm;
    bool steering=false;
    uint32_t atAngle=0,atRange=0,atStatus=0;
    int safe[2]{};

    void indicators(uint32_t now){
        for(unsigned i=0;i<2;i++){
            const int level=steering?lid.apply(i,safe[i],now):safe[i];
            ledcWrite(14+i,level*255/100);
        }
    }
    void pause(){
        safe[0]=safe[1]=0;
        indicators(millis());
        if(!hand.stop(range))Serial.println("VL stop failed, disconnect power");
        scale.stop();
        therm.stop();
    }
    void state(uint32_t now){
        if(hand.active)Serial.printf("VL mm=%d status=%u\n",hand.millimeters,unsigned(hand.status));
        if(steering){
            if(lid.valid(now))Serial.printf("AS raw=%d travel=%.1f left=%d%%\n",lid.raw,double(lid.travel)*360/4096,lid.left);
            else Serial.println("AS unavailable");
        }
        if(scale.active)Serial.printf("HX raw=%ld tare=%d ref=%ld rel=%d/1000 armed=%d\n",
            long(scale.value),int(scale.model.tared),long(scale.model.span),
            scale.model.permille(scale.value),int(scale.model.armed));
    }
    bool command(char *line,bool radar){
        const uint32_t t=millis();
        if(!std::strcmp(line,"?")){
            Serial.printf("hand=%d lid=%d weight=%d therm=%d\n",int(hand.active),int(steering),
                          int(scale.active),int(bool(therm.epoch.load())));
            state(t);
            return true;
        }
        if(!std::strcmp(line,"hand on"))return hand.start(range,t);
        if(!std::strcmp(line,"hand off"))return hand.stop(range);
        if(!std::strcmp(line,"lid on")&&!steering){
            lid={};steering=true;indicators(t);return true;
        }
        if(!std::strcmp(line,"lid off")){steering=false;indicators(t);return true;}
        if(!std::strcmp(line,"center"))return steering&&lid.center(t);
        if(!std::strcmp(line,"weight on")&&!radar&&!scale.active){scale.start();return true;}
        if(!std::strcmp(line,"weight off")){scale.stop();return true;}
        if(!std::strcmp(line,"tare"))return scale.active&&scale.model.tare(t);
        if(!std::strcmp(line,"ref"))return scale.active&&scale.model.reference(t);
        if(!std::strcmp(line,"therm on"))return therm.start();
        if(!std::strcmp(line,"therm off")){therm.stop();return true;}
        if(!std::strncmp(line,"name ",5)){
            char *id=line+5,*sep=std::strchr(id,' ');
            if(!sep)return false;
            *sep=0;
            return therm.bind(id,sep+1);
        }
        if(!std::strcmp(line,"off")){
            steering=false;indicators(t);
            scale.stop();therm.stop();
            return hand.stop(range);
        }
        return false;
    }

    // Keep legacy 'T' immediate. Inside ':' commands, never treat a letter
    // in a thermometer label as an instruction to drive the IR emitter.
    bool serial(bool radar){
        static char line[64];
        static unsigned n=0;
        static bool collecting=false,bad=false,ignore=false;
        for(int i=0;i<64&&Serial.available();i++){
            int c=Serial.read();
            if(c<0)break;
            if(!collecting){
                if(c=='\r'||c=='\n'){ignore=false;continue;}
                if(ignore)continue;
                if(c=='T')return true;
                if(c==':'){collecting=true;bad=false;n=0;}
                else ignore=true;
                continue;
            }
            if(c=='\r')continue;
            if(c=='\n'){
                collecting=false;line[n]=0;
                Serial.println(!bad&&command(line,radar)?"deck ok":"deck rejected");
            }else if(c<32||c>126||n>=sizeof(line)-1)bad=true;
            else line[n++]=char(c);
        }
        return false;
    }

    unsigned poll(uint32_t t){
        unsigned actions=0;
        if(hand.active && t-atRange>=25){
            atRange=t;
            int event=hand.poll(range,t);
            if(event<0)Serial.println("VL fault, check power and bus");
            if(event>0)actions|=1;
        }
        if(steering&&t-atAngle>=40){
            atAngle=t;
            uint8_t packet[3];
            if(!instruments::read(Wire,0x36,0x0b,packet,sizeof(packet)))lid.invalidate();
            else lid.feed(packet,t);
            indicators(t);
        }
        if(scale.active){
            int event=scale.poll(t);
            if(event<0)Serial.println("HX fault, re-enable and calibrate");
            if(event>0)actions|=2;
        }
        therm.poll();
        if(t-atStatus>=1000){atStatus=t;state(t);}
        return actions;
    }
};
}
