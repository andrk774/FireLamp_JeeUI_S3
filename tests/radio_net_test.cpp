// From repo root:
// g++ -std=c++17 -DFIRELAMP_PRO -DLAMP_FEATURE_RADIO -Itests/radio_net_mocks -Isrc src/radio_net.cpp tests/radio_net_test.cpp -o /tmp/radio-test && /tmp/radio-test
#include "radio_http.hpp"
#include "radio_net.hpp"
#include <WiFi.h>
#include <iostream>
#include <vector>

using namespace radio_net;
using std::string;
using namespace std::string_literals;
constexpr auto plain="http://stream.example:8000/radio?feed=1";
constexpr auto secure="https://stream.example:8443/feed";

static bool cancelled() {return fixture::cancelled;}
static string collect(Stream& stream, size_t cap=16) {
    uint8_t buf[16];
    string result;
    for (int steps=0;steps<10000;steps++) {
        int n=stream.read(buf,cap);
        if (n<0) return result;
        assert(size_t(n)<=cap);
        result.append(reinterpret_cast<const char*>(buf),n);
    }
    std::abort();
}

static void urls() {
    http::Url a,b;
    for (auto value:{"","ftp://x","http://a..b/","http://:8000","http://a:0",
                     "http://a:65536","http://a/b\r\nHost: test","http://user@a",
                     "http://a\\name/","http://-name/","http://name-","http://1.2.3",
                     "http://1.2.3.256","http://127.0.00.1","https://192.168.1.9/","http://a:31:2"})
        assert(!a.parse(value));
    assert(!a.parse("http://"+string(64,'a')));
    assert(!a.parse("http://example.org/"+string(302,'d')));
    assert(a.parse("HTTP://example.org?direct#fragment"));
    assert(!a.tls && a.port==80 && string(a.path)=="/?direct");
    assert(a.parse("https://stream.example:8443/a/b/main?name=1"));
    assert(a.tls && a.port==8443);
    assert(!a.redirect(plain,b));
    assert(a.redirect("../next",b) && string(b.path)=="/a/next" && b.port==8443);
    assert(a.redirect("/direct",b) && string(b.path)=="/direct");
    assert(a.redirect("?mode=2",b) && string(b.path)=="/a/b/main?mode=2");
    assert(a.redirect("//other.example/m",b) && b.tls && b.port==443);
    assert(!a.redirect("ftp://invalid/test",b));
    assert(!a.redirect("https://s:secret@host/",b));
    char field[6];
    http::display(field,"ЯЯЯ");
    assert(string(field)=="ЯЯ");
    http::display(field,"a\xED\xA0\x80\1b");
    assert(string(field)=="ab");
}

static void framing() {
    const string header="HTTP/1.1 200 OK\r\nIcy-name: Станция\r\n"
            "Content-type: AUDIO/MPEG; charset=utf-8\r\nTransfer-Encoding: chunked\r\nicy-metaint: 3\r\n\r\n";
    string meta="StreamUrl='';StreamTitle='Один; два';";
    meta.resize(48,'\0');
    string wire="a\0b"s+char(3)+meta+"cde\0f"s;
    string chunked;
    // One-byte chunks deliberately split the title, its size prefix and UTF-8.
    for (char c:wire) chunked+="1;test=x\r\n"s+c+"\r\n";
    chunked+="0\r\nX-Trailer: ignored\r\n\r\nEXTRA";
    for (auto fragment:{1,2,7,63,1536}) {
        fixture::reset(header+chunked);
        fixture::fragment=fragment;
        Stream s;
        assert(s.open(plain,cancelled));
        assert(string(s.mime())=="audio/mpeg" && string(s.station())=="Станция");
        assert(fixture::request.find("Icy-MetaData: 1\r\n")!=string::npos);
        assert(fixture::request.find("GET /radio?feed=1 HTTP/1.1\r\nHost: stream.example:8000\r\n")==0);
        assert(collect(s,1)=="a\0bcdef"s && string(s.title())=="Один; два");
        s.close();
        assert(!*s.title() && !*s.station());
    }
    Stream s;
    const string longMeta="StreamTitle='Song';"+string(4080-19,'\0');
    assert(longMeta.size()==4080);
    fixture::reset("ICY 200 OK\r\nICY-MetaInt: 1\r\n\r\na"s+char(255)+longMeta+"b");
    assert(s.open(plain,nullptr) && collect(s)=="ab" && string(s.title())=="Song");
    fixture::reset("ICY 200 OK\r\nIcy-MetaInt: 1\r\n\r\na\1StreamTitle='X';b\1StreamTitle='';\0c"s);
    assert(s.open(plain,nullptr) && collect(s)=="abc" && !*s.title());
    fixture::reset("HTTP/1.0 200 OK\nContent-Length: 4\nContent-Type: audio/aacp\n\nABCDignored");
    assert(s.open("http://192.168.1.9/s",nullptr) && collect(s)=="ABCD");
    assert(string(s.mime())=="audio/aacp");
}

