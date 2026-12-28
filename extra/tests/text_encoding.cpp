#include "../../src/text_encoding.hpp"
#include <string>
#include <cassert>
int main(){
  for(const std::string glyph:{"Ж","日","💡"}){
    for(auto limit:{32u,64u,384u,1024u}){
      const auto message=std::string(limit-glyph.size(),'a')+glyph;
      assert(lamp_text::valid(message));
      for(unsigned cut=1;cut<glyph.size();++cut)
        assert(!lamp_text::valid(message.substr(0,limit-cut)));
    }
  }
  assert(!lamp_text::valid(std::string("a\0b",3)));
  for(auto input:{"\xf4\x90\x80\x80","\xed\xa0\x80","\xe0\x80\x80","\xc1\xa1","\x80","\xf0\x80\x80\x80"})
    assert(!lamp_text::valid(input));
}
