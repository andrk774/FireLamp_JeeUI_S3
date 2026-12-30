#pragma once
#include <stdint.h>
#include <stddef.h>

namespace deck {
struct Button {
    uint32_t edge=0, first=0;
    bool raw=false, down=false;
    unsigned window=20, samples=0, worst=0;
    bool poll(bool input,uint32_t t) {
        if(input!=raw) {
            if(edge==0 || t-edge>60) first=t;
            edge=t;
            raw=input;
        }
        if(raw==down || t-edge<window) return false;
        down=raw;
        if(samples<16) {
            const unsigned span=edge-first;
            if(span>worst) worst=span;
            if(++samples==16) window=worst>25?30:worst+5;
        }
        return down;
    }
};

struct Pair {
    Button a,b;
    int pending=0;
    uint32_t at=0;
    bool waitRelease=false;
    int poll(bool left,bool right,uint32_t t) {
        bool x=a.poll(left,t), y=b.poll(right,t);
        if(waitRelease) {
            if(!a.down&&!b.down) waitRelease=false;
            return 0;
        }
        // Only a fresh edge of the other key can complete a pending chord.
        const bool second=(pending==1 && y) || (pending==2 && x);
        if(a.down && b.down && ((x && y) || (second && t-at<=90))) {
            pending=0;
            waitRelease=true;
            return 3;
        }
        int result=0;
        if(pending && (t-at>=90 || (pending==1?!a.down:!b.down))) {
            result=pending;
            pending=0;
        }
        if(x||y) {pending=x?1:2;at=t;}
        return result;
    }
};

struct Encoder {
    int state=-1, sub=0;
    int step(int ab,int transitions) {
        static const int8_t delta[16]={0,1,-1,0,-1,0,0,1,1,0,0,-1,0,-1,1,0};
        if(state<0 || (state^ab)==3) sub=0;
        else sub+=delta[state*4+ab];
        state=ab;
        if(sub>=transitions) {sub=0;return 1;}
        if(sub<=-transitions) {sub=0;return -1;}
        return 0;
    }
};
struct Controls {
    int mode=0, selected[3]={}, level[3][2]={{50,50},{70,20},{20,70}};
    void press(int action) {
        if(action==1) mode=(mode+1)%3;
        if(action==2) selected[mode]^=1;
        if(action==3) mode=2;
    }
    bool turn(int d) {
        int &v=level[mode][selected[mode]];
        if(v+d<0||v+d>100) return false;
        v+=d;
        return true;
    }
};

struct Swipe {
    int start=-1,last=-1;
    int feed(uint16_t mask) {
        if(mask) {
            int sum=0,n=0;
            for(int i=0;i<12;i++) if(mask&(1<<i)) {sum+=i;n++;}
            if(n) {
                last=sum/n;
                if(start==-1)start=last;
            }
            return 0;
        }
        if(start<0) return 0;
        int d=last-start;
        start=-1;
        return d>=2?1:d<=-2?-1:2;
    }
};

// One update every second. Falling limits take effect immediately.
struct Zone {
    int limit=0,stable=0;
    int update(int mv,int rpm,int target,bool external,int request) {
        // TMP36. Open circuit must be biased to ground.
        int cap=mv<300 || mv>=1100?0:mv>=1000?20:mv>=950?50:100;
        if(target>0 && rpm<target/3 && cap>10) cap=10;
        if(!external && cap>5)cap=5;
        if(cap<limit) {limit=cap;stable=0;}
        else if(mv>=300 && mv<900 && cap>limit) {
            if(++stable>=5) {limit+=5;stable=5;}
        } else stable=0;
        return limit<request?limit:request;
    }
};

// HLK-LD2410 basic frames only, 13 payload bytes. Reject malformed tails.
struct Radar {
    uint8_t buf[23]={};
    int n=0,zone=0;
    uint32_t at=0;
    bool push(uint8_t c,uint32_t now) {
        static const uint8_t head[]={0xf4,0xf3,0xf2,0xf1,13,0,2,0xaa};
        static const uint8_t tail[]={0x55,0,0xf8,0xf7,0xf6,0xf5};
        if((n<8&&c!=head[n])||(n>=17&&c!=tail[n-17])) {
            n=c==head[0]?1:0;
            return false;
        }
        buf[n++]=c;
        if(n<23)return false;
        n=0;
        if(buf[8]>3)return false;
        int i=buf[8]&2?12:9;
        int cm=buf[i]+256*buf[i+1];
        if(buf[8]&&(!cm||cm>900)) return false;
        zone=!buf[8]?0:cm<=180?1:2;
        at=now;
        return true;
    }
    int current(uint32_t now)const {return now-at>1500?0:zone;}
};

inline bool saturated(unsigned clear,unsigned ticks) {
    unsigned scale=ticks>=64?65535:ticks*1024;
    return clear>=scale*95/100;
}
}

