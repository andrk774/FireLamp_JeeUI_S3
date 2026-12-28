#include "radio_config.hpp"
#include "radio_fw.hpp"
#include <cassert>
#include <fstream>
#include <iostream>
#include <iterator>
#include <string>
#include <thread>
#include <vector>

using namespace radio_fw;
using std::string;

static bool options(Directory& d,const string& json) {
    JsonDocument input;
    return !deserializeJson(input,json) && input.is<JsonObjectConst>() &&
           readOptions(input.as<JsonObjectConst>(),d);
}
static bool stations(Directory& d,const string& json) {
    JsonDocument input;
    return !deserializeJson(input,json) && readList(input.as<JsonVariantConst>(),d);
}
static string dump(const Directory& d) {
    JsonDocument doc;
    dumpConfig(d,doc);
    string serialized;
    serializeJson(doc,serialized);
    assert(!doc.overflowed() && serialized.size()==measureJson(doc));
    return serialized;
}

static void gpioAndAlarm() {
    Options o;
    assert(!o.enabled() && o.valid(0) && o.gpio()==0);
    assert(pin(o.gpio(),0)==-1 && pin(o.gpio(),1)==-1 && pin(o.gpio(),2)==-1);
    for (int i=-1;i<50;i++) {
        bool safe=i==1 || i==2 || (i>=4 && i<=18) || i==21 || (i>=38 && i<=42) || i==47;
        assert(Options::pinAllowed(i)==safe);
    }
    o.bclk=4;
    assert(!o.pinsValid());
    o.lrck=5; o.dout=4;
    assert(!o.pinsValid());
    o.dout=47;
    assert(o.enabled() && o.valid(0));
    assert(pin(o.gpio(),0)==4 && pin(o.gpio(),1)==5 && pin(o.gpio(),2)==47);
    o.alarm=true;
    assert(!o.valid(0) && o.valid(1));
    o.alarmIndex=1;
    assert(!o.valid(1) && o.valid(2));
    o.alarmIndex=capacity;
    assert(!o.valid(capacity));
    assert(parseTime(nullptr)==-1 && parseTime("00:00")==0 && parseTime("23:59")==1439);
    for (auto invalid:{""," 7:20","1:03","24:00","12:60","01-07","07:0a","-1:00","05:03:10"})
        assert(parseTime(invalid)==-1);
    o.alarmIndex=0; o.minute=parseTime("07:15");
    assert(o.minute==435 && alarmDue(o,2024000,435,-1));
    assert(!alarmDue(o,2023999,435,-1));
    assert(!alarmDue(o,2024365,434,2024364));
    assert(!alarmDue(o,2024365,435,2024365));
    assert(!alarmDue(o,2024364,435,2024365));
    assert(alarmDue(o,2025000,435,2024365));
    o.alarm=false;
    assert(!alarmDue(o,2025000,435,-1));
}

