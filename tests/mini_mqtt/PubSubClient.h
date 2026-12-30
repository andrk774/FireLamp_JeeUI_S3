#pragma once
#include <cassert>
#include <map>
#include <string>
#include <vector>
using String = std::string;
static uint32_t clockMs;
inline uint32_t millis() { return clockMs; }
struct WiFiClient {
    void setTimeout(unsigned) {}
    void stop() { connected = false; }
    bool connected = false;
};
struct Network {
    bool up = true;
    bool isConnected() { return up; }
    void macAddress(uint8_t *a) { for (int i=0;i<6;i++) a[i]=0xA0+i; }
    Network localIP() { return *this; }
    String toString() { return "192.0.2.1"; }
} WiFi;
struct PubSubClient {
    WiFiClient &net;
    unsigned attempts = 0;
    unsigned size = 0;
    bool fail = false;
    std::map<String,String> messages;
    std::vector<String> subscriptions;
    void (*cb)(char*,uint8_t*,unsigned) = nullptr;
    PubSubClient(WiFiClient &c):net(c){}
    void setServer(const char*,uint16_t) {}
    void setCallback(decltype(cb) f) { cb=f; }
    void setSocketTimeout(unsigned) {}
    bool setBufferSize(unsigned n) { size=n; return true; }
    bool connected() { return net.connected; }
    bool connect(const char*,const char*,const char*,const char* topic,int qos,bool retained,const char* value) {
        assert(String(topic)=="firelamp/A0A1A2A3A4A5/available" && qos==1 && retained && String(value)=="offline");
        ++attempts;
        net.connected=!fail;
        return net.connected;
    }
    bool publish(const char *topic,const char* value,bool retained) {
        assert(connected() && retained && strlen(topic)+strlen(value)+7<=size);
        messages[topic]=value;
        return true;
    }
    bool subscribe(const char *topic) { subscriptions.push_back(topic); return true; }
    bool loop() { return connected(); }
    void disconnect() { net.stop(); }
    void send(String topic,String payload) {
        assert(cb);
        cb(topic.data(),reinterpret_cast<uint8_t*>(payload.data()),payload.size());
    }
};
