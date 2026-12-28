#pragma once
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
#include "radio_logic.hpp"
#include "radio_http.hpp"
#include <ArduinoJson.h>
namespace radio_fw {
using View=std::string_view;
inline bool readUuid(JsonVariantConst value,char (&out)[37]){
    out[0]=0;
    if(value.isUnbound())return true;
    if(!value.is<const char*>())return false;
    const auto raw=value.as<JsonString>();
    if(!raw.size())return true;
    if(raw.size()!=36)return false;
    bool nonzero=false;
    for(unsigned i=0;i<36;i++){
        char c=radio_net::http::lower(raw.c_str()[i]);
        if(i==8||i==13||i==18||i==23){
            if(c!='-')return false;
        }else{
            if(!(c>='0'&&c<='9')&&!(c>='a'&&c<='f'))return false;
            if(c!='0')nonzero=true;
        }
        out[i]=c;
    }
    out[36]=0;
    return nonzero;
}
inline bool readStation(JsonObjectConst j,Station& st){
    if(!j["name"].is<const char*>()||!j["url"].is<const char*>()||
        (!j["favorite"].isNull()&&!j["favorite"].is<bool>()))return false;
    auto name=j["name"].as<JsonString>(),url=j["url"].as<JsonString>();
    View text(name.c_str(),name.size()),link(url.c_str(),url.size());
    text=radio_net::http::trim(text);
    radio_net::http::Url parsed;
    if(text.empty()||text.size()>=sizeof(st.name)||link.find('#')!=View::npos||
       !parsed.parse(link)||!radio_net::http::copy(st.url,link))return false;
    radio_net::http::display(st.name,text);
    if(View(st.name)!=text)return false;
    st.favorite=j["favorite"]|false;
    return readUuid(j["uuid"],st.uuid);
}
inline bool readTune(JsonObjectConst j,Station& st){
    return readStation(j["station"].as<JsonObjectConst>(),st)&&st.uuid[0];
}
inline void dumpStation(const Station& st,JsonObject obj){
    obj["name"]=st.name;obj["url"]=st.url;
    obj["favorite"]=st.favorite;
    if(st.uuid[0])obj["uuid"]=st.uuid;
}
inline void dumpSelection(const Selection& selection,JsonDocument& d){
    d["index"]=selection.index;
    if(selection.transient())dumpStation(selection.preview,d["preview"].to<JsonObject>());
}
inline bool readList(JsonVariantConst array,Directory& d){
    if(!array.is<JsonArrayConst>()||array.size()>capacity)return false;
    d.count=0;
    for(auto item:array.as<JsonArrayConst>()){
        Station& st=d.list[d.count];
        if(!readStation(item.as<JsonObjectConst>(),st)||d.locate(st.url)>=0)return false;
        d.count++;
    }
    return true;
}
inline bool readOptions(JsonObjectConst j,Directory& d){
    Options o=d.cfg;
    auto number=[&](const char* key,int& n){
        if(!j[key].is<int>())return j[key].isUnbound();
        n=j[key].as<int>();return true;
    };
    auto flag=[&](const char* key,bool& b){
        if(!j[key].is<bool>())return j[key].isUnbound();
        b=j[key].as<bool>();return true;
    };
    if(!j["time"].isUnbound()){
        if(!j["time"].is<const char*>()||j["time"].as<JsonString>().size()!=5)return false;
        o.minute=parseTime(j["time"]);
    }
    if(!number("bclk",o.bclk)||!number("lrck",o.lrck)||!number("dout",o.dout)||
       !number("volume",o.volume)||!number("bass",o.bass)||!number("mid",o.mid)||
       !number("treble",o.treble)||!number("alarmIndex",o.alarmIndex)||
       !flag("light",o.light)||!flag("alarm",o.alarm)||!o.valid(d.count))return false;
    d.cfg=o;return true;
}
inline void dumpConfig(const Directory& d,JsonDocument& j){
    const Options& o=d.cfg;
    j["bclk"]=o.bclk;j["lrck"]=o.lrck;j["dout"]=o.dout;
    j["volume"]=o.volume;j["bass"]=o.bass;j["mid"]=o.mid;j["treble"]=o.treble;
    j["light"]=o.light;j["alarm"]=o.alarm;j["alarmIndex"]=o.alarmIndex;
    char t[16];
    snprintf(t,sizeof(t),"%02d:%02d",o.minute/60,o.minute%60);
    j["time"]=t;
    auto list=j["stations"].to<JsonArray>();
    for(int i=0;i<d.count;i++)dumpStation(d.list[i],list.add<JsonObject>());
}
}
#endif
