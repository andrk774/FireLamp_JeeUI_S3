// Dedicated 5 V classic Arduino Nano / Uno, ATmega328P. Not lamp firmware.
// Select one project below. Dry contacts to GND, 10k linear pots on A0..A3.
// For calendar projects use 5 V-compatible DS3231 on A4/A5 in 24-hour mode.
// Never connect these 5 V pins to an ESP32. See doc/balcony/STUDIO.md.
#include <Wire.h>
#ifndef STUDIO_PROJECT
#define STUDIO_PROJECT 40
#endif
const unsigned project = STUDIO_PROJECT;
uint16_t pulses = 0;
uint32_t lastEmission = 0;
bool stable[8], sampled[8];
uint32_t changed[8];

void setup() {
  Serial.begin(115200);
  for (uint8_t i=0; i<8; ++i) {
    pinMode(i+2,INPUT_PULLUP);
    stable[i]=sampled[i]=digitalRead(i+2)==LOW;
  }
  if(project==3||project==17||project==19||project==46||project==66||project==207||project==208){
    Wire.begin();
#ifdef WIRE_HAS_TIMEOUT
    Wire.setWireTimeout(25000,true);
#endif
  }
}

void inputPoll(uint32_t now) {
  for (uint8_t i=0; i<8; ++i) {
    bool reading=digitalRead(i+2)==LOW;
    if(reading!=sampled[i]){changed[i]=now;sampled[i]=reading;}
    if(reading!=stable[i] && uint32_t(now-changed[i])>=30){
      stable[i]=reading;
      if(i==0 && reading && pulses<65535)++pulses;
      if(i==1 && reading)pulses=0;
    }
  }
}

bool readRtc(uint8_t reg, uint8_t *buf, uint8_t n) {
  Wire.beginTransmission(0x68);
  Wire.write(reg);
  if(Wire.endTransmission()!=0||Wire.requestFrom(uint8_t(0x68),n)!=n)return false;
  for(uint8_t i=0;i<n;i++)buf[i]=Wire.read();
  return true;
}
uint8_t bcd(uint8_t value){return 10*(value>>4)+(value&15);}
void twoDigits(uint8_t v){if(v<10)Serial.print('0');Serial.print(v);}
void number(unsigned n){Serial.print(' ');Serial.print(n);}
void contacts(uint8_t count, bool invert=false){
  for(uint8_t i=0;i<count;i++)number(stable[i]!=invert);
}
void calendar(){
  uint8_t rtc[7],status;
  if(!readRtc(0x0f,&status,1)||(status&0x80)||!readRtc(0,rtc,7)||(rtc[2]&0x40)||(rtc[5]&0x80))return;
  const uint8_t hour=bcd(rtc[2]),minute=bcd(rtc[1]),day=bcd(rtc[4]),month=bcd(rtc[5]);
  if(hour>23||minute>59||day<1||day>31||month<1||month>12)return;
  Serial.print(project); Serial.print(' ');
  if(project==3)Serial.print(hour%12?hour%12:12);
  else if(project==19){twoDigits(hour);Serial.print(':');twoDigits(minute);Serial.print(" 21:00");}
  else if(project==208){Serial.print(month);Serial.print(" 4-5 6-7 5-9 11-2");}
  else {
    if(project==46)Serial.print("55.1 ");
    if(project==66||project==207)Serial.print("2020-01-01 ");
    Serial.print(2000+bcd(rtc[6]));Serial.print('-');twoDigits(month);Serial.print('-');twoDigits(day);
    if(project==207)number(3);
    if(project==17)Serial.print(" 1 15");
  }
  Serial.println();
}

unsigned knob(uint8_t pin,unsigned low,unsigned high){
  return low+uint32_t(analogRead(pin))*(high-low+1)/1024;
}
void emitSnapshot(){
  if(project==3||project==17||project==19||project==46||project==66||project==207||project==208){
    calendar();return;
  }
  Serial.print(project);
  switch(project){
    case 1:{
      uint8_t i=0;while(i<4&&!stable[i])++i;
      number(i<4?i+1:0);Serial.print(" ED803F 30D58E 348DF1 E9A2FF");break;
    }
    case 2:contacts(2);break;
    case 7:contacts(6);break;
    case 10:case 78:contacts(4,true);break;
    case 12:case 50:case 95:case 169:case 231:case 241:contacts(4);break;
    case 152:case 104:contacts(8);break;
    case 224:contacts(7);break;
    case 14:case 16:case 30:number(knob(A0,0,100));break;
    case 28:case 218:number(knob(A0,0,359));break;
    case 33:number(20);number(pulses);break;
    case 34:number(knob(A0,0,90));number(600);break;
    case 40:number(knob(A0,1,12));break;
    case 44:for(uint8_t i=0;i<4;i++)number(analogRead(A0+i));break;
    case 45:number(knob(A0,1,16));break;
    case 53:number(knob(A0,1,8));break;
    case 56:number(500);number(10);number(pulses);break;
    case 62:number(knob(A0,2023,2025));Serial.print(" 2023 2023 2024 2024 2024 2025 2025");break;
    case 82:number(knob(A0,1,32));break;
    case 102:for(uint8_t i=0;i<3;i++)number(knob(A0+i,0,255));break;
    case 108:number(knob(A0,1,10));number(knob(A1,1,10));break;
    case 110:number(knob(A0,0,12));number(12);break;
    case 113:number(37);number(knob(A0,1,20));break;
    case 121:for(uint8_t i=0;i<3;i++)number(knob(A0+i,0,9));break;
    case 201:number(850);number(370);number(analogRead(A0));number(25);number(75);break;
    case 219:number(pulses<24?pulses:24);break;
    default:break;
  }
  Serial.println();
}
void loop(){
  const uint32_t now=millis();
  inputPoll(now);
  if(uint32_t(now-lastEmission)>=400){lastEmission=now;emitSnapshot();}
}
