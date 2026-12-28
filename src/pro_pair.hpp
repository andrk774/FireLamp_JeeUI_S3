#pragma once
#include <mutex>
#include <cstdint>
namespace private_chat {
struct Pair {
  uint32_t value=0,at=0;
  unsigned attempts=0;
  int64_t reader=0;
  void start(uint32_t pin,uint32_t now){value=pin;at=now;attempts=5;reader=0;}
  bool claim(uint32_t pin,int64_t chat,int64_t from,uint32_t now){
    if(!attempts || now-at>=90000 || chat<=0 || from!=chat)return false;
    --attempts;
    if(pin!=value)return false;
    reader=chat;attempts=value=0;return true;
  }
};
inline std::mutex guard;
inline Pair request;
}