static void configuration() {
    Directory d;
    assert(d.step(-1,1)==-1 && d.locate("")==-1);
    const string a=R"({"name":"  Первая  ","url":"https://a.example/live","favorite":true})";
    const string b=R"({"name":"Вторая","url":"http://192.168.1.9:8000/radio"})";
    const string c=R"({"name":"Third","url":"https://c.example:8443/stream?format=aac"})";
    assert(stations(d,"["+a+","+b+","+c+"]"));
    assert(d.count==3 && string(d.list[0].name)=="Первая" && d.list[0].favorite);
    assert(!d.list[1].favorite && d.locate("https://a.example/live")==0);
    assert(d.step(2,1)==0 && d.step(0,-1)==2 && d.step(-1,-1)==2 && d.step(-1,1)==0);
    assert(!options(d,R"({"alarm":true})"));
    assert(options(d,R"({"bclk":4,"lrck":5,"dout":6,"volume":100,"bass":-12,"mid":0,"treble":12,
        "light":true,"alarm":true,"alarmIndex":2,"time":"23:59"})"));
    assert(d.cfg.minute==1439 && d.cfg.mixer()==0x980c0064u);
    assert(options(d,R"({"volume":0})") && d.cfg.volume==0 && d.cfg.alarm && d.cfg.bclk==4);
    const string saved=dump(d);
    for (auto bad:{R"({"volume":101})",R"({"volume":-1})",R"({"volume":"40"})",R"({"volume":true})",
                  R"({"volume":null})",R"({"volume":5.5})",R"({"bass":-13})",R"({"mid":13})",
                  R"({"treble":-13})",R"({"alarm":1})",R"({"alarmIndex":3})",R"({"alarmIndex":-1})",
                  R"({"light":0})",R"({"time":"24:00"})",R"({"time":"08:00\u0000x"})",
                  R"({"dout":5})",R"({"bclk":0})",R"({"volume":50,"lrck":-1})",
                  R"({"bclk":-1,"lrck":-1,"dout":-1})","{"}) {
        assert(!options(d,bad));
        assert(dump(d)==saved);
    }
    Directory restored;
    JsonDocument config;
    assert(!deserializeJson(config,saved));
    assert(readList(config["stations"],restored) && readOptions(config.as<JsonObjectConst>(),restored));
    assert(dump(restored)==saved);
    Directory next=d;
    assert(stations(next,"["+c+","+a+","+b+"]"));
    assert(next.remap(d,1)==2 && next.cfg.alarm && next.cfg.alarmIndex==0);
    assert(next.remap(d,-1)==-1 && next.cfg.alarm);
    assert(stations(next,"["+a+","+b+"]"));
    assert(next.remap(d,0)==0 && !next.cfg.alarm && next.cfg.alarmIndex==0);
    assert(stations(next,"[]") && next.remap(d,1)==-1 && next.count==0);
    for (auto bad:{"{}","null","[null]","[{}]",R"([{"name":"bad"}])",
        R"([{"url":"http://valid.example/x","name":"   "}])",
        R"([{"url":"http://valid.example/x","name":"A\u0000B"}])",
        R"([{"url":"http://valid.example/x","name":"A\nB"}])",
        R"([{"url":"http://valid.example/x","name":"X","favorite":"no"}])",
        R"([{"url":"http://alice:password@example.test/x","name":"X"}])",
        R"([{"url":"https://example.test/#x","name":"X"}])",
        R"([{"url":"https://example.test/\r\nHost: bad","name":"X"}])",
        R"([{"url":"https://example.test/\u0000x","name":"X"}])",
        R"([{"url":"file:///tmp/stream","name":"X"}])"}) {
        Directory candidate;
        assert(!stations(candidate,bad));
    }
    assert(!stations(next,"["+a+","+a+"]"));
    auto entry=[](size_t nameSize,size_t urlSize) {
        const string prefix="http://radio.example/";
        return "[{\"name\":\""+string(nameSize,'n')+"\",\"url\":\""+prefix+
               string(urlSize-prefix.size(),'x')+"\"}]";
    };
    assert(stations(next,entry(48,320)));
    assert(!stations(next,entry(49,320)) && !stations(next,entry(48,321)));
    string list="[";
    for (int i=0;i<=capacity;i++) {
        if (i) list+=",";
        list+=R"({"name":"Radio","url":"https://radio.example/)"+std::to_string(i)+"\"}";
        if (i==capacity-1) assert(stations(next,list+"]") && next.count==capacity);
    }
    assert(!stations(next,list+"]"));
}

static void catalog() {
    const string uuid="e58aa1f3-128e-46a2-9714-7faf9d747efb";
    const string uppercase="E58AA1F3-128E-46A2-9714-7FAF9D747EFB";
    const string candidate=R"({"name":"Радио","url":"https://stream.example/listen","favorite":false)";
    const string station=candidate+",\"uuid\":\""+uppercase+"\"}";
    auto tune=[](const string& item,Station& entry){
        JsonDocument input;
        return !deserializeJson(input,"{\"op\":\"tune\",\"station\":"+item+"}") &&
            readTune(input.as<JsonObjectConst>(),entry);
    };
    Station item;
    assert(!tune(candidate+"}",item));
    assert(!tune(candidate+",\"uuid\":\"\"}",item));
    for (const auto bad:{"null","123","true","[]","\"123\"",
            "\"00000000-0000-0000-0000-000000000000\"",
            "\"e58aa1f3-128e-46a2-9714-7faf9d747efz\"",
            "\"e58aa1f3_128e-46a2-9714-7faf9d747efb\"",
            "\"e58aa1f3-128e-46a2-9714-7faf9d747efbX\"",
            "\"e58aa1f3-128e-46a2-9714-7faf9d747ef\\u0000\""}) {
        string row=candidate+",\"uuid\":"+bad+"}";
        Directory d;
        assert(!tune(row,item) && !stations(d,"["+row+"]"));
    }
    assert(tune(station,item) && string(item.uuid)==uuid && !item.favorite);
    Directory d;
    string rows="[";
    for(int i=0;i<capacity;i++){
        if(i)rows+=",";
        rows+=R"({"name":"Old","url":"http://192.168.4.12/)"+std::to_string(i)+"\"}";
    }
    assert(stations(d,rows+"]"));
    assert(options(d,R"({"bclk":4,"lrck":5,"dout":6,"alarm":true,"alarmIndex":1})"));
    const string persisted=dump(d);
    assert(persisted.find("uuid")==string::npos);
    Selection selection;
    selection.start(d.locate(item.url),&item);
    assert(selection.transient() && selection.index==-1 && selection.tuned);
    assert(selection.source(d)==&selection.preview && d.count==capacity && dump(d)==persisted);
    JsonDocument status;
    dumpSelection(selection,status);
    assert(status["index"]==-1 && status["preview"]["uuid"]==uuid);
    assert(status["preview"]["name"]=="Радио" && status["preview"]["url"]==item.url);
    assert(status["preview"]["favorite"].is<bool>() && !status["preview"]["favorite"].as<bool>());

    // Reordering other saved items keeps the transient stream out of NVS.
    Directory edited=d;
    std::swap(edited.list[1],edited.list[2]);
    selection.commit(selection.remap(d,edited));
    assert(selection.transient() && edited.cfg.alarmIndex==2 && edited.cfg.alarm);
    assert(dump(edited).find(uuid)==string::npos);
    Directory bound=edited;
    bound.list[8]=item;
    bound.list[8].uuid[0]=0; // save performed by a client without uuid support
    int pending=selection.remap(edited,bound);
    assert(pending==8 && selection.transient() && string(bound.list[8].uuid)==uuid);
    selection.commit(pending);
    assert(!selection.transient() && selection.index==8 && selection.source(bound)==&bound.list[8]);
    status.clear();
    dumpSelection(selection,status);
    assert(status["index"]==8 && status["preview"].isUnbound());
    JsonDocument restored;
    assert(!deserializeJson(restored,dump(bound)));
    Directory copy;
    assert(readList(restored["stations"],copy) && string(copy.list[8].uuid)==uuid);
    assert(readOptions(restored.as<JsonObjectConst>(),copy) && dump(copy)==dump(bound));

    bound.cfg.alarmIndex=8;
    Directory moved=bound;
    strcpy(moved.list[8].url,"https://stream.example/moved");
    std::swap(moved.list[8],moved.list[4]);
    assert(selection.remap(bound,moved)==-1 && moved.cfg.alarm && moved.cfg.alarmIndex==4);
    moved.list[4].uuid[0]=0;
    assert(selection.remap(bound,moved)==-1 && !moved.cfg.alarm && !moved.list[4].uuid[0]);

    // A new ordinary play or stop clears any previous temporary selection.
    selection.start(-1,&item);selection.start(0);
    assert(!selection.transient() && !selection.tuned && selection.source(d)==&d.list[0]);
    selection.start(-1,&item);selection.clearPreview();
    assert(!selection.transient() && !selection.tuned && !selection.source(d));
    selection.start(0,&d.list[0]); // even a matching manual URL remains public-only during tune
    assert(selection.index==0 && selection.tuned && !selection.transient());
}

static void fifo() {
    AudioFifo queue;
    std::vector<uint8_t> storage(queue.length);
    queue.mem=storage.data();
    uint8_t out[16]{};
    assert(queue.take(out,sizeof(out))==0);
    assert(queue.writable()==queue.length && !queue.available());
    queue.received=queue.played=UINT32_MAX-4;
    assert(queue.writable()==5);
    std::memcpy(queue.next(),"abcde",5); queue.received+=5;
    std::memcpy(queue.next(),"fgh",3); queue.received+=3;
    assert(queue.available()==8 && queue.take(out,16)==5 && queue.take(out+5,11)==3);
    assert(std::memcmp(out,"abcdefgh",8)==0 && !queue.available());
    queue.received=queue.played=0;
    std::memset(queue.next(),0x5a,queue.length);
    queue.received+=queue.length;
    assert(!queue.writable() && queue.available()==queue.length);
    assert(queue.take(out,16)==16 && queue.writable()==16);
    for (auto byte:out) assert(byte==0x5a);

    // One producer, one consumer, crossing both ring and counter boundaries.
    queue.received=queue.played=UINT32_MAX-48000;
    constexpr uint32_t total=2*1024*1024+7;
    auto pattern=[](uint32_t n){return uint8_t(n*31u+(n>>13));};
    std::thread producer([&]() {
        for (uint32_t i=0;i<total;) {
            uint32_t n=std::min({queue.writable(),uint32_t(1009),total-i});
            if (!n) { std::this_thread::yield(); continue; }
            auto dst=queue.next();
            for (uint32_t j=0;j<n;j++) dst[j]=pattern(i+j);
            queue.received+=n;
            i+=n;
        }
    });
    uint8_t block[673];
    for (uint32_t pos=0;pos<total;) {
        auto n=queue.take(block,sizeof(block));
        if (!n) {std::this_thread::yield();continue;}
        assert(n<=sizeof(block) && n<=total-pos);
        for (uint32_t j=0;j<n;j++) assert(block[j]==pattern(pos+j));
        pos+=n;
    }
    producer.join();
    assert(!queue.available() && queue.played==queue.received);
}

static double rms(unsigned frequency, int band, int db, uint32_t& meter) {
    Options o;
    o.light=true; o.volume=100;
    if (band==0) o.bass=db;
    if (band==1) o.mid=db;
    if (band==2) o.treble=db;
    Mixer mixer;
    mixer.setup(48000,o.mixer());
    constexpr size_t n=4800;
    std::vector<int16_t> pcm(2*n);
    for (size_t i=0;i<n;i++)
        pcm[i]=int16_t(std::lround(1800*std::sin(6.283185307179586*frequency*i/48000)));
    meter=mixer.process(pcm.data(),n,1);
    double energy=0;
    for (size_t i=n/2;i<n;i++) {
        assert(pcm[2*i]==pcm[2*i+1]);
        energy+=double(pcm[2*i])*pcm[2*i];
    }
    return std::sqrt(2*energy/n);
}

static void sound() {
    Options o;
    o.volume=100;
    Mixer m;
    int16_t stereo[]={1000,3000,-1000,1000,-1200,-800,32767,32767,-32768,-32768};
    m.setup(44100,o.mixer());
    assert(!m.process(stereo,5,2));
    int expected[]={2000,0,-1000,32767,-32768};
    for (int i=0;i<5;i++)
        assert(std::abs(int(stereo[2*i])-expected[i])<=1 && stereo[2*i]==stereo[2*i+1]);
    o.volume=50; o.light=true;
    m.setup(48000,o.mixer());
    int16_t mono[6]={8000,-8000,4000};
    uint32_t lights=m.process(mono,3,1);
    assert((lights>>24)==1 && (lights&0xffffff));
    assert(std::abs(mono[0]-2000)<=1 && std::abs(mono[2]+2000)<=1 && std::abs(mono[4]-1000)<=1);
    for (int i=0;i<3;i++) assert(mono[i*2]==mono[i*2+1]);
    o.volume=0;
    m.setup(48000,o.mixer());
    assert(!m.process(mono,3,2));
    for (int x:mono) assert(!x);
    o.volume=100; o.bass=o.mid=o.treble=12;
    m.setup(48000,o.mixer());
    int16_t loud[]={24000,24000,-24000,-24000};
    m.process(loud,2,2);
    assert(loud[0]==32767 && loud[1]==32767 && loud[2]==-32768 && loud[3]==-32768);
    const unsigned frequencies[]={60,1000,10000};
    for (int k=0;k<3;k++) {
        uint32_t meter;
        double flat=rms(frequencies[k],k,0,meter);
        assert(flat>1260 && flat<1285 && (meter>>24)==1);
        unsigned bands[]={meter&255,(meter>>8)&255,(meter>>16)&255};
        for (int j=0;j<3;j++) if (k!=j) assert(bands[k]>bands[j]);
        assert(rms(frequencies[k],k,12,meter)>flat*1.8);
        assert(rms(frequencies[k],k,-12,meter)<flat*.85);
    }
}

static void malformedFrames() {
    uint8_t b[]={0xff,0xfb,0x90,0,0,0,0};
    assert(header(b).type==Codec::mp3 && header(b).bytes==417);
    b[2]|=2;
    assert(header(b).bytes==418);
    for (int n:{0x00,0xf0,0x9c}) {
        b[2]=uint8_t(n);
        assert(header(b).type==Codec::none);
    }
    b[2]=0x90; b[1]=0xeb; // reserved MPEG version
    assert(header(b).type==Codec::none);
    uint8_t adts[]={0xff,0xf1,0x50,0x80,1,0x1f,0xfc};
    assert(header(adts).type==Codec::aac && header(adts).bytes==8);
    adts[1]=0xf0; // CRC needs two more bytes
    assert(header(adts).type==Codec::none);
    adts[5]=0x5f;
    assert(header(adts).type==Codec::aac && header(adts).bytes==10);
    adts[2]=0x7c;
    assert(header(adts).type==Codec::none);
}

static void packets(const string& path,Codec expected) {
    std::ifstream stream(path,std::ios::binary), reference(path+".sizes");
    assert(stream && reference);
    std::vector<uint8_t> data((std::istreambuf_iterator<char>(stream)),{});
    size_t pos=0,frames=0;
    unsigned expectedBytes;
    while (reference>>expectedBytes) {
        assert(pos+7<=data.size());
        auto h=header(data.data()+pos);
        assert(h.type==expected && h.bytes==expectedBytes && h.bytes<=data.size()-pos);
        pos+=h.bytes;
        frames++;
    }
    assert(reference.eof() && frames>2 && pos==data.size());
    std::cout<<path.substr(path.find_last_of('/')+1)<<"  "<<frames<<" matched packets\n";
}

int main(int argc,char** argv) {
    assert(argc==6);
    gpioAndAlarm();
    configuration();
    catalog();
    fifo();
    sound();
    malformedFrames();
    for (int i=1;i<argc;i++) packets(argv[i],i<=3?Codec::mp3:Codec::aac);
    std::cout<<"Radio logic OK (GPIO, JSON, presets, catalog, preview, remap, alarm, FIFO, mixer, EQ, lights, frame sizes)\n";
}
