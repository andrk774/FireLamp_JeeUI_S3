#pragma once
#include <cstdint>
#include <cstring>
#include <mutex>

namespace bridge {
struct Controls {
  uint8_t mask{};
  int32_t v[4]{};
  bool operator==(const Controls &other)const{
    return mask==other.mask && !std::memcmp(v,other.v,sizeof(v));
  }
};
struct Peer {
  uint32_t id{},session{},seq{},seen{};
  bool leader{};
  char name[25]{};
  bool active(uint32_t now)const{return id && now-seen<25000u;}
};
// Track a bounded number of transmitters. New boot IDs acquire the slot only
// after the old transmitter has stopped announcing, including across millis wrap.
struct Group {
  Peer peers[12]{};
  uint32_t stale{},missing{};
  void clear(){*this=Group{};}
  bool accept(Peer p){
    if(!p.id||!p.session)return false;
    Peer *slot=nullptr;
    for(auto &cur:peers){
      if(!cur.active(p.seen)){if(!slot)slot=&cur;continue;}
      if(p.id!=cur.id)continue;
      uint32_t d=p.seq-cur.seq;
      if(p.session!=cur.session || !d || d>=0x80000000u){++stale;return false;}
      missing+=d-1;
      slot=&cur;break;
    }
    if(!slot)return false;
    p.name[24]=0;
    for(auto &c:p.name)if(c && (c<32||c>126))c='_';
    *slot=p;
    return true;
  }
  unsigned leaders(uint32_t now)const{
    unsigned count=0;
    for(auto &p:peers)if(p.active(now)&&p.leader)++count;
    return count;
  }
};
inline Group group;
inline std::mutex groupLock;
inline bool localLeader=false;
}
