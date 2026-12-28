#pragma once

#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
// Allocation-free HTTP/ICY framing, independent of Arduino and the TCP transport.
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string_view>

namespace radio_net::http {
using View = std::string_view;
constexpr size_t maxUrl = 320;
constexpr size_t maxLine = 1024;
constexpr size_t maxHeaders = 8192;

inline char lower(char c) { return c >= 'A' && c <= 'Z' ? c + ('a'-'A') : c; }
inline bool same(View a, View b) {
    return a.size()==b.size() && std::equal(a.begin(),a.end(),b.begin(),
        [](char x,char y){ return lower(x)==lower(y); });
}
inline View trim(View value) {
    const size_t first = value.find_first_not_of(" \t");
    return first==View::npos ? View{} : value.substr(first,value.find_last_not_of(" \t")-first+1);
}
inline bool number(View s, uint64_t limit, uint64_t& out, unsigned base=10) {
    out=0;
    for (char c:s) {
        unsigned digit = c>='0' && c<='9' ? unsigned(c-'0') :
            lower(c)>='a' && lower(c)<='f' ? unsigned(lower(c)-'a'+10) : 16;
        if (digit>=base || digit>limit || out>(limit-digit)/base) return false;
        out=base*out+digit;
    }
    return !s.empty();
}
template<size_t N> inline bool copy(char (&target)[N], View value) {
    if (value.size()>=N) return false;
    if (!value.empty()) std::memcpy(target,value.data(),value.size());
    target[value.size()]=0;
    return true;
}

// The UI expects UTF-8. Skip malformed sequences and controls and never split
// a multibyte character at the end of a fixed-size title or station field.
template<size_t N> inline void display(char (&target)[N], View text) {
    size_t used=0;
    for (size_t i=0;i<text.size();) {
        const auto c=uint8_t(text[i]);
        if (c<32 || c==127) { ++i; continue; }
        unsigned n = c<128 ? 1 : c<194 ? 0 : c<=223 ? 2 : c<=239 ? 3 : c<=244 ? 4 : 0;
        if (!n || i+n>text.size()) { ++i; continue; }
        bool valid=true;
        for (unsigned j=1;j<n;++j) if ((uint8_t(text[i+j])&192)!=128) valid=false;
        if (n>1) {
            const auto b=uint8_t(text[i+1]);
            if ((c==224 && b<160) || (c==237 && b>=160) ||
                (c==240 && b<144) || (c==244 && b>=144) || (c==194 && b<160)) valid=false;
        }
        if (!valid) { ++i; continue; }
        if (used+n>=N) break;
        std::memcpy(target+used,text.data()+i,n);
        used+=n;
        i+=n;
    }
    target[used]=0;
}

struct Url {
    bool tls=false;
    uint16_t port=0;
    char host[64]{}; // BearSSL client stores the host in a 64-byte buffer.
    char authority[70]{};
    char path[maxUrl+1]{};

    bool parse(View input) {
        if (input.size()>maxUrl) return false;
        for (unsigned char c:input) if (c<=32 || c>=127 || c=='\\') return false;
        input=input.substr(0,input.find('#'));
        tls=same(input.substr(0,8),"https://");
        if (!tls && !same(input.substr(0,7),"http://")) return false;
        input.remove_prefix(tls?8:7);
        View server=input.substr(0,input.find_first_of("/?"));
        if (!copy(authority,server)) return false;
        input.remove_prefix(server.size());
        if (input.empty() || input[0]=='?') {
            path[0]='/';
            if (!input.empty()) std::memcpy(path+1,input.data(),input.size());
            path[input.size()+1]=0;
        } else if (!copy(path,input)) return false;
        size_t colon=server.find(':');
        auto name=server.substr(0,colon);
        if (name.empty() || !copy(host,name)) return false;
        bool numeric=true;
        unsigned label=0;
        char prev=0;
        for (char c:name) {
            if (c=='.') {
                if (!label || prev=='-') return false;
                label=0;
            } else {
                if (c<'0' || c>'9') {
                    numeric=false;
                    if (!(lower(c)>='a' && lower(c)<='z') && !(c=='-' && label)) return false;
                }
                ++label;
            }
            prev=c;
        }
        if (!label || prev=='-') return false;
        if (numeric) {
            // HTTPS requires a DNS name for SNI and hostname verification.
            if (tls) return false;
            for (int i=0;i<4;++i) {
                auto end=name.find('.');
                auto part=name.substr(0,end);
                uint64_t octet;
                if (!number(part,255,octet) || (part.size()>1 && part[0]=='0') ||
                    (i==3)!=(end==View::npos)) return false;
                if (i!=3) name.remove_prefix(end+1);
            }
        }
        port=tls?443:80;
        if (colon!=View::npos) {
            uint64_t p;
            if (!number(server.substr(colon+1),65535,p) || !p) return false;
            port=uint16_t(p);
        }
        return true;
    }

