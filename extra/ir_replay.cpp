// Replay the exact decoder used on the S3. Input: one exported JSON or
// a CSV column named us with one mark/space per line, starting with a mark.
#include "../src/ir_frames.hpp"
#include <ArduinoJson.h>
#include <iostream>
#include <string>
#include <cstdlib>
#include <cctype>

int main(){
  using namespace handset;
  Pulses pulses;
  JsonDocument sample;
  std::cin >> std::ws;
  if(std::cin.peek()=='{'){
    if(deserializeJson(sample,std::cin)||!sample["us"].is<JsonArray>())return 2;
    for(JsonVariant v:sample["us"].as<JsonArray>()){
      if(!v.is<uint16_t>()||!v.as<unsigned>())return 2;
      pulses.add(v.as<unsigned>());
    }
  }else{
    std::string line;
    if(!std::getline(std::cin,line)||(line!="us"&&line!="us\r"))return 2;
    while(std::getline(std::cin,line)){
      if(!line.empty()&&line.back()=='\r')line.pop_back();
      if(line.empty()||line.size()>5||line.find_first_not_of("0123456789")!=line.npos)return 2;
      unsigned us=std::stoul(line);
      if(!us||us>65535)return 2;
      pulses.add(us);
    }
  }
  Frame f=pulses.decode();
  if(!f.type||f.type==Repeat)return 1;
  char code[13];
  snprintf(code,sizeof code,"%08llX",(unsigned long long)f.value);
  std::cout<<names[f.type]<<" "<<code<<"\n";
  if(!sample["protocol"].isNull()&&sample["protocol"]!=names[f.type])return 1;
  if(!sample["hex"].isNull()&&sample["hex"].as<std::string>()!=code)return 1;
}
