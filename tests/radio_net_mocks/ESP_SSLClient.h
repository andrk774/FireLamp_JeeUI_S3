#pragma once
#include "WiFi.h"
namespace bssl {
struct X509List {
    size_t count=0;
    bool append(const char* pem) {
        ++count;
        return std::strstr(pem,"BEGIN CERTIFICATE") && std::strstr(pem,"END CERTIFICATE");
    }
    size_t getCount() const {return count;}
};
}
constexpr int BR_TLS12=0x0303;
struct BSSL_SSLClient : Client {
    Client* tcp=nullptr;
    bool trust=false, timeReady=false, version=false, interrupted=false;
    void setWriteError() {interrupted=true;}
    void setClient(Client* client,bool enable) { assert(enable); tcp=client; }
    void setTrustAnchors(bssl::X509List* anchors) {trust=anchors->getCount()>0;}
    void setX509Time(uint32_t now) {timeReady=now>=1704067200;}
    void setBufferSizes(int,int) {}
    void setHandshakeTimeout(unsigned t) {assert(t>0 && t<=10000);}
    void setTimeout(unsigned t) {assert(t>0 && t<=10000);}
    void setSessionTimeout(unsigned) {}
    bool setSSLVersion(int a,int b) {version=a==BR_TLS12 && b==BR_TLS12;return version;}
    bool connectSSL(const char* host,uint16_t port) {
        assert(trust && timeReady && version && tcp);
        int result=tcp->connect(host,port);
        tcp->available();
        return result && !interrupted;
    }
    bool isSecure() {return fixture::tlsOK;}
    int connect(const char*,uint16_t) override {std::abort();}
    int available() override {return tcp->available();}
    int read(uint8_t* dst,size_t len) override {return tcp->read(dst,len);}
    int connected() override {return tcp->connected();}
    size_t write(const uint8_t* data,size_t n) override {
        assert(isSecure());
        return tcp->write(data,n);
    }
};
