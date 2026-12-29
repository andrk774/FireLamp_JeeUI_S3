// Build the actual player, FIFO, mixer, MP3 decoder and I2S output. This target
// links only the in-flash implementation of Stream below. No radio_net.cpp.
#include "audio_loop.h"
#include "../../../src/radio_player.cpp"

extern const uint8_t signalBegin[] asm("_binary_tone_mp3_start");
extern const uint8_t signalEnd[] asm("_binary_tone_mp3_end");
namespace {
std::atomic<uint32_t> delivered{0};
std::atomic<bool> active{false},playing{false};
uint32_t selectedPins=0;
}
namespace radio_net {
static size_t length(){return reinterpret_cast<uintptr_t>(signalEnd)-reinterpret_cast<uintptr_t>(signalBegin);}
struct Stream::State {size_t position=0;};
Stream::Stream()=default;
Stream::~Stream()=default;
bool Stream::open(const char*,bool (*)(),bool){
    state.reset(new(std::nothrow) State);
    return bool(state)&&length()>0;
}
int Stream::read(uint8_t *destination,size_t cap){
    const size_t total=length();
    const auto count=std::min(cap,total-state->position);
    memcpy(destination,signalBegin+state->position,count);
    state->position=(state->position+count)%total;
    delivered.fetch_add(count);
    return int(count);
}
const char *Stream::title()const{return "local fixture";}
const char *Stream::station()const{return "IrBench";}
const char *Stream::error()const{return "fixture unavailable";}
const char *Stream::mime()const{return "audio/mpeg";}
void Stream::close(){state.reset();}
}
namespace radio_fw {
void info(uint32_t,const char*,const char*,bool ready){playing.store(ready);}
}
namespace local_audio {
bool healthy(){return active.load()&&playing.load();}
uint32_t bytes(){return delivered.load();}

static void source(void*){
    char error[192]{};
    radio_fw::run("local-fixture",selectedPins,1,error,false);
    playing.store(false);
    active.store(false);
    vTaskDelete(nullptr);
}
bool start(bool audible){
    if(active.load())return false;
    radio_fw::Options cfg;
    cfg.bclk=12;cfg.lrck=13;cfg.dout=14;
    cfg.volume=audible?8:0;
    cfg.light=true;
    selectedPins=cfg.gpio();
    radio_fw::mix.store(cfg.mixer());
    radio_fw::generation.store(1);
    delivered.store(0);
    playing.store(false);
    active.store(true);
    if(xTaskCreatePinnedToCore(source,"LocalFeed",8192,nullptr,2,nullptr,0)!=pdPASS){
        active.store(false);
        return false;
    }
    return true;
}
bool stop(){
    radio_fw::generation.store(2);
    const uint32_t started=millis();
    while(active.load()&&millis()-started<2500)delay(2);
    return !active.load();
}
}
