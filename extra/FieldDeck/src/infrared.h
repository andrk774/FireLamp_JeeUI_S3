#pragma once
#include "deck.h"

namespace infrared {
constexpr int led=41;
constexpr int receivers[]={47,42};
struct Capture {
    portMUX_TYPE lock=portMUX_INITIALIZER_UNLOCKED;
    volatile uint16_t us[68]={};
    volatile int n=0;
    volatile bool active=false;
    volatile uint32_t last=0;
    void reset() {
        portENTER_CRITICAL(&lock);
        active=false;n=0;
        portEXIT_CRITICAL(&lock);
    }
    bool record(deck::Receiver &r) {
        uint16_t copy[68];int length;
        portENTER_CRITICAL(&lock);
        length=n;
        for(int i=0;i<length;i++)copy[i]=us[i];
        portEXIT_CRITICAL(&lock);
        return r.ingest(copy,length);
    }
} captures[2];

void ARDUINO_ISR_ATTR edge(void *arg) {
    int index=*static_cast<const int *>(arg);
    Capture &c=captures[index];
    portENTER_CRITICAL_ISR(&c.lock);
    uint32_t now=micros();
    if(!c.active) {
        c.active=digitalRead(receivers[index])==LOW;
    } else if(c.n<68) {
        unsigned d=now-c.last;
        c.us[c.n]=d>65535?65535:d;
        c.n=c.n+1;
    }
    c.last=now;
    portEXIT_CRITICAL_ISR(&c.lock);
}
int index[2]={0,1};
unsigned scale[2][2]={{100,100},{100,100}};
void listen() {
    for(int i=0;i<2;i++) {
        pinMode(receivers[i],INPUT_PULLUP);
        captures[i].reset();
        attachInterruptArg(receivers[i],edge,&index[i],CHANGE);
    }
}
bool button() {
    static deck::Dual dual;
    bool action=false;
    for(int i=0;i<2;i++) {
        Capture &c=captures[i];
        uint16_t copy[68];int n=0;
        portENTER_CRITICAL(&c.lock);
        if(c.active && micros()-c.last>12000) {
            n=c.n;
            for(int j=0;j<n;j++)copy[j]=c.us[j];
            c.active=false;c.n=0;
        }
        portEXIT_CRITICAL(&c.lock);
        if(n!=67)continue;
        for(int j=0;j<n;j++)copy[j]=uint16_t((100U*copy[j])/scale[i][j%2]);
        deck::Receiver r;
        if(r.ingest(copy,n)&&dual.accept(i,millis()))action=true;
    }
    return action;
}
void run() {
    if(!ledcAttach(led,38000,8)) {Serial.println("No IR timer");return;}

    deck::Receiver stats[2];
    listen();
    unsigned merged=0;
    Serial.println("IR bench only, 100 full NEC frames");
    for(int frame=0;frame<100;frame++) {
        captures[0].reset();captures[1].reset();
        for(int i=0;i<67;i++) {
            ledcWrite(led,i%2?0:80);
            delayMicroseconds(deck::nominal(i));
        }
        ledcWrite(led,0);
        delay(8);
        bool left=captures[0].record(stats[0]),right=captures[1].record(stats[1]);
        if(left||right)++merged;
        delay(125);
    }
    for(int i=0;i<2;++i) {
        detachInterrupt(receivers[i]);
        const auto &s=stats[i];
        for(int j=0;j<2;j++)scale[i][j]=s.correction(j);
        Serial.printf("rx%d missing=%u mark=%u%% space=%u%% span=%d,%d\n",i,
            100-s.accepted,s.correction(0),s.correction(1),
            s.accepted?s.high[0]-s.low[0]:0,s.accepted?s.high[1]-s.low[1]:0);
    }
    ledcDetach(led);pinMode(led,OUTPUT);digitalWrite(led,LOW);
    Serial.printf("merged=%u missed=%u\n",merged,100-merged);
}
}
