#include "../../src/row_clip.hpp"
#include <LittleFS.h>
#include <cassert>
#include <cstdio>

int main(){
    using namespace studio;
    assert(clipFormat("movie.332",9)==1&&clipFormat("movie.565",9)==2);
    assert(!clipFormat("test.332\0x",10)&&!clipFormat("../x.565",8)&&!clipFormat("abc.abc",7));
    for(unsigned bytes=1;bytes<=2;++bytes){
        // Cover every possible RGB332 / big-endian RGB565 code, including
        // both ends of the largest possible 510-byte source row.
        std::vector<uint8_t> raw={255,130,2};
        for(unsigned i=0;i<255*260;++i){
            if(bytes==2)raw.push_back(i>>8);
            raw.push_back(i);
        }
        File file{&raw};
        RowClip info;
        assert(info.open(file,bytes));
        assert(info.stride==255*bytes);
        std::vector<uint8_t> dest(255*130*3+2,42);
        assert(!info.decode(file,0,&dest[1],dest.size()-3,255,130,255));
        assert(!info.decode(file,2,&dest[1],dest.size()-2,255,130,255));
        assert(!info.decode(file,1,&dest[1],dest.size()-2,256,1,255));
        for(unsigned f=0;f<2;++f){
            assert(info.decode(file,f,&dest[1],dest.size()-2,255,130,255));
            assert(dest[0]==42&&dest.back()==42);
            for(unsigned i=0;i<255*130;++i){
                const unsigned v=(f*255*130+i)%(bytes==1?256:65536);
                const unsigned r=bytes==1?(v/32)*255/7:(v/2048)*255/31;
                const unsigned g=bytes==1?(v/4%8)*255/7:(v/32%64)*255/63;
                const unsigned b=bytes==1?(v%4)*85:(v%32)*255/31;
                assert(dest[i*3+1]==r&&dest[i*3+2]==g&&dest[i*3+3]==b);
            }
        }
        raw.pop_back();
        assert(!info.decode(file,1,&dest[1],dest.size()-2,255,130,255));
        assert(!info.open(file,bytes));
        raw.push_back(0);raw.push_back(0);assert(!info.open(file,bytes));
        raw.resize(2);assert(!info.open(file,bytes));
    }
    puts("Clip: RGB332 and RGB565 exhaustive color comparison, buffer bounds, truncated rows OK");
}