static void errors() {
    Stream s;
    for (auto bad:{"Content-Length: 2\r\nTransfer-Encoding: chunked","Content-Type: text/html",
                   "Content-Type: audio/x-mpegurl","Content-Encoding: gzip","Icy-MetaInt: -2",
                   "Icy-MetaInt: 16777217","Content-Length: 18446744073709551616",
                   "Content-Length: 0","Transfer-Encoding: gzip, chunked","Bad Header: x"}) {
        fixture::reset("HTTP/1.1 200 OK\r\n"s+bad+"\r\n\r\n");
        assert(!s.open(plain,nullptr) && *s.error());
    }
    fixture::reset("HTTP/1.1 200 OK\r\nHeader: "+string(1024,'X')+"\r\n\r\n");
    assert(!s.open(plain,nullptr));
    string large="HTTP/1.1 200 OK\r\n";
    for (int i=0;i<12;++i) large+="X: "+string(900,'Z')+"\r\n";
    fixture::reset(large+"\r\n");
    assert(!s.open(plain,nullptr));
    for (auto chunk:{"XYZ\r\n","100000000\r\n","\r\n","1\r\nA\n","1\r","2\r\na"}) {
        fixture::reset("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n"s+chunk);
        assert(s.open(plain,nullptr));
        collect(s);
        assert(*s.error());
    }
    fixture::reset("HTTP/1.1 200 OK\r\nIcy-MetaInt: 1\r\n\r\nX\1cut");
    assert(s.open(plain,nullptr) && collect(s)=="X" && string(s.error()).find("ICY")!=string::npos);
    fixture::reset("HTTP/1.1 404 Not Found\r\n\r\n");
    assert(!s.open("http://example.org/r?token=private",nullptr));
    assert(string(s.error()).find("private")==string::npos);

    fixture::reset("HTTP/1.1 200 OK\r\n");
    fixture::waiting=true;
    assert(!s.open(plain,nullptr) && fixture::clockMs>=8000);
    fixture::reset("ICY 200 OK\r\n\r\n");
    fixture::waiting=true;
    uint8_t tmp[4];
    assert(s.open(plain,cancelled) && s.read(tmp,4)==0);
    fixture::clockMs+=10001;
    assert(s.read(tmp,4)==-1 && *s.error());
    fixture::reset("ICY 200 OK\r\n\r\nbytes");
    fixture::cancelled=true;
    assert(!s.open(plain,cancelled) && !fixture::calls);
    fixture::cancelled=false;
    assert(s.open(plain,cancelled));
    fixture::cancelled=true;
    assert(s.read(tmp,4)==-1 && *s.error());
}

static void redirects() {
    Stream s;
    string redirect="HTTP/1.1 302 Found\r\nLocation: ";
    fixture::reset(redirect+secure+"\r\n\r\nignored");
    fixture::replies.push_back("HTTP/1.1 307 redirect\r\nLocation: /live\r\n\r\n");
    fixture::replies.push_back("HTTP/1.1 200 OK\r\nContent-Type: audio/aac\r\n\r\nbytes");
    assert(s.open(plain,nullptr) && fixture::calls==3 && collect(s)=="bytes");
    assert(fixture::request.find("GET /live ")==0);
    fixture::reset(redirect+plain+"\r\n\r\n");
    assert(!s.open(secure,nullptr) && fixture::calls==1);
    fixture::reset(redirect+"http://192.168.1.9/private\r\n\r\n");
    assert(!s.open(plain,nullptr) && fixture::calls==1);
    fixture::reset();
    fixture::replies.assign(5,redirect+"/loop\r\n\r\n");
    assert(!s.open(plain,nullptr) && fixture::calls==5);
    fixture::reset("HTTP/1.1 200 OK\r\n\r\n");
    fixture::tlsOK=false;
    assert(!s.open(secure,nullptr) && fixture::request.empty());
    fixture::reset("HTTP/1.1 200 OK\r\n\r\n");
    assert(!s.open(secure,[]{return fixture::calls>0;}) && fixture::request.empty());
    fixture::online=false;
    assert(!s.open(plain,nullptr));
}

static void catalogBoundaries() {
    // Each answer is consumed by the mock resolver. No DNS or socket calls.
    using Address=std::array<unsigned,4>;
    const Address remote{8,64,42,7};
    const string success="HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\n\r\nbytes";
    const string redirect="HTTP/1.1 302 Found\r\nLocation: /other\r\n\r\n";
    Stream stream;
    for (auto bad:std::vector<Address>{
            {0,0,0,0},{10,1,2,3},{100,64,1,1},{100,127,2,3},{127,0,0,1},
            {169,254,169,254},{172,16,9,8},{172,31,1,8},{192,168,1,2},{192,0,0,8},
            {192,0,2,7},{192,88,99,7},{198,18,9,8},{198,19,9,8},{198,51,100,2},
            {203,0,113,2},{224,7,8,9},{255,255,255,255}}) {
        for (const char* url:{plain,secure}) {
            fixture::reset(success);
            fixture::answers={bad};
            assert(!stream.open(url,nullptr,true) && fixture::calls==0);
            fixture::reset(redirect);
            fixture::replies.push_back(success);
            fixture::answers={remote,bad};
            assert(!stream.open(url,nullptr,true) && fixture::calls==1);
        }
    }
    fixture::reset(success);
    fixture::device={8,64,42,1};
    fixture::answers={remote};
    assert(!stream.open(plain,nullptr,true) && !fixture::calls);
    fixture::reset(redirect);
    fixture::answers={remote,{8,64,43,8}};
    fixture::replies.push_back(success);
    assert(stream.open(secure,nullptr,true) && fixture::calls==2 && collect(stream)=="bytes");
    // A manually configured station can remain on one's LAN but cannot
    // redirect to another local server.
    fixture::reset(redirect);
    fixture::replies.push_back(success);
    fixture::answers={{192,168,4,7},{192,168,4,7}};
    assert(stream.open(plain,nullptr,false) && fixture::calls==2 && collect(stream)=="bytes");
    fixture::reset(redirect);
    fixture::answers={{192,168,4,7},{192,168,4,8}};
    assert(!stream.open(plain,nullptr,false) && fixture::calls==1);
}

int main() {
    urls(); framing(); errors(); redirects(); catalogBoundaries();
    std::cout<<"Radio stream fixtures OK (simulated transport, no network)"<<std::endl;
}