namespace deck {
inline uint8_t crc(uint16_t value) {
    uint8_t c=0xff;
    for(int i=8;i>=0;i-=8) {
        c^=uint8_t(value>>i);
        for(int j=0;j<8;j++)c=(c&128)?(c<<1)^0x31:c<<1;
    }
    return c;
}
struct Baseline {
    uint64_t serial=0;
    uint32_t utc=0;
    uint16_t eco2=0,tvoc=0;
    bool valid(uint64_t sensor,uint32_t now)const {
        return serial!=0 && serial==sensor && utc!=0 && now>=utc &&
               now-utc<7U*86400 && eco2!=0 && tvoc!=0;
    }
};
inline int pressure(const uint8_t *coeff,int temp,int pressure) {
    auto u=[&](int i){return coeff[i]+coeff[i+1]*256;};
    auto s=[&](int i){return int16_t(u(i));};
    if(!u(6)||temp==0x80000||pressure==0x80000)return 0;
    double a=(temp/16384.-u(0)/1024.)*s(2);
    double b=temp/131072.-u(0)/8192.;
    double x=(a+b*b*s(4))/2-64000;
    double y=x*x*s(16)/32768+x*s(14)*2;
    y=y/4+s(12)*65536.;
    x=(s(10)*x*x/524288+s(8)*x)/524288;
    x=(1+x/32768)*u(6);
    if(x<=0)return 0;
    double p=(1048576-pressure-y/4096)*6250/x;
    p+=(s(22)*p*p/2147483648.+p*s(20)/32768.+s(18))/16;
    return p>=70000&&p<=120000?int(p/100+.5):0;
}
}

namespace deck {
constexpr uint32_t testCode=0x5aa5ff00;
constexpr unsigned nominal(int i) {
    if(i==0)return 9000;
    if(i==1)return 4500;
    if(i%2==0)return 560;
    return testCode&(1U<<((i-3)/2))?1680:560;
}
struct Receiver {
    unsigned accepted=0,count=0;
    int low[2]={200,200},high[2]={0,0};
    uint32_t sum[2]={};
    bool ingest(const uint16_t *us,size_t n) {
        ++count;
        if(n!=67)return false;
        int m[2]={},size[2]={};
        for(int i=0;i<67;i++) {
            int percent=(100*us[i]+nominal(i)/2)/nominal(i);
            if(percent<72||percent>128)return false;
            m[i%2]+=percent;
            ++size[i%2];
        }
        for(int i=0;i<2;i++) {
            int v=(m[i]+size[i]/2)/size[i];
            if(v<low[i])low[i]=v;
            if(v>high[i])high[i]=v;
            sum[i]+=v;
        }
        ++accepted;
        return true;
    }
    unsigned correction(int i) const {
        if(accepted<10||accepted*10<count*9||high[i]-low[i]>10)return 100;
        unsigned avg=(sum[i]+accepted/2)/accepted;
        return avg<90?90:avg>110?110:avg;
    }
};
}

namespace deck {
struct Dual {
    int previous=-1;
    uint32_t at=0;
    bool accept(int source,uint32_t now) {
        if(previous>=0&&previous!=source&&now-at<80)return false;
        previous=source;
        at=now;
        return true;
    }
};
}
