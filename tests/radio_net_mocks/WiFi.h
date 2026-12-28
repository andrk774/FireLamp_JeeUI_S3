#pragma once
// Pure in-memory test double. No DNS, sockets or audio resources.
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdint>
#include <cstring>
#include <deque>
#include <string>

namespace fixture {
inline std::deque<std::string> replies;
inline std::deque<std::array<unsigned,4>> answers;
inline std::array<unsigned,4> device{192,168,1,8};
inline std::string request;
inline uint32_t clockMs=0;
inline bool online=true, waiting=false, cancelled=false, tlsOK=true;
inline int calls=0;
inline size_t fragment=1536;

inline void reset(std::string reply={}) {
    replies={std::move(reply)};
    answers.clear();
    device={192,168,1,8};
    request.clear();
    clockMs=0;
    online=tlsOK=true;
    waiting=cancelled=false;
    calls=0;
    fragment=1536;
}
}

inline uint32_t millis() { return fixture::clockMs; }
inline void delay(unsigned ms) { fixture::clockMs+=ms; }
enum IPType { IPv4 };
struct IPAddress {
    std::array<unsigned,4> bytes{};
    IPType type() const {return IPv4;}
    unsigned operator[](int n) const { return bytes[n]; }
    bool operator!=(const IPAddress& other) const {return bytes!=other.bytes;}
};
struct Wireless {
    IPAddress localIP() const {return {fixture::device};}
    IPAddress subnetMask() const {return {{255,255,255,0}};}
    bool isConnected() const {return fixture::online;}
    bool hostByName(const std::string& host, IPAddress& ip) const {
        if (!fixture::answers.empty()) {
            ip.bytes=fixture::answers.front();
            fixture::answers.pop_front();
            return true;
        }
        ip.bytes = host=="192.168.1.9" ? std::array<unsigned,4>{192,168,1,9} :
                   std::array<unsigned,4>{192,0,2,8};
        return host!="unresolved.example";
    }
};
inline Wireless WiFi;

struct Client {
    virtual ~Client()=default;
    virtual int available()=0;
    virtual int read(uint8_t*,size_t)=0;
    virtual size_t write(const uint8_t*,size_t)=0;
    virtual int connected()=0;
    virtual int connect(const char*, uint16_t)=0;
};

struct WiFiClient : Client {
    std::string bytes;
    size_t pos=0;
    int connect(const char*,uint16_t) override {std::abort();}
    int connect(IPAddress,uint16_t,int32_t timeout) {
        assert(timeout>0 && !fixture::replies.empty());
        ++fixture::calls;
        bytes=fixture::replies.front();
        fixture::replies.pop_front();
        pos=0;
        return 1;
    }
    int available() override {return int(std::min(fixture::fragment,bytes.size()-pos));}
    int read(uint8_t* out,size_t len) override {
        assert(len && len<=size_t(available()));
        std::memcpy(out,bytes.data()+pos,len);
        pos+=len;
        return int(len);
    }
    size_t write(const uint8_t* data,size_t n) override {
        fixture::request.assign(reinterpret_cast<const char*>(data),n);
        return n;
    }
    int connected() override {return available() || fixture::waiting;}
    void stop() {bytes.clear();pos=0;}
};
