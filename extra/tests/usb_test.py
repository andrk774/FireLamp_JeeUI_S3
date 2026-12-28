"""Run unmodified USB trial/one-time PIN logic with fake Wi-Fi, time, NVS, and UART."""
from pathlib import Path
import tempfile
import subprocess
root=Path(__file__).resolve().parents[2]
headers=next(p for p in (root/'.pio/libdeps').glob('*/ArduinoJson/src') if (p/'ArduinoJson.h').is_file())
code=r'''
#include <ArduinoJson.h>
#include <map>
#include <cassert>
#include <string>
#include "pro_pair.hpp"
uint32_t now=0;
uint32_t millis(){return now;}
uint32_t esp_random(){return 55;}
struct {std::string out;void println(const char* s){out=s;} int read(){return 0;} int available(){return 0;}} Serial;
struct wifi_config_t {struct {char ssid[32]{};char password[64]{};struct {int authmode;}threshold;struct{bool capable;}pmf_cfg;}sta;} sta{};
enum {ESP_OK=0,WIFI_STORAGE_RAM=1,WIFI_STORAGE_FLASH=2,WIFI_IF_STA=3,WIFI_AUTH_WPA2_PSK=4,WL_CONNECTED=5,WIFI_MODE_STA=6};
int storage=WIFI_STORAGE_FLASH;
struct{
 bool linked=true;
 int getMode(){return WIFI_MODE_STA;}
 std::string SSID(){return std::string(sta.sta.ssid,strnlen(sta.sta.ssid,32));}
 int status(){return linked?WL_CONNECTED:0;}
 bool isConnected(){return linked;}
 int localIP(){return linked?1:0;}
} WiFi;
int esp_wifi_set_storage(int kind){storage=kind;return 0;}
int esp_wifi_disconnect(){WiFi.linked=false;return 0;}
int esp_wifi_connect(){return 0;}
int esp_wifi_get_config(int,wifi_config_t *out){*out=sta;return 0;}
int esp_wifi_set_config(int,const wifi_config_t *in){assert(storage==WIFI_STORAGE_RAM);sta=*in;return 0;}
struct Preferences {
 inline static std::map<std::string,std::string> records;
 bool begin(const char*,bool){return true;}
 size_t getBytesLength(const char *k){return records.count(k)?records[k].size():0;}
 size_t getBytes(const char *k,void *out,size_t n){memcpy(out,records[k].data(),n);return n;}
 size_t putBytes(const char *k,const void *in,size_t n){records[k]=std::string((const char*)in,n);return n;}
 bool remove(const char*k){return records.erase(k);}
};
int T_txtscroll;
struct TextMessage {TextMessage(std::string,int,int,int){}};
struct ModTextDisplay {void enqueueMSG(TextMessage,bool){}};
struct {ModTextDisplay screen;ModTextDisplay* getModulePtr(int){return &screen;}}zookeeper;
'''
code+=(root/'src/pro_usb.hpp').read_text().split('namespace local_usb {',1)[0].replace('#pragma once','').split('#include')[0]
code+='namespace local_usb {'+(root/'src/pro_usb.hpp').read_text().split('namespace local_usb {',1)[1]
code+=r'''
int main(){
 local_usb::Trial t;
 auto cmd=[&](const char *s){JsonDocument d;assert(!deserializeJson(d,s));t.command(d.as<JsonObjectConst>());};
 strcpy(sta.sta.ssid,"primary");
 const char* entry=R"({"fl":"test","ssid":"alternate","key":"simulated"})";
 cmd(entry);assert(t.testing&&!t.stable);now=21000;t.poll();assert(!t.testing&&WiFi.SSID()=="primary");
 assert(Preferences::records.empty());
 cmd(entry);WiFi.linked=true;now+=3000;t.poll();assert(t.stable);
 now+=46000;t.poll();assert(WiFi.SSID()=="primary"&&Preferences::records.empty());
 cmd(entry);WiFi.linked=true;now+=3000;t.poll();cmd(R"({"fl":"accept","slot":2})");
 assert(Preferences::records.size()==1&&!t.testing);
 cmd(R"({"fl":"choose"})");assert(t.testing&&t.slot==1);WiFi.linked=true;now+=3000;t.poll();assert(!t.testing);
 cmd(R"({"fl":"forget","slot":2})");assert(Preferences::records.empty());
 cmd(R"({"fl":"pair"})");auto &p=private_chat::request;
 assert(!p.claim(p.value,-1,12,now)&&!p.claim(p.value,12,13,now)&&!p.claim(p.value,12,12,now+90000));
 assert(p.claim(p.value,12,12,now+1));assert(!p.claim(p.value,23,23,now+2)&&p.reader==12);
 cmd(R"({"fl":"revoke"})");assert(!p.reader);
 p.start(109876,UINT32_MAX-90);for(int i=0;i<5;i++)assert(!p.claim(109875,42,42,2));
 assert(!p.claim(109876,42,42,3));
}
'''
with tempfile.TemporaryDirectory() as temp:
    binary=Path(temp)/'usb'
    subprocess.run(['g++','-std=c++17','-I'+str(root/'src'),'-I'+str(headers),'-x','c++','-','-o',binary],input=code,text=True,check=True)
    subprocess.run([binary],check=True)
print('USB trial, rollback, profile priority and single-use private pairing OK')
