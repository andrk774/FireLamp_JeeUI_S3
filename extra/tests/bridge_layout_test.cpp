// Exercise the installed LedFB mapping and the receiver's actual packet offsets.
#include "bridge_stream.hpp"
#include "ledstripe.hpp"
#include <cassert>
#include <cstdio>

static void boundary(unsigned w,unsigned h,unsigned cols,unsigned rows){
  LedTiles layout(w,h,cols,rows);
  const unsigned width=w*cols,height=h*rows;
  bridge::Stream stream;
  stream.reset(width*height,1);
  const unsigned a=stream.offset(1)-1,b=stream.offset(1);
  assert(a==169 && b==170 && width*height>b);
  for(unsigned flags=0;flags<256;++flags){
    layout.setLayout(flags&1,flags&2,flags&4,flags&8);
    layout.tileLayout.setLayout(flags&16,flags&32,flags&64,flags&128);
    auto index=[&](unsigned n){return layout.transpose(width,height,n%width,n/width);};
    std::vector<unsigned> pixels(width*height);
    for(unsigned n=0;n<pixels.size();n++){
      auto i=index(n);
      assert(i<pixels.size() && !pixels[i]);
      pixels[i]=n+1;
    }
    assert(index(a)!=index(b));
    assert(pixels[index(a)]==170 && pixels[index(b)]==171);
  }
}
int main(){
  boundary(16,16,1,1);
  boundary(8,8,2,2);
  boundary(10,7,3,2);
  boundary(17,5,2,2);
  boundary(17,10,2,1);
  std::puts("LedFB boundary verified on 5 panel sizes and all 256 layout flags");
}