    bool redirect(View location, Url& next) const {
        if (location.empty() || location.size()>maxUrl || location.find('\0')!=View::npos) return false;
        const char* scheme=tls?"https:":"http:";
        char buf[maxUrl+1];
        int length;
        if (location.substr(0,2)=="//") {
            length=std::snprintf(buf,sizeof(buf),"%s%.*s",scheme,int(location.size()),location.data());
        } else if (location.find(':')<location.find_first_of("/?#")) {
            return next.parse(location) && (!tls || next.tls);
        } else {
            View base=View(path).substr(0,View(path).find('?'));
            if (location.front()=='/') base={};
            else if (location.front()!='?') base=base.substr(0,base.rfind('/')+1);
            while (location.substr(0,3)=="../" || location.substr(0,2)=="./") {
                if (location[1]=='.') {
                    if (base.size()>1) base=base.substr(0,base.rfind('/',base.size()-2)+1);
                    location.remove_prefix(3);
                } else location.remove_prefix(2);
            }
            length=std::snprintf(buf,sizeof(buf),"%s//%s%.*s%.*s",scheme,authority,
                int(base.size()),base.empty()?"":base.data(),int(location.size()),location.data());
        }
        return length>0 && size_t(length)<=maxUrl && next.parse(View(buf,length));
    }
};

inline bool audioType(View type) {
    for (auto value:{"audio/mpeg","audio/mp3","audio/x-mp3","audio/x-mpeg","audio/mpeg3",
                    "audio/aac","audio/aacp","audio/x-aac","audio/aac-adts","audio/x-hx-aac-adts",
                    "application/octet-stream","binary/octet-stream"})
        if (same(type,value)) return true;
    return false;
}

struct Headers {
    int status=0;
    uint64_t length=0;
    uint32_t interval=0;
    bool hasLength=false, chunked=false, hasInterval=false;
    char mime[48]{}, station[97]{}, location[maxUrl+1]{};
    size_t bytes=0;

    bool redirect() const {
        return status==301 || status==302 || status==303 || status==307 || status==308;
    }

    // Called once per line, excluding the terminating CRLF.
    bool line(View s) {
        bytes+=s.size()+2;
        if (s.size()>maxLine || bytes>maxHeaders) return false;
        for (unsigned char c:s) if ((c<32 && c!='\t') || c==127) return false;
        if (!status) {
            if (s.substr(0,4)=="ICY ") s.remove_prefix(4);
            else if (s.substr(0,9)=="HTTP/1.0 " || s.substr(0,9)=="HTTP/1.1 ") s.remove_prefix(9);
            else return false;
            uint64_t code;
            if (s.size()<3 || (s.size()>3 && s[3]!=' ') ||
                !number(s.substr(0,3),599,code) || code<100) return false;
            status=int(code);
            return true;
        }
        if (s.empty()) return true;
        auto colon=s.find(':');
        if (!colon || colon==View::npos || s.substr(0,colon).find_first_of(" \t")!=View::npos)
            return false;
        auto key=s.substr(0,colon), v=trim(s.substr(colon+1));
        if (same(key,"location") && redirect()) return !*location && copy(location,v);
        if (status!=200) return true;
        if (same(key,"content-length")) {
            if (hasLength || chunked || !number(v,UINT64_MAX,length)) return false;
            hasLength=true;
        } else if (same(key,"transfer-encoding")) {
            if (hasLength || chunked || !same(v,"chunked")) return false;
            chunked=true;
        } else if (same(key,"content-encoding")) {
            if (!same(v,"identity")) return false;
        } else if (same(key,"content-type")) {
            if (*mime || !copy(mime,trim(v.substr(0,v.find(';'))))) return false;
            for (char& c:mime) c=lower(c);
        } else if (same(key,"icy-name")) {
            display(station,v);
        } else if (same(key,"icy-metaint")) {
            uint64_t size;
            if (hasInterval || !number(v,16u*1024*1024,size)) return false;
            hasInterval=true;
            interval=uint32_t(size);
        }
        return true;
    }
};

struct Body {
    char title[193]{};
    bool done=false;
    const char* error=nullptr;

