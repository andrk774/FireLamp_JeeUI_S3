#ifdef FIRELAMP_PRO
#include "health.hpp"
#include <timeProcessor.h>
#include <esp_random.h>
#include <lwip/sockets.h>
#include <lwip/netdb.h>

namespace {
// DNS and UDP may block. The task only produces a candidate, never sets a clock
// or touches I2C. Access to "result" is handed off by the atomic task phase.
enum Phase : unsigned { idle, querying, complete };
std::atomic<unsigned> phase{idle};
std::atomic<bool> requested{false};
lamp_time::Consensus result;
int64_t started=0;
int64_t monoMs(){return esp_timer_get_time()/1000;}

bool probe(const char *host,lamp_time::Consensus &samples){
    addrinfo hints{},*addresses=nullptr;
    hints.ai_family=AF_INET;
    hints.ai_socktype=SOCK_DGRAM;
    if(getaddrinfo(host,nullptr,&hints,&addresses)!=0 || !addresses)return false;
    sockaddr_in peer=*reinterpret_cast<sockaddr_in*>(addresses->ai_addr);
    freeaddrinfo(addresses);
    const uint32_t ip=peer.sin_addr.s_addr;
    if(!ip||ip==INADDR_BROADCAST)return false;
    for(unsigned i=0;i<samples.count;++i)if(samples.peers[i]==ip)return false;
    peer.sin_port=htons(123);
    const int fd=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);
    if(fd<0)return false;
    timeval timeout{1,0};
    uint8_t packet[48]{},response[96]{};
    packet[0]=0x23; // NTPv4, client
    esp_fill_random(packet+40,8);
    int64_t estimate=0;
    bool ok=false;
    if(setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&timeout,sizeof timeout)==0&&
       connect(fd,reinterpret_cast<sockaddr*>(&peer),sizeof peer)==0){
        const int64_t start=monoMs();
        if(send(fd,packet,sizeof packet,0)==sizeof packet){
            const int received=recv(fd,response,sizeof response,0);
            ok=received>0&&lamp_time::reply(response,received,packet+40,start,monoMs(),estimate);
        }
    }
    close(fd);
    return ok&&samples.add(ip,estimate);
}

void sample(void*){
    auto &clock=TimeProcessor::getInstance();
    result={};
    bool defaults=true;
    for(unsigned i=0;i<3 && WiFi.isConnected();++i){
        String host=i<SNTP_MAX_SERVERS?clock.getserver(i):String();
        if(!i)defaults=host.isEmpty()||host=="0.0.0.0"||host=="pool.ntp.org";
        // Don't send private deployments' time queries to extra public peers.
        if(host.isEmpty()||host=="0.0.0.0"){
            if(!defaults)continue;
            host=i==0?"pool.ntp.org":i==1?"1.pool.ntp.org":"2.pool.ntp.org";
        }
        probe(host.c_str(),result);
    }
    phase.store(complete);
    vTaskDelete(nullptr);
}
}

// ESP-IDF makes this function weak specifically so an application can veto a
// proposed correction before settimeofday. A notification callback is too late.
extern "C" void sntp_sync_time(struct timeval *){
    requested=true;
}

void health::clockPoll(bool online){
    static bool connected=false;
    static int64_t next=0,rtcDeadline=0;
    const int64_t now=monoMs();
    if(!rtcDeadline)rtcDeadline=now+8000;
    if(!online){
        connected=false;
        if(phase.load()==complete)phase=idle;
        return;
    }
    if(!connected){connected=true;next=now;}
    if(phase.load()==querying)return;
    if(rtcCheck.load()==lamp_time::Rtc::sampling&&now<rtcDeadline)return;
    if(phase.load()==complete){
        int64_t base=0;
        unsigned votes=now-started<=30000?result.decide(base):0;
        ntpReplies=result.count;
        ntpVotes=votes;
        next=now+120000;
        if(votes>=2){
            const int64_t ms=base+now;
            timeval tv{time_t(ms/1000),suseconds_t((ms%1000)*1000)};
            if(settimeofday(&tv,nullptr)==0){
                clockChecked(2);
                ++ntpGeneration;
                esp_sntp_set_sync_status(SNTP_SYNC_STATUS_COMPLETED);
                next=now+3*3600*1000;
            }
        }
        phase=idle;
        return;
    }
    const bool refresh=requested.exchange(false);
    if(now<next&&(!refresh||now-started<120000))return;
    started=now;
    phase=querying;
    if(xTaskCreate(sample,"ntp-check",5120,nullptr,1,nullptr)!=pdPASS){
        phase=idle;
        next=now+120000;
    }
}
#endif
