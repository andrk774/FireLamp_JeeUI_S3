#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <type_traits>

// Keep the previous NVS record untouched until a complete new record can be
// loaded. A checksum detects accidental corruption and interrupted byte writes.
// This uses separate namespaces for the panel and the alarm.
namespace lamp_storage {
template<class T> class Journal {
    static_assert(std::is_trivially_copyable<T>::value,"storage needs a plain data record");
    struct Record {
        uint32_t generation;
        uint8_t value[sizeof(T)];
        uint32_t checksum;
    };
    static const char *key(unsigned bank){return bank?"journal1":"journal0";}
    static uint32_t checksum(const Record &r){
        const auto *p=reinterpret_cast<const uint8_t*>(&r);
        uint32_t n=2166136261u;
        for(size_t i=0;i<offsetof(Record,checksum);++i)n=(n^p[i])*16777619u;
        return n;
    }
    unsigned bank=1;
    uint32_t generation=0;
public:
    template<class Memory,class Check>
    bool load(Memory &memory,T &out,Check valid){
        bank=1;generation=0;
        Record records[2]{};
        for(unsigned i=0;i<2;++i){
            auto &r=records[i];
            if(memory.getBytes(key(i),&r,sizeof r)!=sizeof r || checksum(r)!=r.checksum)
                r.generation=0;
        }
        unsigned first=!records[0].generation ||
            (records[1].generation && int32_t(records[1].generation-records[0].generation)>0);
        for(unsigned j=0;j<2;++j){
            const unsigned i=first^j;
            if(!records[i].generation)continue;
            T candidate{};
            std::memcpy(&candidate,records[i].value,sizeof candidate);
            if(!valid(candidate))continue;
            bank=i;generation=records[i].generation;
            out=candidate;
            return true;
        }
        return false;
    }

    template<class Memory>
    bool save(Memory &memory,const T &value){
        Record next{},readback{};
        next.generation=generation==UINT32_MAX?1:generation+1;
        std::memcpy(next.value,&value,sizeof value);
        next.checksum=checksum(next);
        const char *target=key(bank^1);
        if(memory.putBytes(target,&next,sizeof next)!=sizeof next ||
           memory.getBytes(target,&readback,sizeof readback)!=sizeof readback ||
           std::memcmp(&next,&readback,sizeof next))return false;
        bank^=1;
        generation=next.generation;
        return true;
    }
};
}
