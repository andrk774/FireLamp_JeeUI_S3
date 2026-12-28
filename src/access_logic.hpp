#pragma once
#include <cstdint>
#include <string_view>
namespace owner {
struct Presence {
    uint32_t requested=0;
    bool armed=false;
    void arm(uint32_t now){requested=now;armed=true;}
    bool consume(uint32_t now,uint32_t click){
        const bool ok=armed && click && now-requested<=30000 &&
            click-requested>0 && click-requested<=now-requested;
        armed=false;
        return ok;
    }
};
inline bool readOnly(std::string_view url){
    for(auto page:{"/state","/catalog","/api/gear","/gear.html","/gear.js","/gear-layout.js",
                   "/center.html","/center.js","/lamp.svg","/lamp.webmanifest","/favicon.ico"})
        if(url==page)return true;
    return false;
}
}
