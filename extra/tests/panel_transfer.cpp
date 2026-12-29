#include "../../src/panel_transfer.hpp"
#include <cassert>
#include <string>
#include <iostream>

struct Fake {
    panel::Index saved{};
    std::string data;
    unsigned writing=0;
    bool badFlash=false, badNvs=false;
    bool prepare(unsigned n){return n!=saved.slot;}
    bool create(unsigned n,unsigned){writing=n;data.clear();return true;}
    bool append(const uint8_t *bytes,size_t n){
        if(badFlash)return false;
        data.append(reinterpret_cast<const char *>(bytes),n);
        return true;
    }
    void close(){}
    bool valid(const panel::Index &idx,unsigned i){
        auto e=idx.entries[i];
        return idx.slot==writing&&data.size()==e.size&&e.checksum==
            panel::check(2166136261u,reinterpret_cast<const uint8_t*>(data.data()),data.size());
    }
    bool select(const panel::Index &index){
        if(badNvs)return false;
        saved=index;return true;
    }
};

int main(){
    const uint8_t bytes[]={0,1,255};
    const auto hash=panel::check(2166136261u,bytes,sizeof bytes);
    Fake disk;
    disk.saved.slot=1;
    for(unsigned stop=0; stop<=panel::count; ++stop){
        panel::Transfer<Fake> t(disk);
        assert(!t.chunk(0,0,"00") && !t.commit());
        assert(t.start(1,11) && !t.begin(1,100,0) && !t.begin(0,0,0));
        for(unsigned i=0;i<stop;++i){
            assert(!t.commit() && t.begin(i,3,hash));
            assert(!t.chunk(i,0,"0") && !t.chunk(i,0,"x0"));
            assert(!t.chunk(i,1,"01") && t.chunk(i,0,"00"));
            assert(!t.chunk(i,0,"00") && !t.chunk(i,1,"000000"));
            assert(t.chunk(i,1,"01ff"));
        }
        assert(disk.saved.slot==1);
        if(stop<panel::count)assert(!t.commit());
        else{
            disk.badNvs=true;
            assert(!t.commit() && disk.saved.slot==1);
            disk.badNvs=false;
            assert(t.commit() && disk.saved.slot==2 && !t.start(1,11) && !t.reset());
        }
    }
    panel::Transfer<Fake> t(disk);
    assert(t.start(2,11) && t.begin(0,1,0) && !t.chunk(0,0,"00"));
    assert(!t.active() && disk.saved.slot==2);
    disk.badFlash=true;
    assert(t.start(2,11) && t.begin(0,1,0) && !t.chunk(0,0,"00"));
    assert(!t.active() && disk.saved.slot==2 && t.reset() && disk.saved.slot==0);
    std::cout<<"Panel transfer: "<<panel::count<<" files, interrupts at every boundary, write, checksum and NVS failures OK\n";
}
