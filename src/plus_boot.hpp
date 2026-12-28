#pragma once
#include "plus_logic.hpp"
#include "health.hpp"
#include "pro_progress.hpp"
#include <Preferences.h>
#include <esp_ota_ops.h>
namespace plus50 {
static Boot boot;
static bool recovering=false;
static const char* failure=nullptr;
static void recoveryReport(AsyncWebServerRequest *r){
  JsonDocument doc;
  auto o=doc.to<JsonObject>();
  health::diagnostic(o);
  o["reason"]=failure?failure:"repeated crashes";
  o["failures"]=boot.failures;
  o["recovery"]="Upload compatible firmware via /update or use USB.";
  String out;serializeJson(doc,out);
  r->send(200,"application/json",out);
}
static void tryPrevious(const esp_partition_t *running){
  auto other=esp_ota_get_next_update_partition(running);
  uint8_t actual[32];
  if(other&&boot.canReturn(other->address)&&esp_partition_get_sha256(other,actual)==ESP_OK&&
     !memcmp(boot.digest,actual,sizeof actual)&&esp_ota_set_boot_partition(other)==ESP_OK)ESP.restart();
}
static void begin(){
  auto running=esp_ota_get_running_partition();
  if(!running)return;
  Preferences p;
  if(!p.begin("fl-health",false))return;
  firelamp::rail.required=p.getBool("meter",false);
  if(p.getBytesLength("boot")==sizeof boot)p.getBytes("boot",&boot,sizeof boot);
  const auto reason=esp_reset_reason();
  bool crash=reason==ESP_RST_PANIC||reason==ESP_RST_INT_WDT||reason==ESP_RST_TASK_WDT||reason==ESP_RST_WDT;
  Boot old=boot;
  recovering=boot.begin(running->address,crash);
  if(memcmp(&old,&boot,sizeof boot))p.putBytes("boot",&boot,sizeof boot);
  if(recovering)tryPrevious(running);
}
static void confirm(){
  static bool done=false;
  if(done||recovering||millis()<60000)return;
  done=true;
  auto running=esp_ota_get_running_partition();
  if(!running||running->address!=boot.trial)return;
  failure=selfTest(ESP.getFlashChipSize(),ESP.getPsramSize(),LittleFS.totalBytes(),ESP.getFreeHeap(),health::stage==10);
  if(failure){
    boot.failures=3;
    tryPrevious(running);
    // Stay accessible when no verified fallback exists. Do not promote this image.
    health::recovery=true;
    return;
  }
  Boot prior=boot;
  if(esp_partition_get_sha256(running,boot.digest)!=ESP_OK)return;
  boot.good=running->address;boot.failures=0;
  Preferences p;
  if(memcmp(&boot,&prior,sizeof boot)&&p.begin("fl-health",false))p.putBytes("boot",&boot,sizeof boot);
}
}
