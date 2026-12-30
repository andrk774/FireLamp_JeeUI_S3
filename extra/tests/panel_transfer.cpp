#include "../../src/panel_transfer.hpp"
#include <cassert>
#include <string>
#include <iostream>
#include <array>
#include <map>
#include <vector>
#include "../../src/settings_journal.hpp"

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

// Persist only flash and NVS bytes across simulated power cuts. Reconstruct a
// new selector each time instead of trusting an in-memory copy of the index.
struct Disk {
    using Selector=lamp_storage::Journal<panel::Index>;
    using Files=std::array<std::string,panel::count>;
    std::array<Files,2> files{};
    std::map<std::string,std::vector<uint8_t>> nvs;
    unsigned slot=0,current=0;
    Selector selector;
    size_t putBytes(const char *name,const void *data,size_t n){
        const auto *bytes=static_cast<const uint8_t*>(data);
        nvs[name].assign(bytes,bytes+n);
        return n;
    }
    size_t getBytes(const char *name,void *data,size_t n){
        auto it=nvs.find(name);
        if(it==nvs.end()||it->second.size()!=n)return 0;
        std::memcpy(data,it->second.data(),n);
        return n;
    }
    bool valid(const panel::Index &i,unsigned f){
        const auto &bytes=files.at(i.slot-1)[f];
        const auto &entry=i.entries[f];
        return bytes.size()==entry.size && entry.checksum==panel::check(
            2166136261u,reinterpret_cast<const uint8_t*>(bytes.data()),bytes.size());
    }
    unsigned reboot(){
        Selector fresh;
        panel::Index selected;
        bool ok=fresh.load(*this,selected,[&](const panel::Index &i){
            if(i.slot==0)return !i.revision;
            if(i.slot>2||i.revision!=12)return false;
            for(unsigned f=0;f<panel::count;++f)if(!valid(i,f))return false;
            return true;
        });
        assert(ok);
        return selected.slot;
    }
    bool prepare(unsigned n){slot=n;return n!=reboot();}
    bool create(unsigned n,unsigned i){current=i;files.at(n-1)[i].clear();return n==slot;}
    bool append(const uint8_t *data,size_t n){
        files.at(slot-1)[current].append(reinterpret_cast<const char*>(data),n);
        return true;
    }
    void close(){}
    bool select(const panel::Index &value){return selector.save(*this,value);}
};

static void powerCuts(){
    Disk disk;
    panel::Index old;
    old.slot=1;old.revision=12;
    const uint8_t prior[]={0x42},next[]={0x33,0x44,0x55};
    const auto hash=panel::check(2166136261u,next,sizeof next);
    for(unsigned i=0;i<panel::count;++i){
        disk.files[0][i]="B";
        old.entries[i]={1,panel::check(2166136261u,prior,sizeof prior)};
    }
    assert(disk.select(old)&&disk.reboot()==1);
    panel::Transfer<Disk> transfer(disk);
    assert(transfer.start(1,12)&&disk.reboot()==1);
    for(unsigned i=0;i<panel::count;++i){
        assert(transfer.begin(i,3,hash)&&disk.reboot()==1);
        assert(transfer.chunk(i,0,"33")&&disk.reboot()==1);
        assert(transfer.chunk(i,1,"44")&&disk.reboot()==1);
        assert(transfer.chunk(i,2,"55")&&disk.reboot()==1);
    }
    assert(transfer.commit()&&disk.reboot()==2);
    auto &record=disk.nvs.at("journal1");
    const auto complete=record;
    for(size_t cut=0;cut<=complete.size();++cut){
        record.assign(complete.begin(),complete.begin()+cut);
        assert(disk.reboot()==(cut==complete.size()?2:1));
    }
    for(size_t i=0;i<record.size();++i){
        record[i]^=1;
        assert(disk.reboot()==1);
        record[i]^=1;
    }
    // Even a valid selector cannot promote damaged content at boot.
    disk.files[1].back().pop_back();assert(disk.reboot()==1);
    disk.files[1].back()+='U';assert(disk.reboot()==2);
    assert(disk.select(panel::Index{})&&disk.reboot()==0);
    std::cout<<"Recovery after each file phase, "<<complete.size()
             <<" selector byte cuts and single-byte corruptions OK\n";
}

static void resumeFiles(){
    Disk disk;
    assert(disk.select(panel::Index{}));
    const uint8_t bytes[]={0x42,0x43};
    const auto hash=panel::check(2166136261u,bytes,sizeof bytes);
    {
        panel::Transfer<Disk> upload(disk);
        assert(upload.start(0,12));
        for(unsigned i=0;i<4;i++){
            assert(upload.begin(i,2,hash));
            assert(upload.chunk(i,0,i==3?"42":"4243"));
        }
        upload.abort();
    }
    disk.files[0][1]="XX";  // same length, corrupt
    panel::Transfer<Disk> retry(disk);
    assert(retry.start(0,12));
    bool reused=false;
    assert(!retry.begin(1,2,hash,&reused));
    for(unsigned i=0;i<panel::count;i++){
        assert(retry.begin(i,2,hash,&reused));
        assert(reused==(i==0||i==2));
        if(reused)assert(!retry.chunk(i,0,"4243"));
        else assert(retry.chunk(i,0,"4243"));
        assert(disk.reboot()==0);
    }
    retry.abort();
    // A legacy client must still receive a normal write request.
    assert(retry.start(0,12)&&retry.begin(0,2,hash)&&retry.chunk(0,0,"4243"));
    retry.abort();
    assert(retry.start(0,12));
    for(unsigned i=0;i<panel::count;i++)assert(retry.begin(i,2,hash,&reused)&&reused);
    assert(retry.commit()&&disk.reboot()==1);
    std::cout<<"Resume skips verified files only, keeps old client support and atomic activation OK\n";
}

int main(){
    resumeFiles();
    powerCuts();
    const uint8_t bytes[]={0,1,255};
    const auto hash=panel::check(2166136261u,bytes,sizeof bytes);
    Fake disk;
    disk.saved.slot=1;
    for(unsigned stop=0; stop<=panel::count; ++stop){
        panel::Transfer<Fake> t(disk);
        assert(!t.chunk(0,0,"00") && !t.commit());
        assert(t.start(1,12) && !t.begin(1,100,0) && !t.begin(0,0,0));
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
            assert(t.commit() && disk.saved.slot==2 && !t.start(1,12) && !t.reset());
        }
    }
    panel::Transfer<Fake> t(disk);
    assert(t.start(2,12) && t.begin(0,1,0) && !t.chunk(0,0,"00"));
    assert(!t.active() && disk.saved.slot==2);
    disk.badFlash=true;
    assert(t.start(2,12) && t.begin(0,1,0) && !t.chunk(0,0,"00"));
    assert(!t.active() && disk.saved.slot==2 && t.reset() && disk.saved.slot==0);
    std::cout<<"Panel transfer: "<<panel::count<<" files, interrupts at every boundary, write, checksum and NVS failures OK\n";
}
