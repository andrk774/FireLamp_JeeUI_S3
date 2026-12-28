#pragma once
#include <algorithm>
#include <cstdint>
#include <cmath>

// All times are relative to start, including across millis() rollover.
namespace show12 {
struct RGB {uint8_t r,g,b;};
inline RGB dim(RGB c,unsigned k){
  return {uint8_t(c.r*k/255),uint8_t(c.g*k/255),uint8_t(c.b*k/255)};
}
inline RGB wheel(unsigned pos){
  pos%=768;
  uint8_t k=pos%256,q=255-k;
  if(pos<256)return {q,k,0};
  if(pos<512)return {0,q,k};
  return {k,0,q};
}
inline unsigned noise(unsigned x){
  x=(x^(x>>16))*0x7feb352du;
  x=(x^(x>>15))*0x846ca68bu;
  return (x^(x>>16))&255;
}
inline unsigned wave(unsigned n){
  n%=510;return n>255?510-n:n;
}
struct Show {
  // 1 garland, 2 flame, 3 spectrum, 4 stairs, 5 column painter,
  // 6 ambient colour sensor, 7 solid, 8 sunset.
  unsigned mode=0,variant=0,period=100,hold=10;
  uint32_t start=0;
  RGB tint{255,160,65};
  bool reverse=false;
  bool valid() const{
    return mode>=1&&mode<=8&&variant<40&&period>=10&&period<=2000&&hold>=1&&hold<=3600;
  }
  bool finished(uint32_t now) const{
    const uint32_t elapsed=now-start;
    if(mode==4)return elapsed>=period*32+hold*1000;
    return mode==8&&elapsed>=hold*1000;
  }
  RGB pixel(unsigned x,unsigned y,unsigned w,unsigned h,uint32_t now,
            const uint8_t* bands,RGB ambient,const uint8_t* strip,unsigned sw,unsigned sh) const{
    const uint32_t elapsed=now-start;
    const unsigned ms=elapsed%3600000u;
    const unsigned step=ms/period,phase=ms*256u/period;
    const unsigned u=x*256/w,v=(h-1-y)*256/h;
    unsigned idx=y*w+x;
    if(reverse)idx=w*h-1-idx;
    switch(mode){
      case 1:{
        unsigned p=idx*32;
        unsigned gain=255;
        switch(variant%8){
          case 0:gain=wave(p+phase/4);break;
          case 1:gain=std::max(0,255-int((step-idx)%16)*16);break;
          case 2:gain=noise(idx+step/4*251)>215?255:8;break;
          case 3:gain=wave(phase/8);break;
          case 4:gain=((idx+step)%4==0)?255:10;break;
          case 5:gain=wave(u*3+v*2+phase/4);break;
          case 6:gain=wave(unsigned(std::abs(int(u)-128)*4)+phase/4);break;
          case 7:gain=wave(noise(idx)*2+phase/8);break;
        }
        RGB c=tint;
        switch(variant/8){
          case 1:c=wheel(p+phase/8);break;
          case 2:c=idx%2?RGB{255,40,2}:RGB{8,192,24};break;
          case 3:c=idx%3?RGB{20,96,255}:RGB{160,225,255};break;
          case 4:c={255,uint8_t(55+gain/2),uint8_t(gain/5)};break;
        }
        return dim(c,gain);
      }
      case 2:{
        // Interpolate adjacent time slices of rising noise, varying the fuel by column.
        unsigned seed=x*37+y+step;
        int n=(noise(seed)*(255-phase%256)+noise(seed+1)*(phase%256))/255;
        int heat=std::clamp(242-int(v)+n/3-48+int(wave(u*6+phase/16))/5,0,255);
        if(v>130&&n>236)return tint;
        return {uint8_t(std::min(255,heat*2)),uint8_t(heat*heat/255),uint8_t(heat>205?(heat-205)*2:0)};
      }
      case 3:{
        unsigned i=u/16;
        if(variant%4==1)i=std::min(15,std::abs(int(u)-128)/8);
        if(variant%4==2)i=(x*3/w)*5;
        unsigned level=bands[i];
        if(variant%4==3)return dim(tint,bands[1]);
        return level>v?wheel(246-v*235/256):RGB{};
      }
      case 4:{
        unsigned d=reverse?y:h-1-y;
        unsigned delay=d*period*16/h;
        int a=int(elapsed)-int(delay), b=int(period*16+hold*1000+delay)-int(elapsed);
        return dim(tint,std::clamp(std::min(a,b)*255/int(period),0,255));
      }
      case 5:{
        if(!strip||!sw||!sh)return {};
        unsigned col=step%sw;
        if(reverse)col=sw-1-col;
        auto c=strip+3*((y*sh/h)*sw+col);
        return {c[0],c[1],c[2]};
      }
      case 6:return ambient;
      case 7:return tint;
      case 8:return dim(tint,elapsed>=hold*1000?0:(hold*1000-elapsed)*255/(hold*1000));
      default:return {};
    }
  }
};
}
