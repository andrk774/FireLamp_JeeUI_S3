#pragma once
#include "extensions.h"

namespace field {
// VL53L1X, 16-bit register addresses and big-endian values. Only a confirmed
// device on the control bus is configured. Keep board-specific pad settings.
struct Ranger {
    Hand hand;
    bool active=false,calibrating=false;
    uint32_t last=0;
    int millimeters=-1;
    uint8_t status=255;
    int sample=-1;

    template<class Bus> bool stop(Bus &bus){
        bool ok=!active||bus.set(0x0087,0);
        *this=Ranger{};
        return ok;
    }

    template<class Bus> bool start(Bus &bus,uint32_t now){
        if(active)return false;
        uint8_t id[2],boot=0,osc[2];
        if(!bus.get(0x010f,id,2)||id[0]!=0xea||id[1]!=0xcc||
           !bus.get(0x00e5,&boot,1)||!(boot&1)||!bus.get(0x00de,osc,2))return false;
        const unsigned calibration=((unsigned(osc[0])<<8)|osc[1])&1023;
        if(!calibration || !bus.set(0x0087,0))return false;
        // Interrupt on a new sample, normal polarity. Use the long-distance
        // timing bank with a 50 ms measurement and a nominal 90 ms interval.
        const uint8_t interrupt[]={
            0,0,0x01,0x02,0,0x02,0x08,0,0x08,0x10,0x01,0x01,0,0,0,0,0xff,
            0,0x0f,0,0,0,0,0,0x20
        }; // 0x2e..0x46
        const uint8_t phase[]={
            0x0b,0,0,0x02,0x0a,0x21,0,0,0x05,0,0,0,0,0xc8,0,0,0x38,0xff
        }; // 0x47..0x58
        const uint8_t timing[]={
            0x01,0,0x08,0,0,0,0xad,0x0f,0,0xc6,0x0d,0x01,0x68,0,0x80,0x08,0xb8,0,0
        }; // 0x59..0x6b
        const uint32_t period=(calibration*90U*1075U+500)/1000;
        const uint8_t cycle[]={uint8_t(period>>24),uint8_t(period>>16),uint8_t(period>>8),uint8_t(period)};
        const uint8_t roi[]={
            0,0,0,0,0,0,0,0x01,0x0f,0x0d,0x0e,0x0e,0,0,0x02,0xc7,
            0xff,0x9b,0,0,0,0x01,0x01
        }; // 0x70..0x86. Full 16x16 receiver array, centred on SPAD 199.
        static_assert(sizeof(interrupt)==0x47-0x2e && sizeof(phase)==0x59-0x47);
        static_assert(sizeof(timing)==0x6c-0x59 && sizeof(roi)==0x87-0x70);
        if(!bus.put(0x002e,interrupt,sizeof(interrupt))||!bus.put(0x0047,phase,sizeof(phase))||
           !bus.put(0x0059,timing,sizeof(timing))||!bus.put(0x006c,cycle,sizeof(cycle))||
           !bus.put(0x0070,roi,sizeof(roi)))return false;
        if(!bus.set(0x0087,0x40)){
            bus.set(0x0087,0);
            return false;
        }
        active=calibrating=true;last=now;
        return true;
    }

    // Return -1 on bus failure, +1 for a gesture, 0 otherwise.
    template<class Bus> int poll(Bus &bus,uint32_t now){
        if(!active)return 0;
        uint8_t ready=0;
        if(!bus.get(0x0031,&ready,1)||now-last>650){
            stop(bus);return -1;
        }
        if(!(ready&1))return 0;
        uint8_t packet[15];
        if(!bus.get(0x0089,packet,sizeof(packet))||!bus.set(0x0086,1)){
            stop(bus);return -1;
        }
        if(!calibrating&&sample==packet[2])return 0; // stale stream counter
        last=now;
        if(calibrating){
            // Discard startup range and restore the normal VHV loop.
            if(!bus.set(0x0087,0)||!bus.set(0x0008,9)||!bus.set(0x000b,0)||
               !bus.set(0x0087,0x40)){stop(bus);return -1;}
            calibrating=false;
            return 0;
        }
        sample=packet[2];
        status=packet[0]&31;
        millimeters=status==9?int(packet[13])*256+packet[14]:-1;
        return hand.feed(millimeters,now)?1:0;
    }
};
}
