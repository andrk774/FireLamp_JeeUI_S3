#pragma once
#include <string>
#include <vector>
#include <cstring>
#include <ArduinoJson.h>

namespace restore_plan {
constexpr size_t limit = 256 * 1024;
constexpr size_t file_limit = 32 * 1024;

inline bool allowed(const std::string& path, bool presets){
  if (path.size() < 7 || path.size() > 190 || path[0] != '/' ||
      path.find("..") != path.npos || path.find("//") != path.npos ||
      path.find("/.") != path.npos || path.find('\\') != path.npos ||
      path.compare(path.size()-5,5,".json") || path == "/eff/controls.json") return false;
  for (unsigned char c : path) if (c < 32) return false;
  return !presets || (path.compare(0,5,"/eff/")==0 && path.find('/',5)==path.npos);
}

struct Entry {
  std::string path;
  JsonString body;
  bool original = false;
  bool replaced = false;
};

inline bool parse(JsonObjectConst files, bool presets, std::vector<Entry>& entries){
  for (JsonPairConst kv : files){
    std::string path(kv.key().c_str(), kv.key().size());
    if (!allowed(path,presets) || !kv.value().is<const char*>()) return false;
    JsonString body = kv.value().as<JsonString>();
    if (!body.size() || body.size()>file_limit || strlen(body.c_str())!=body.size()) return false;
    JsonDocument check;
    if (deserializeJson(check,body.c_str(),body.size()) ||
        !(check.is<JsonObject>() || check.is<JsonArray>())) return false;
    if (presets && !check["profiles"].is<JsonArray>()) return false;
    entries.push_back({path,body});
  }
  return true;
}

// LittleFS updates out-of-line content in 4 KiB blocks. Reserve a metadata
// pair and round each staged file separately, allowing for CTZ pointers.
// Tiny JSON files can share metadata. Verification below still handles ENOSPC.
inline size_t stagingBytes(const std::vector<Entry>& entries){
  if(entries.empty())return 0;
  size_t bytes=8192, small=0;
  for(const auto &e:entries){
    size_t n=e.body.size();
    if(n<=128)small+=n+e.path.size()+64;
    else bytes+=((n+4031)/4032)*4096;
  }
  return bytes+((small+4095)/4096)*4096;
}

// Stage every file before changing a live path. Old files survive until the
// settings writer confirms success. Never overwrite a previous recovery file.
template<class FS, class Commit>
const char* apply(FS& fs, std::vector<Entry>& entries, Commit commit){
  size_t staged=0;
  auto undo=[&](const char* error){
    bool ok=true;
    while (staged){
      auto &e=entries[--staged];
      if (e.replaced) {
        if (!fs.remove(e.path.c_str())) ok=false;
      } else if (fs.exists((e.path+".stage").c_str()) && !fs.remove((e.path+".stage").c_str())) ok=false;
      if (e.original && !fs.rename((e.path+".prior").c_str(),e.path.c_str())) ok=false;
    }
    return ok ? error : "rollback incomplete: check .prior files";
  };
  for (auto &e: entries){
    auto temp=e.path+".stage";
    if (fs.exists(temp.c_str()) || fs.exists((e.path+".prior").c_str()))
      return undo("existing recovery files");
    ++staged;
    auto f=fs.open(temp.c_str(),"w");
    if (!f) return undo("cannot stage file");
    size_t written=f.write(reinterpret_cast<const uint8_t*>(e.body.c_str()),e.body.size());
    f.close();
    auto verify=fs.open(temp.c_str(),"r");
    bool valid=verify && written==e.body.size() && verify.size()==written;
    verify.close();
    if (!valid) return undo("incomplete file");
  }
  for (auto &e: entries){
    if (fs.exists(e.path.c_str())){
      if (!fs.rename(e.path.c_str(),(e.path+".prior").c_str())) return undo("cannot preserve file");
      e.original=true;
    }
    if (!fs.rename((e.path+".stage").c_str(),e.path.c_str())) return undo("cannot install file");
    e.replaced=true;
  }
  if (!commit()) return undo("NVS write failed; check settings");
  bool cleaned=true;
  for (auto &e:entries)
    if (e.original && !fs.remove((e.path+".prior").c_str())) cleaned=false;
  return cleaned ? nullptr : "settings installed, .prior cleanup failed";
}
}
