#pragma once
#include "access_logic.hpp"
#include "gear_logic.hpp"
#include <Preferences.h>
#include <ESPAsyncWebServer.h>
#include <WebAuthentication.h>
#include <mutex>

namespace owner {
inline std::mutex lock;
inline Presence presence;
inline String verifier;
inline bool unavailable=true;
inline constexpr char realm[]="FireLamp";
inline constexpr char account[]="owner";

inline bool authorize(AsyncWebServerRequest* r){
    std::lock_guard<std::mutex> guard(lock);
    return !unavailable && (!verifier.length() ||
      (r->authType()==AsyncAuthType::AUTH_DIGEST && r->authenticate(account,verifier.c_str(),realm,true)));
}
// First in the handler chain so a denied request never reaches an upload callback.
class Guard final: public AsyncWebHandler {
    bool canHandle(AsyncWebServerRequest* r)const override{
        return !authorize(r) || (gear::childLocked.load() &&
          (r->method()!=HTTP_GET || !readOnly(r->url().c_str())));
    }
    void handleRequest(AsyncWebServerRequest* r)override{
        if(!authorize(r))r->requestAuthentication(realm,true);
        else r->send(423);
    }
};
inline void begin(){
    Preferences p;
    if(p.begin("fl-owner",false)){
        const bool exists=p.isKey("digest");
        if(exists) verifier=p.getString("digest","");
        unavailable=exists && verifier.length()!=32;
    }
    embui.server.addHandler(new Guard);
}
inline void poll(){
    static bool was=false;
    const bool now=gear::childLocked.load();
    if(now&&!was)embui.ws.closeAll();
    was=now;
    if(presence.armed && millis()-presence.requested>30000)presence.armed=false;
}
inline bool replace(const char *key,bool remove){
    if(!presence.consume(millis(),gear::clickMs.load())||gear::childLocked.load())return false;
    if(!remove && (!key||strlen(key)<12||strlen(key)>80))return false;
    String next=remove?String():generateDigestHash(account,key,realm);
    if(!remove&&next.length()!=32)return false;
    {
        std::lock_guard<std::mutex> guard(lock);
        Preferences p;
        if(!p.begin("fl-owner",false))return false;
        if(remove){
            if(p.isKey("digest")&&!p.remove("digest"))return false;
        }else if(p.putString("digest",next)!=32)return false;
        verifier=std::move(next);
        unavailable=false;
    }
    embui.ws.closeAll();
    return true;
}
}
