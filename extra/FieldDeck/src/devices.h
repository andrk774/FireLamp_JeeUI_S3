#pragma once
#include <Wire.h>
#include <Preferences.h>
#include <time.h>
#include "deck.h"

namespace instruments {
constexpr int resetPin=12;
constexpr int multiplexer=0x70;
inline bool write(TwoWire &bus,uint8_t addr,uint8_t reg,int value=-1) {
    bus.beginTransmission(addr);
    bus.write(reg);
    if(value>=0)bus.write(uint8_t(value));
    return bus.endTransmission()==0;
}
inline bool read(TwoWire &bus,uint8_t addr,int reg,uint8_t *p,size_t n) {
    if(reg>=0&&!write(bus,addr,reg))return false;
    if(bus.requestFrom(addr,n)!=n)return false;
    while(n--)*p++=bus.read();
    return true;
}
inline int one(TwoWire &bus,uint8_t addr,uint8_t reg) {
    uint8_t p=0;
    return read(bus,addr,reg,&p,1)?p:-1;
}

uint32_t failures[8]={};
bool blocked[8]={};
void resetMux() {
    digitalWrite(resetPin,LOW);
    delayMicroseconds(20);
    digitalWrite(resetPin,HIGH);
    delayMicroseconds(10);
}
bool channel(int slot,bool (*measure)()) {
    uint32_t t=millis();
    if(blocked[slot]&&t-failures[slot]<60000)return false;
    bool ok=write(Wire1,multiplexer,1<<slot)&&measure();
    if(!write(Wire1,multiplexer,0))ok=false;
    if(!ok) {
        resetMux();
        blocked[slot]=true;
        failures[slot]=millis();
        Serial.printf("channel %d isolated for 60s\n",slot);
    } else blocked[slot]=false;
    return ok;
}

int bcd(int b) {return (b&15)>9?-1:10*(b>>4)+(b&15);}
uint32_t utc=0;
bool clockRead() {
    uint8_t r[7];
    int status=one(Wire1,0x68,0x0f);
    if(status<0||!read(Wire1,0x68,0,r,7))return false;
    if(status&128) {Serial.println("RTC OSF - verify battery and set time");return false;}
    if((r[2]&64)||(r[5]&128))return false;
    tm t={};
    t.tm_sec=bcd(r[0]);t.tm_min=bcd(r[1]);t.tm_hour=bcd(r[2]);
    t.tm_mday=bcd(r[4]);t.tm_mon=bcd(r[5])-1;t.tm_year=100+bcd(r[6]);
    if(t.tm_sec<0||t.tm_sec>59||t.tm_min<0||t.tm_min>59||t.tm_hour<0||
       t.tm_hour>23||t.tm_mon<0||t.tm_mon>11||t.tm_year<120||t.tm_year>199||
       t.tm_mday<1||t.tm_mday>31)return false;
    int day=t.tm_mday;
    time_t stamp=mktime(&t);
    if(stamp<0 || day!=t.tm_mday)return false;
    utc=stamp;
    return true;
}
bool imu() {
    int id=one(Wire1,0x68,0x75);
    if(id!=0x68) {Serial.printf("MPU unconfirmed %d\n",id);return false;}
    uint8_t z[2];
    if(!write(Wire1,0x68,0x6b,0))return false;
    delay(10);
    if(!read(Wire1,0x68,0x3f,z,2))return false;
    Serial.printf("MPU6050 Z %d\n",int16_t(z[0]*256+z[1]));
    return true;
}
bool light() {
    int id=one(Wire1,0x29,0x92);
    if(id!=0x44) {Serial.printf("TCS unconfirmed %d\n",id);return false;}
    for(unsigned ticks : {42U,4U,1U}) {
        if(!write(Wire1,0x29,0x80,1)||!write(Wire1,0x29,0x81,256-ticks))return false;
        delay(4);
        if(!write(Wire1,0x29,0x80,3))return false;
        delay(5+ticks*3);
        int status=one(Wire1,0x29,0x93);
        uint8_t sample[2];
        if(status<0||!(status&1)||!read(Wire1,0x29,0xb4,sample,2))return false;
        unsigned clear=sample[0]+256*sample[1];
        bool clipped=deck::saturated(clear,ticks);
        Serial.printf("clear %u x%u %s\n",clear,ticks,clipped?"saturated":"valid");
        if(!clipped)break;
    }
    return write(Wire1,0x29,0x80,0);
}
}
namespace instruments {
bool command(uint8_t address,uint16_t code,int value=-1,int value2=-1) {
    Wire1.beginTransmission(address);
    Wire1.write(uint8_t(code>>8));Wire1.write(uint8_t(code));
    for(int v : {value,value2}) if(v>=0) {
        Wire1.write(uint8_t(v>>8));Wire1.write(uint8_t(v));Wire1.write(deck::crc(v));
    }
    return Wire1.endTransmission()==0;
}
bool measureWords(uint8_t address,uint16_t code,unsigned wait,uint16_t *result,int count) {
    uint8_t buf[9];
    if(count>3||!command(address,code))return false;
    delay(wait);
    if(!read(Wire1,address,-1,buf,count*3))return false;
    for(int i=0;i<count;i++) {
        result[i]=buf[3*i]*256+buf[3*i+1];
        if(deck::crc(result[i])!=buf[3*i+2])return false;
    }
    return true;
}

bool air() {
    static uint64_t serial=0;
    static uint32_t samples=0,nextSave=43200,previous=0;
    uint16_t out[3];
    if(!serial || millis()-previous>1600) {
        serial=0;
        if(!measureWords(0x58,0x3682,2,out,3)||!command(0x58,0x2003))return false;
        delay(12);
        uint64_t id=uint64_t(out[0])<<32|uint32_t(out[1])<<16|out[2];
        if(!id)return false;
        samples=0;nextSave=43200;
        deck::Baseline base;
        Preferences prefs;
        if(prefs.begin("fielddeck",true)) {
            prefs.getBytes("sgp",&base,sizeof(base));prefs.end();
        }
        if(base.valid(id,utc)) {
            // The set command takes TVOC first, unlike the read command.
            if(!command(0x58,0x201e,base.tvoc,base.eco2))return false;
            delay(12);
            nextSave=3600;
            Serial.println("SGP30 baseline restored");
        }
        serial=id;
    }
    previous=millis();
    if(!measureWords(0x58,0x2008,13,out,2))return false;
    ++samples;
    if(samples>15)Serial.printf("SGP30 TVOC %u ppb\n",out[1]);
    if(utc&&samples>=nextSave) {
        if(!measureWords(0x58,0x2015,12,out,2))return false;
        deck::Baseline b;
        b.serial=serial;b.utc=utc;b.eco2=out[0];b.tvoc=out[1];
        Preferences prefs;
        bool ok=false;
        if(b.valid(serial,utc)&&prefs.begin("fielddeck",false)) {
            ok=prefs.putBytes("sgp",&b,sizeof(b))==sizeof(b);
            prefs.end();
        }
        Serial.println(ok?"baseline stored":"baseline skipped");
        nextSave=samples+3600;
    }
    return true;
}

int hpa=0;
bool barometer() {
    uint8_t c[24],v[6];
    if(one(Wire1,0x76,0xd0)!=0x58||!read(Wire1,0x76,0x88,c,sizeof(c))||
       !write(Wire1,0x76,0xf4,0x25))return false;
    delay(12);
    if(!read(Wire1,0x76,0xf7,v,sizeof(v)))return false;
    auto adc=[&](int n){return (v[n]<<12)|(v[n+1]<<4)|(v[n+2]>>4);};
    hpa=deck::pressure(c,adc(3),adc(0));
    return hpa!=0;
}
constexpr unsigned manualAltitude=0; // Set metres above sea level for installation
bool carbon() {
    static int applied=-1;
    uint16_t values[3];
    int mode=hpa?1:0;
    if(applied!=mode) {
        applied=-1;
        if(!command(0x62,0x3f86))return false;
        delay(510);
        if(!command(0x62,0x2427,manualAltitude))return false;
        delay(3);
        if(!command(0x62,0x21b1))return false;
        delay(3);
        applied=mode;
        Serial.printf("SCD4x %s\n",mode?"barometer":"manual altitude");
    }
    if(mode&&!command(0x62,0xe000,hpa)) {applied=-1;return false;}
    delay(3);
    if(!measureWords(0x62,0xe4b8,3,values,1)) {applied=-1;return false;}
    if(values[0]&2047) {
        if(!measureWords(0x62,0xec05,3,values,3)) {applied=-1;return false;}
        Serial.printf("SCD4x CO2 %u ppm\n",values[0]);
    }
    return true;
}
void pollSensors(void *) {
    TickType_t until=xTaskGetTickCount();
    unsigned pass=0;
    while(true) {
        utc=0;
        channel(0,clockRead);
        channel(3,air);
        // Avoid blocking a 1 Hz gas measurement on every slow peripheral at once.
        switch(pass++%6) {
            case 1: channel(1,imu);break;
            case 2: channel(2,light);break;
            case 4: hpa=0;channel(4,barometer);channel(5,carbon);break;
        }
        vTaskDelayUntil(&until,pdMS_TO_TICKS(1000));
    }
}
}
