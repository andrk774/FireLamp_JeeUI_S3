#pragma once
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace bridge {
// Current source owns the stream until timeout, unless a higher priority arrives.
// E1.31 and ArtDMX start with a configurable slot in the first universe only.
// DDP carries byte offsets and incremental packet numbers rather than a frame ID.
struct Stream {
  enum Protocol : uint8_t { none, sacn, artnet, ddp };
  uint32_t ip{}, last{}, started{}, lost{}, stale{}, incomplete{};
  unsigned received{}, filled{}, pixels{}, first{}, priority{}, frameSeq{};
  Protocol protocol{};
  std::vector<bool> seen;
  std::vector<int> sequence;

  void reset(unsigned count,unsigned channel){
    *this=Stream{};
    pixels=count;
    first=(513-std::clamp(channel,1u,510u))/3;
    unsigned n=count<=first?1:1+(count-first+169)/170;
    seen.resize(n);
    sequence.assign(n,-1);
  }
  unsigned offset(unsigned universe)const{
    return universe ? first+170*(universe-1) : 0;
  }
  void discard(){
    if(received || filled)++incomplete;
    received=filled=0;
    std::fill(seen.begin(),seen.end(),false);
  }
  bool accept(Protocol type,uint32_t sender,unsigned weight,unsigned seq,
              unsigned index,unsigned length,uint32_t now,uint32_t timeout){
    if(!pixels||!length)return false;
    if(type!=ddp){
      if(index>=seen.size())return false;
      unsigned need=std::min(pixels-offset(index),index?170u:first);
      if(length<need){++incomplete;return false;}
    }else if(index>=pixels)return false;
    if(protocol!=type||ip!=sender||now-last>=timeout){
      if(protocol!=none && now-last<timeout && weight<=priority)return false;
      discard();
      std::fill(sequence.begin(),sequence.end(),-1);
      protocol=type;ip=sender;
    }
    auto &previous=sequence[type==ddp ? 0 : index];
    if(type==sacn && received && frameSeq!=seq){
      // A missing packet must not be filled from the following frame.
      if(((seq+256-frameSeq)%256)>128){++stale;return false;}
      discard();
    }
    if(type==sacn || seq){
      if(previous>=0){
        unsigned modulus=type==ddp?15:(type==artnet?255:256);
        unsigned diff=(seq+modulus-unsigned(previous))%modulus;
        if(!diff || diff>modulus/2){++stale;return false;}
        lost+=diff-1;
      }
      previous=int(seq);
    }else previous=-1;
    priority=weight;
    last=now;
    if((received||filled)&&now-started>std::min<uint32_t>(200,timeout))discard();
    if(type==ddp){
      if(!index)discard();
      if(index!=filled){++stale;return false;}
      if(!filled)started=now;
      filled+=std::min(length,pixels-index);
    }else{
      if(seen[index])discard();
      if(!received){started=now;frameSeq=seq;}
      seen[index]=true;++received;
    }
    return true;
  }
  bool complete(){
    if(!pixels || (protocol==ddp?filled!=pixels:received!=seen.size()))return false;
    received=filled=0;
    std::fill(seen.begin(),seen.end(),false);
    return true;
  }
};
}
