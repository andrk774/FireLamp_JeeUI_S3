// Standalone low-voltage test board. No FireLamp credentials or network.
#include <Arduino.h>
#include <esp_system.h>
#include "devices.h"
#include "infrared.h"
#include "peripherals.h"

namespace {
constexpr int edgesPerClick=4;  // 1, 2, or 4 for quadrature detents.
constexpr int fanTarget=1200;  // Expected rpm for two pulses per revolution
constexpr int fanPin=16,externalPin=17,vibration=13;
constexpr int padA=39,padB=40,encoderA=6,encoderB=7;
constexpr int keyInterrupt=5;
constexpr bool useRadar=false;
constexpr bool dualInfrared=false;
static_assert(edgesPerClick==1||edgesPerClick==2||edgesPerClick==4);

field::Peripherals extraSensors;
deck::Pair buttons;
deck::Controls controls;
deck::Encoder encoder;
deck::Swipe swipe;
deck::Radar radar;
deck::Zone zones[2];
volatile bool keysReady=true;
volatile uint32_t tach=0;
RTC_NOINIT_ATTR uint32_t minTag;
RTC_NOINIT_ATTR uint32_t savedMin;
constexpr uint32_t marker=0x71a50ee4;
bool keypad=false,touch=false;
uint32_t lastResponse=0;
int pulses=0;

void ARDUINO_ISR_ATTR countPulse(){tach=tach+1;}
void ARDUINO_ISR_ATTR wakeKeys(){keysReady=true;}

void report(bool accepted) {
    pulses=accepted?1:2;
    lastResponse=millis();
    Serial.printf("mode=%d zone=%d left=%d right=%d %s debounce=%u,%u\n",
        controls.mode,controls.selected[controls.mode],controls.level[controls.mode][0],
        controls.level[controls.mode][1],accepted?"ok":"limit",buttons.a.window,buttons.b.window);
}

bool setupTouch() {
    using instruments::write;
    if(!write(Wire,0x5a,0x80,0x63))return false;
    delay(3);
    if(instruments::one(Wire,0x5a,0x5d)!=0x24||!write(Wire,0x5a,0x5e,0))return false;
    for(int i=0;i<12;++i) {
        if(!write(Wire,0x5a,0x41+2*i,12)||!write(Wire,0x5a,0x42+2*i,6))return false;
    }
    return write(Wire,0x5a,0x5e,0x8c);
}

void pollKeys(uint32_t t) {
    static uint8_t previous=255;
    static uint32_t last[8]={};
    static uint32_t sample=0;
    if(keypad&&(keysReady||!digitalRead(keyInterrupt))) {
        keysReady=false;
        int keys=instruments::one(Wire,0x20,0x12);
        if(keys<0) {keypad=false;Serial.println("MCP offline");return;}
        for(int i=0;i<8;++i) {
            if(previous&~keys&(1<<i) && t-last[i]>35) {
                Serial.printf("key %d\n",i+1);
                last[i]=t;
                if(i<3)controls.press(i+1);
                else controls.level[controls.mode][controls.selected[controls.mode]]=(i-3)*25;
                report(true);
            }
        }
        previous=keys;
    }
    if(touch&&t-sample>=20) {
        sample=t;
        uint8_t p[2];
        if(!instruments::read(Wire,0x5a,0,p,2)) {touch=false;Serial.println("MPR offline");return;}
        int action=swipe.feed(p[0]|(p[1]&15)<<8);
        if(action==2) {controls.press(2);report(true);}
        else if(action)report(controls.turn(action*5));
    }
}

void monitor(uint32_t t) {
    static uint32_t last=0,lastTach=0,lastVoltage=0;
    if(t-lastVoltage>=20) {
        lastVoltage=t;
        uint32_t mv=analogReadMilliVolts(4)*2;
        if(mv<savedMin || minTag!=marker) {savedMin=mv;minTag=marker;}
    }
    if(t-last<1000)return;
    uint32_t now=tach;
    int rpm=int((now-lastTach)*30000ULL/(t-last));
    lastTach=now;last=t;
    bool external=digitalRead(externalPin)==HIGH;
    int occupied=radar.current(t);
    Serial.printf("fan=%d ext=%d zone=%d min=%lu mV",rpm,external,occupied,(unsigned long)savedMin);
    for(int i=0;i<2;i++) {
        int mv=analogReadMilliVolts(1+i);
        int request=useRadar&&occupied!=i+1?0:controls.level[controls.mode][i];
        int out=zones[i].update(mv,rpm,fanTarget,external,request);
        extraSensors.safe[i]=out;
        if(extraSensors.steering)out=extraSensors.lid.apply(i,out,t);
        ledcWrite(14+i,out*255/100);
        Serial.printf(" T%d=%d mV PWM=%d%%",i+1,mv,out);
    }
    Serial.println();
}
}

