#pragma once
#include <cstdint>
#include <cstddef>
#include <cstring>

namespace studio {
// File names are local to /animations. No paths, alternate suffixes or NULs.
inline unsigned clipFormat(const char *name,size_t length){
    if(!name||length<5||length>94||length!=std::strlen(name))return 0;
    for(size_t i=0;i<length-4;++i){
        char c=name[i];
        if(!((c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9')||c=='_'||c=='-'))return 0;
    }
    const char *ext=name+length-4;
    return !std::strcmp(ext,".332")?1:!std::strcmp(ext,".565")?2:0;
}

struct RowClip {
    unsigned width=0,height=0,frames=0,stride=0;
    template<class Input> bool open(Input &file,unsigned bytes){
        *this={};
        uint8_t header[3];
        if((bytes!=1&&bytes!=2)||!file.seek(0)||file.read(header,3)!=3||
            !header[0]||!header[1]||!header[2])return false;
        const unsigned row=bytes*header[0];
        if(file.size()!=3+row*header[1]*header[2])return false;
        width=header[0];height=header[1];frames=header[2];stride=row;
        return true;
    }

    // The destination is the bounded studio surface, not a copy of the movie.
    // Seek over rows that cannot appear on a smaller display.
    template<class Input> bool decode(Input &file,unsigned index,uint8_t *pixels,size_t capacity,
                                      unsigned w,unsigned h,uint8_t peak)const{
        if(index>=frames||!pixels||!w||!h||w>width||h>height||capacity<w*h*3)return false;
        uint8_t row[510];
        for(unsigned y=0;y<h;++y){
            const unsigned line=index*height+y*height/h;
            if(stride>sizeof row||!file.seek(3+line*stride)||file.read(row,stride)!=stride)return false;
            for(unsigned x=0;x<w;++x){
                const unsigned col=x*width/w;
                if(stride==width){
                    const unsigned v=row[col];
                    *pixels++=(v>>5)*peak/7;
                    *pixels++=((v>>2)&7)*peak/7;
                    *pixels++=(v&3)*peak/3;
                }else{
                    const unsigned v=unsigned(row[2*col])<<8|row[2*col+1];
                    *pixels++=(v>>11)*peak/31;
                    *pixels++=((v>>5)&63)*peak/63;
                    *pixels++=(v&31)*peak/31;
                }
            }
        }
        return true;
    }
};
}
