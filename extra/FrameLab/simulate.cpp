#include "src/engine.h"
#include <cassert>
#include <cstdlib>
#include <new>

static unsigned allocations;
void *operator new(std::size_t size){
    ++allocations;
    if(void *p=std::malloc(size))return p;
    throw std::bad_alloc();
}
void operator delete(void *p)noexcept{std::free(p);}
void operator delete(void *p,std::size_t)noexcept{std::free(p);}

using namespace lab;
struct Fake {
    int fault=0;
    bool write(uint8_t command){return fault!=(command==1?1:2);}
    bool read(uint16_t &out){if(fault==3)return false;out=120;return true;}
};
void testSensor(){
    Journal journal;
    for(int i=1;i<=3;i++){
        LightSensor sensor;
        Fake fake{i};
        unsigned updates=0;
        for(unsigned t=0;t<3000;t++){
            sensor.poll(t,fake,journal);
            if(t%40==0)++updates;
        }
        assert(updates==75&&sensor.icon==2&&sensor.failures==2);
        assert(journal.at(i-1).code==i&&journal.at(i-1).times==2);
        fake.fault=0;
        for(unsigned t=3000;t<5000;++t)sensor.poll(t,fake,journal);
        assert(sensor.icon==1&&sensor.raw==120);
    }
    for(unsigned i=0;i<1000;++i)journal.record(4,i);
    assert(journal.count==4&&journal.at(3).times==1000);
    for(unsigned i=5;i<=15;i++)journal.record(i,i);
    assert(journal.count==8&&journal.at(0).code==8&&journal.at(7).code==15);
    assert(due(5,UINT32_MAX-2)&&!due(UINT32_MAX-2,5));
}
int pulse(Nec &ir,uint8_t code,bool corrupt=false){
    uint32_t data=0xFF00u|(uint32_t(code)<<16)|(uint32_t(255-code)<<24);
    if(corrupt)data^=0x100;
    ir.accept(13500);
    int key=-1;
    for(int i=0;i<32;i++)key=ir.accept((data>>i)&1?2250:1125);
    return key;
}
void testStress(){
    Brightness b;
    Nec ir;
    Encoder knob;
    assert(pulse(ir,0x18,true)<0);
    for(int i=0;i<100;++i)b.set(Mqtt,i%17);
    assert(b.commit()&&b.applied.level==99%17&&b.commits==1);
    unsigned seq=100;
    for(unsigned frame=0;frame<500;++frame){
        for(unsigned action=0;action<3;action++){
            switch((frame+action)%3){
            case 0:b.set(Mqtt,(frame*5)%17);break;
            case 1:{
                const int key=pulse(ir,(frame%2)?0x18:0x52);
                assert(key==0x18||key==0x52);
                b.step(Infrared,key==0x18?1:-1);break;}
            case 2:{
                for(unsigned bits:{1,3,2,0}){
                    int direction=knob.update(bits);
                    if(direction)b.step(Knob,direction);
                }break;}
            }
        }
        seq+=3;
        const auto &record=b.last[seq%16];
        assert(record.seq==seq);
        b.commit();
        assert(b.applied.seq==record.seq&&b.applied.level==record.level&&b.applied.source==record.source);
    }
    assert(!b.set(Mqtt,17)&&!b.set(Mqtt,-1)&&b.pending.seq==1600);
}
int main(){
    testSensor();
    testStress();
    Scene s;
    Palette table;
    fillTable(table);
    s.time(12*60+34);
    unsigned before=allocations;
    assert(s.render(0,table));
    for(int t=1;t<1500;t++)assert(!s.render(t,table));
    assert(s.skipped==1499&&s.builds==1&&s.glyphs.misses==4);
    assert(!s.scratch.take(1)&&s.scratch.peak==256);
    s.select(Waves);
    s.render(1,table);
    assert(s.glyphs.hits==4);
    for(unsigned i=0;i<10;++i)assert(s.glyphs.get(i)==Glyphs::read(i));
    const auto misses=s.glyphs.misses;
    s.glyphs.get(0);
    assert(s.glyphs.misses==misses+1);
    s.stats.measure(40000,40000);
    s.stats.measure(40001,40000);
    assert(s.stats.detail==2&&s.stats.percent()==50.0);
    s.stats.measure(55000,40000);
    s.render(2,table);
    assert(s.stats.detail==4);
    for(int y=0;y<pixels;++y)if(s.scratch.bytes[y]){
        const Color white{4,4,4};
        assert(s.frame[y]==white);
    }
    for(int n=0;n<60;++n)s.stats.measure(20000,40000);
    assert(s.stats.detail==1);
    s.select(Music);
    int16_t audio[samples];
    for(unsigned j=0;j<samples;++j)audio[j]=int16_t(700*std::sin(6.2831853f*3*j/samples));
    assert(s.render(3,table,audio)&&s.bands[2]==7&&s.bands[5]==0);
    s.brightness.set(Mqtt,0);
    assert(s.render(4,table,audio));
    for(int n=0;n<1000;++n)assert(!s.render(n,table,audio));
    assert(s.transforms==1);
    for(auto c:s.frame)assert(c==Color{});
    s.brightness.set(Mqtt,8);
    assert(!s.render(5,table));
    assert(s.render(6,table,audio)&&s.transforms==2);
    assert(!s.deck.choose(presets));
    char fragment[88];
    assert(catalog(fragment,8,0)<0);
    s.select(Waves);
    for(unsigned index=0;index<presets;++index){
        assert(s.deck.choose(index));
        assert(s.deck.current.id==index&&s.deck.next.id==(index+1)%presets);
        assert(s.render(index,table));
        assert(catalog(fragment,sizeof fragment,index)>0);
        std::fputs(fragment,stdout);
    }
    assert(allocations==before);
}