void setup() {
    Serial.begin(115200);
    if(esp_reset_reason()!=ESP_RST_POWERON&&minTag==marker&&savedMin<=6600)
        Serial.printf("Previous minimum %lu mV\n",(unsigned long)savedMin);
    else Serial.println("Previous minimum unknown");
    minTag=0;savedMin=6601;
    for(int pin : {padA,padB,encoderA,encoderB,keyInterrupt,fanPin})pinMode(pin,INPUT_PULLUP);
    pinMode(externalPin,INPUT_PULLDOWN);
    pinMode(vibration,OUTPUT);digitalWrite(vibration,LOW);
    for(int pin : {14,15}) {
        pinMode(pin,OUTPUT);digitalWrite(pin,LOW);
        if(ledcAttach(pin,2000,8))ledcWrite(pin,0);
    }
    if(dualInfrared)infrared::listen();
    attachInterrupt(fanPin,countPulse,FALLING);
    if(useRadar)Serial1.begin(256000,SERIAL_8N1,18,21);
    Wire.begin(8,9,100000);
    Wire.setTimeOut(8);
    using instruments::write;
    keypad=write(Wire,0x20,0x00,255)&&write(Wire,0x20,0x0a,4)&&
           write(Wire,0x20,0x0c,255)&&write(Wire,0x20,0x08,0)&&write(Wire,0x20,0x04,255);
    if(keypad)attachInterrupt(keyInterrupt,wakeKeys,FALLING);
    touch=setupTouch();
    Serial.printf("keypad=%d touch=%d\n",keypad,touch);
    pinMode(instruments::resetPin,OUTPUT);
    instruments::resetMux();
    if(Wire1.begin(10,11,100000)) {
        Wire1.setTimeOut(10);
        xTaskCreatePinnedToCore(instruments::pollSensors,"sensors",6144,nullptr,1,nullptr,0);
    }
}

void loop() {
    if(extraSensors.serial(useRadar)) {
        digitalWrite(vibration,LOW);pulses=0;
        extraSensors.pause();
        zones[0]=deck::Zone{};zones[1]=deck::Zone{};
        infrared::run();
        if(dualInfrared)infrared::listen();
    }
    uint32_t t=millis();
    if(dualInfrared&&infrared::button()){controls.press(1);report(true);}
    int action=buttons.poll(!digitalRead(padA),!digitalRead(padB),t);
    if(action) {controls.press(action);report(true);}
    int d=encoder.step(2*digitalRead(encoderA)+digitalRead(encoderB),edgesPerClick);
    if(d)report(controls.turn(d));
    pollKeys(t);
    if(useRadar)for(int i=0;i<128&&Serial1.available();i++)radar.push(Serial1.read(),t);
    unsigned age=millis()-lastResponse;
    if(age>=170)pulses=0;
    digitalWrite(vibration,(pulses&&age<45)||(pulses==2&&age>=120&&age<165));
    const unsigned events=extraSensors.poll(millis());
    if(events&1){controls.press(1);Serial.println("VL gesture");report(true);}
    if(events&2){controls.press(3);Serial.println("HX placed");report(true);}
    monitor(millis());
    delay(1);
}