    void begin(const Headers& h) {
        *this=Body{};
        phase=h.chunked?Size:Raw;
        limited=h.hasLength;
        remaining=h.length;
        interval=audioLeft=h.interval;
        done=limited && !remaining;
    }

    // Feed exactly one wire byte. Strip the transfer coding first. The ICY
    // interval counts audio bytes, independent of chunk and TCP boundaries.
    bool feed(uint8_t b) {
        if (done) return false;
        switch (phase) {
        case Raw: {
            bool audio=icy(b);
            if (limited && --remaining==0) finish();
            return audio;
        }
        case Size:
            if (b=='\r') {
                auto value=View(chunkLine,used);
                if (!number(trim(value.substr(0,value.find(';'))),UINT32_MAX,remaining,16)) invalid();
                else phase=SizeLF;
                used=0;
            } else if (used==sizeof(chunkLine) || b<32 || b==127) invalid();
            else chunkLine[used++]=char(b);
            return false;
        case SizeLF:
            if (b!='\n') invalid();
            else if (!remaining) finish(); // Connection: close, never consume trailers as audio.
            else phase=Data;
            return false;
        case Data:
            if (--remaining==0) phase=EndCR;
            return icy(b);
        case EndCR:
            if (b!='\r') invalid();
            else phase=EndLF;
            return false;
        case EndLF:
            if (b!='\n') invalid();
            else phase=Size;
            return false;
        }
        return false;
    }

    void eof() {
        if (done) return;
        if (phase!=Raw || (limited && remaining)) error="Станция прервала передачу";
        finish();
    }

private:
    enum Phase { Raw, Size, SizeLF, Data, EndCR, EndLF } phase=Raw;
    bool limited=false;
    uint64_t remaining=0;
    uint32_t interval=0, audioLeft=0;
    size_t used=0, metaUsed=0, metaLeft=0;
    char chunkLine[128]{}, meta[512]{};

    void invalid() { error="Неверная разметка потока HTTP"; done=true; }
    void finish() {
        if (metaLeft) error="Неполные данные ICY";
        done=true;
    }
    bool icy(uint8_t b) {
        if (!interval) return true;
        if (audioLeft) { --audioLeft; return true; }
        if (!metaLeft) {
            metaLeft=size_t(b)*16;
            metaUsed=0;
            if (!metaLeft) audioLeft=interval;
            return false;
        }
        // ICY permits 4080 bytes. Keep a bounded prefix and drain all padding.
        if (metaUsed<sizeof(meta)) meta[metaUsed++]=char(b);
        if (!--metaLeft) {
            readTitle();
            audioLeft=interval;
        }
        return false;
    }
    void readTitle() {
        auto v=View(meta,metaUsed);
        v=v.substr(0,v.find('\0'));
        while (!v.empty()) {
            size_t eq=v.find('=');
            if (eq==View::npos) return;
            bool isTitle=same(trim(v.substr(0,eq)),"StreamTitle");
            v=trim(v.substr(eq+1));
            size_t end;
            if (!v.empty() && (v[0]=='\'' || v[0]=='"')) {
                const char quote=v[0];
                v.remove_prefix(1);
                end=0;
                while (end<v.size() && !(v[end]==quote &&
                       (end+1==v.size() || v[end+1]==';'))) ++end;
            } else end=v.find(';');
            if (isTitle) { display(title,trim(v.substr(0,end))); return; }
            size_t next=v.find(';',end);
            if (next==View::npos) return;
            v.remove_prefix(next+1);
        }
    }
};
}
#endif
