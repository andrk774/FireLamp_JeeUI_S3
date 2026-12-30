#pragma once
// Optional commands only on the Pro USB CDC port, never routed through HTTP.
#include "pro_pair.hpp"
#include "modules/mod_textq.hpp"
#include <esp_wifi.h>
#include <esp_random.h>
#include <Preferences.h>
#include <ArduinoJson.h>

namespace local_usb {
struct Network {
  char ssid[33]{},key[64]{};
  bool valid() const {
    size_t n=strnlen(ssid,sizeof ssid),k=strnlen(key,sizeof key);
    return n && n<=32 && k>=8 && k<=63;
  }
};
inline bool start(const wifi_config_t& target){
  wifi_config_t copy=target;
  if(esp_wifi_set_storage(WIFI_STORAGE_RAM)!=ESP_OK)return false;
  esp_wifi_disconnect();
  bool ok=esp_wifi_set_config(WIFI_IF_STA,&copy)==ESP_OK && esp_wifi_connect()==ESP_OK;
  // Keep all writes to the main network out of this utility.
  esp_wifi_set_storage(WIFI_STORAGE_FLASH);
  return ok;
}
struct Trial {
  Network candidate;
  wifi_config_t previous{};
  bool testing=false,stable=false,stored=false;
  uint32_t since=0;
  int slot=-1;
  void finish(bool keep){
    if(testing && !keep && !start(previous))
      Serial.println("FL: restart required");
    candidate={};previous={};testing=stable=stored=false;slot=-1;
    Serial.println(keep?"FL: connected":"FL: restored");
  }
  bool connect(const Network& n){
    if(!n.valid() || !(WiFi.getMode() & WIFI_MODE_STA))return false;
    if(!testing && esp_wifi_get_config(WIFI_IF_STA,&previous)!=ESP_OK)return false;
    testing=true;candidate=n;stable=false;since=millis();
    wifi_config_t c{};
    memcpy(c.sta.ssid,n.ssid,strlen(n.ssid));
    memcpy(c.sta.password,n.key,strlen(n.key));
    c.sta.threshold.authmode=WIFI_AUTH_WPA2_PSK;
    c.sta.pmf_cfg.capable=true;
    return start(c);
  }
  void next(){
    Preferences p;
    if(p.begin("fl-alt",true)){
      while(++slot<3){
        Network n;
        const char *key=slot==0?"p1":slot==1?"p2":"p3";
        if(p.getBytesLength(key)==sizeof n && p.getBytes(key,&n,sizeof n)==sizeof n && connect(n)){
          stored=true;
          return;
        }
      }
    }
    finish(false);
  }
  void poll(){
    if(!testing)return;
    bool ok=WiFi.status()==WL_CONNECTED && uint32_t(WiFi.localIP()) && WiFi.SSID()==candidate.ssid;
    if(!stable && ok && millis()-since>=2000){
      if(stored){finish(true);return;}
      stable=true;since=millis();
      Serial.println("FL: ready");
    }
    if((stable&&!ok) || millis()-since>uint32_t(stable?45000:20000)){
      if(stored)next();else finish(false);
    }
  }
  void command(JsonObjectConst o){
    const char *op=o["fl"]|"";
#ifdef FIRELAMP_PRO
    if(!strncmp(op,"ui-",3)){
      bool reused=false;
      const bool ok=!testing && panel::command(op,o,reused);
      Serial.printf("FLUI %u %s\n",unsigned(o["id"]|0u),!ok?"NO":reused?"SKIP":"OK");
      return;
    }
    if(!strcmp(op,"owner-arm")){
      owner::presence.arm(millis());
      Serial.println("FL: press button");
      return;
    }
    if(!strcmp(op,"owner-set") || !strcmp(op,"owner-remove")){
      const bool ok=owner::replace(o["key"]|"",!strcmp(op,"owner-remove"));
      Serial.println(ok?"FL: owner changed":"FL: refused");
      return;
    }
#endif
    int id=o["slot"]|0;
    if(!strcmp(op,"cancel") && testing){finish(false);return;}
    if(!strcmp(op,"accept") && testing && stable && !stored && id>=1 && id<=3
        && WiFi.isConnected() && WiFi.SSID()==candidate.ssid && uint32_t(WiFi.localIP())){
      Preferences p;
      if(p.begin("fl-alt",false) && p.putBytes(id==1?"p1":id==2?"p2":"p3",&candidate,sizeof candidate)==sizeof candidate)
        finish(true);
      else finish(false);
      return;
    }
    if(testing){Serial.println("FL: busy");return;}
    if(!strcmp(op,"test")){
      const char *name=o["ssid"]|"",*pwd=o["key"]|"";
      Network n;
      if(!*name || strlen(name)>32 || strlen(pwd)>63 || strlen(pwd)<8){Serial.println("FL: invalid");return;}
      strcpy(n.ssid,name);strcpy(n.key,pwd);
      if(connect(n))Serial.println("FL: testing");else finish(false);
    }else if(!strcmp(op,"choose")){
      next();
    }else if(!strcmp(op,"forget") && id>=1 && id<=3){
      Preferences p;
      bool ok=p.begin("fl-alt",false)&&p.remove(id==1?"p1":id==2?"p2":"p3");
      Serial.println(ok?"FL: removed":"FL: not removed");
    }else if(!strcmp(op,"pair") || !strcmp(op,"revoke")){
      std::lock_guard<std::mutex> lock(private_chat::guard);
      private_chat::request={};
      if(!strcmp(op,"revoke")){Serial.println("FL: revoked");return;}
      auto scroller=zookeeper.getModulePtr(T_txtscroll);
      if(!scroller){Serial.println("FL: enable text");return;}
      uint32_t pin=100000+(esp_random()%900000);
      private_chat::request.start(pin,millis());
      static_cast<ModTextDisplay*>(scroller)->enqueueMSG(TextMessage(std::to_string(pin),2,0,45),true);
      Serial.println("FL: code on display");
    }
  }
};
inline void poll(){
  static Trial trial;
  static char line[384];
  static size_t count=0;
  static bool discard=false;
  trial.poll();
  for(unsigned i=0;i<64 && Serial.available();++i){
    int c=Serial.read();
    if(c<0)break;
    if(c=='\r')continue;
    if(c!='\n'){
      if(count>=sizeof(line)-1 || !c)discard=true;
      if(!discard)line[count++]=char(c);
    }else{
      if(!discard && count && line[0]=='{'){
        JsonDocument doc;
        line[count]=0;
        if(!deserializeJson(doc,line))trial.command(doc.as<JsonObjectConst>());
      }
      memset(line,0,sizeof line);count=0;discard=false;
    }
  }
}
}
