#pragma once
#include <string_view>

namespace lamp_text {
// A queue item is a whole string. Reject malformed and truncated sequences
// before the renderer advances by a codepoint beyond the buffer.
inline bool valid(std::string_view s){
  for(size_t i=0;i<s.size();){
    unsigned char first=s[i++];
    if(first==0)return false;
    if(first<0x80)continue;
    if(first<0xc2 || first>0xf4)return false;
    const unsigned tail=first<0xe0?1:first<0xf0?2:3;
    if(s.size()-i<tail)return false;
    unsigned char second=s[i];
    if((first==0xe0 && second<0xa0)||(first==0xed && second>=0xa0)||
       (first==0xf0 && second<0x90)||(first==0xf4 && second>=0x90))return false;
    for(unsigned n=0;n<tail;++n)if((s[i++]&0xc0)!=0x80)return false;
  }
  return true;
}
}
