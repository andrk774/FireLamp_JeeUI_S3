#pragma once
#include <cstdint>
#include <memory>
#include <mutex>
#include <new>

namespace gear {
constexpr unsigned mapLimit=4096;
constexpr uint16_t dark=65535;
inline int nibble(char c){
  if(c>='0'&&c<='9')return c-'0';
  if(c>='a'&&c<='f')return c-'a'+10;
  if(c>='A'&&c<='F')return c-'A'+10;
  return -1;
}
struct Map {
  unsigned w=0,h=0;
  std::unique_ptr<uint16_t[]> indices;
  std::unique_ptr<uint8_t[]> scratch;
  bool decode(unsigned width,unsigned height,const char* data,size_t length){
    if(!width||!height||width>mapLimit||height>mapLimit||
        width*height>mapLimit||length!=width*height*4||!data)return false;
    unsigned n=width*height;
    std::unique_ptr<uint16_t[]> entries(new(std::nothrow) uint16_t[n]);
    std::unique_ptr<uint8_t[]> raw(new(std::nothrow) uint8_t[n*3]{});
    if(!entries||!raw)return false;
    for(unsigned i=0;i<n;++i){
      unsigned value=0;
      for(unsigned k=0;k<4;++k){
        int digit=nibble(*data++);
        if(digit<0)return false;
        value=(value<<4)|digit;
      }
      if(value!=dark){
        if(value>=n||raw[value])return false;
        raw[value]=1;
      }
      entries[i]=uint16_t(value);
    }
    w=width;h=height;
    scratch.swap(raw);indices.swap(entries);return true;
  }
  template<class Frame> void apply(Frame &frame){
    if(!indices||w!=frame.w()||h!=frame.h())return;
    auto *pixels=scratch.get();
    for(unsigned i=0;i<w*h*3;++i)pixels[i]=0;
    for(unsigned y=0;y<h;++y)for(unsigned x=0;x<w;++x){
      unsigned target=indices[y*w+x];
      if(target==dark)continue;
      auto &c=frame.at(x,y);
      pixels[target*3]=c.r;pixels[target*3+1]=c.g;pixels[target*3+2]=c.b;
    }
    for(unsigned i=0;i<w*h;++i){
      auto &c=frame.at(i);c.r=pixels[i*3];c.g=pixels[i*3+1];c.b=pixels[i*3+2];
    }
  }
};
inline Map routing;
inline std::mutex routeMutex;
}
