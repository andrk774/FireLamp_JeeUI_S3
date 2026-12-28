// Check CLI output using the actual firmware JSON parser. Input is local stdin.
#include "../../src/restore_plan.hpp"
#include <cassert>
#include <iostream>

int main(){
  JsonDocument doc;
  auto err=deserializeJson(doc,std::cin);
  assert(!err && doc["format"]==2 && doc["files"].is<JsonObject>());
  bool presets=doc["scope"]=="presets";
  std::vector<restore_plan::Entry> entries;
  assert(restore_plan::parse(doc["files"].as<JsonObjectConst>(),presets,entries));
  if(presets){
    assert(entries.size()>0 && doc["nvs"].isNull());
  }else{
    assert(entries.empty() && doc["scope"]=="full");
    JsonObjectConst modules=doc["nvs"]["module"];
    assert(modules.size()==4 || modules.size()==6);
    for(auto entry:modules){
      assert(entry.value()["t"]==4 && entry.value()["v"].is<uint32_t>() && entry.value()["v"]==0);
    }
  }
  std::cout<<"Restore plan accepted\n";
}
