#pragma once
#include <cstdint>
#include <algorithm>
namespace studio {
enum class Remote : uint8_t {
  red,green,blue,white,warm,orange,yellow,mint,cyan,sky,violet,pink,
  redUp,redDown,greenUp,greenDown,blueUp,blueDown,
  garland,flame,music,stairsUp,stairsDown,sunset,ambient,end
};
inline constexpr uint32_t swatches[]={
  0xff0000,0x00ff00,0x0000ff,0xffffff,0xffae62,0xff5800,
  0xffdf00,0x36ffa8,0x00ffff,0x2790ff,0x8b35ff,0xff2688
};
inline bool adjust(Remote key){return key>=Remote::redUp&&key<=Remote::blueDown;}
inline uint32_t change(uint32_t rgb,Remote key){
  if(key<Remote::redUp)return swatches[unsigned(key)];
  if(!adjust(key))return rgb;
  unsigned n=unsigned(key)-unsigned(Remote::redUp);
  unsigned shift=16-(n/2)*8;
  int channel=(rgb>>shift)&255;
  unsigned next=std::clamp(channel+(n%2?-16:16),0,255);
  return (rgb&~(255u<<shift))|(next<<shift);
}
void remoteAction(Remote key);
void remoteCancel();
}
