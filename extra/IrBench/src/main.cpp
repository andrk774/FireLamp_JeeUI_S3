// Standalone S3 electrical loopback. No Wi-Fi, remote control actions or LED drive.
#include <Arduino.h>
#include <atomic>
#include <driver/gpio.h>
#include <driver/rmt_rx.h>
#include <driver/rmt_tx.h>
#include <esp_freertos_hooks.h>
#include "timing.h"
#include "audio_loop.h"

namespace {
using namespace irlab;
constexpr gpio_num_t inputPin=GPIO_NUM_4,outputPin=GPIO_NUM_5;
static_assert(portNUM_PROCESSORS==2,"Two-core ESP32-S3 required");
struct alignas(64) Counter {std::atomic<uint32_t> count{0};};
Counter idle[2];
bool IRAM_ATTR idleHook(){
    // Each counter has exactly one writer. Keep the cores on separate cache lines.
    auto &cell=idle[xPortGetCoreID()].count;
    cell.store(cell.load(std::memory_order_relaxed)+1,std::memory_order_relaxed);
    return false; // calibrate continuous idle-loop throughput, disable idle sleep
}
struct IdleMeter {
    unsigned attached=0;
    bool begin(){
        for(unsigned i=0;i<2;i++){
            if(esp_register_freertos_idle_hook_for_cpu(idleHook,i)!=ESP_OK)return false;
            ++attached;
        }
        return true;
    }
    ~IdleMeter(){while(attached)esp_deregister_freertos_idle_hook_for_cpu(idleHook,--attached);}
};

struct Transmitter {
    rmt_channel_handle_t channel=nullptr;
    rmt_encoder_handle_t copy=nullptr;
    rmt_symbol_word_t frame[34]{};
    bool enabled=false;
    bool begin(){
        rmt_tx_channel_config_t c{};
        c.gpio_num=outputPin;
        c.clk_src=RMT_CLK_SRC_DEFAULT;
        c.resolution_hz=1000000;
        c.mem_block_symbols=48;
        c.trans_queue_depth=1;
        c.flags.init_level=1;
        if(rmt_new_tx_channel(&c,&channel)!=ESP_OK)return false;
        rmt_copy_encoder_config_t encoding{};
        if(rmt_new_copy_encoder(&encoding,&copy)!=ESP_OK)return false;
        enabled=rmt_enable(channel)==ESP_OK;
        return enabled;
    }
    void prepare(uint8_t id){
        const auto word=message(id);
        for(unsigned i=0;i<34;++i){
            frame[i].level0=0;
            frame[i].duration0=mark(i);
            frame[i].level1=1;
            frame[i].duration1=space(word,i);
        }
    }
    bool transmit(){
        rmt_transmit_config_t config{};
        config.flags.eot_level=1;
        return rmt_transmit(channel,copy,frame,sizeof frame,&config)==ESP_OK &&
               rmt_tx_wait_all_done(channel,150)==ESP_OK;
    }
    ~Transmitter(){
        if(enabled)rmt_disable(channel);
        if(copy)rmt_del_encoder(copy);
        if(channel)rmt_del_channel(channel);
        gpio_reset_pin(outputPin);
    }
};

// Buffers have static lifetime even on an early abort. ISR and foreground
// share them only through the spinlock or the RMT completion publication.
struct Edges {
    uint32_t time[pulseCapacity+1];
    uint8_t level[pulseCapacity+1];
    unsigned n=0;
    bool overflow=false;
};
Edges edges;
portMUX_TYPE guard=portMUX_INITIALIZER_UNLOCKED;
void IRAM_ATTR changed(void*){
    const auto stamp=micros();
    const auto high=gpio_get_level(inputPin);
    portENTER_CRITICAL_ISR(&guard);
    if(edges.n<=pulseCapacity){
        edges.time[edges.n]=stamp;
        edges.level[edges.n++]=high;
    }else edges.overflow=true;
    portEXIT_CRITICAL_ISR(&guard);
}
rmt_symbol_word_t symbols[48];
std::atomic<unsigned> complete{0};
bool IRAM_ATTR finished(rmt_channel_handle_t,const rmt_rx_done_event_data_t *e,void*){
    complete.store(unsigned(e->num_symbols)+1,std::memory_order_release);
    return false;
}

struct Receiver {
    rmt_channel_handle_t channel=nullptr;
    bool enabled=false,attached=false;
    bool begin(Mode mode){
        if(!receiving(mode))return true;
        if(gpio_reset_pin(inputPin)!=ESP_OK)return false;
        if(mode==Mode::gpio){
            gpio_config_t in{};
            in.pin_bit_mask=1ULL<<inputPin;
            in.mode=GPIO_MODE_INPUT;
            in.pull_up_en=GPIO_PULLUP_ENABLE;
            in.intr_type=GPIO_INTR_ANYEDGE;
            if(gpio_config(&in)!=ESP_OK)return false;
            attached=gpio_isr_handler_add(inputPin,changed,nullptr)==ESP_OK;
            return attached;
        }
        rmt_rx_channel_config_t rx{};
        rx.gpio_num=inputPin;
        rx.resolution_hz=1000000;
        rx.clk_src=RMT_CLK_SRC_DEFAULT;
        rx.mem_block_symbols=48;
        if(rmt_new_rx_channel(&rx,&channel)!=ESP_OK)return false;
        rmt_rx_event_callbacks_t callbacks{};
        callbacks.on_recv_done=finished;
        if(rmt_rx_register_event_callbacks(channel,&callbacks,nullptr)!=ESP_OK)return false;
        enabled=rmt_enable(channel)==ESP_OK;
        return enabled;
    }
    bool arm(){
        if(attached){
            portENTER_CRITICAL(&guard);
            edges.n=0;edges.overflow=false;
            portEXIT_CRITICAL(&guard);
        }
        if(!channel)return true;
        complete.store(0);
        rmt_receive_config_t cfg{};
        cfg.signal_range_min_ns=1000;
        cfg.signal_range_max_ns=11500000;
        return rmt_receive(channel,symbols,sizeof symbols,&cfg)==ESP_OK;
    }
    bool finish(Capture &capture){
        if(attached){
            Edges copy;
            portENTER_CRITICAL(&guard);
            copy=edges;
            portEXIT_CRITICAL(&guard);
            capture.overflow=copy.overflow;
            for(unsigned k=1;k<copy.n;k++){
                capture.append(copy.level[k-1],copy.time[k]-copy.time[k-1]);
                if(copy.level[k]==copy.level[k-1])capture.badEdge=true;
            }
        }
        if(channel){
            const unsigned n=complete.load(std::memory_order_acquire);
            if(!n){
                // Timeout counts as loss. Reset an unfinished transaction
                // before arming the following one.
                if(rmt_disable(channel)!=ESP_OK)return false;
                enabled=rmt_enable(channel)==ESP_OK;
                return enabled;
            }
            if(n-1>48){capture.overflow=true;return true;}
            for(unsigned k=0;k<n-1;++k){
                auto s=symbols[k];
                capture.append(s.level0,s.duration0);
                capture.append(s.level1,s.duration1);
            }
        }
        return true;
    }
    ~Receiver(){
        if(attached)gpio_isr_handler_remove(inputPin);
        if(enabled)rmt_disable(channel);
        if(channel)rmt_del_channel(channel);
        gpio_reset_pin(inputPin);
    }
};

Results results[passCount];
bool cancelled(){
    if(!Serial)return true;
    for(unsigned i=0;i<32 && Serial.available();i++)if(Serial.read()=='!')return true;
    return false;
}
void waitFor(uint32_t start,uint32_t us){
    // Yield to the player and the idle probes. No busy waiting.
    const int32_t left=int32_t(us-(micros()-start));
    if(left>=1000)delay(uint32_t(left)/1000);
}
const char *pass(Transmitter &tx,Mode mode,unsigned count,Results &row,bool warmup=false){
    Receiver receiver;
    if(!receiver.begin(mode))return "receiver init";
    delay(70);
    const uint32_t started=micros(),b=local_audio::bytes();
    const uint32_t initial[2]={idle[0].count.load(),idle[1].count.load()};
    for(unsigned i=0;i<count;++i){
        if(cancelled())return "cancelled";
        if(!warmup && mode!=Mode::quiet && !local_audio::healthy())return "audio stopped";
        const uint32_t stamp=micros();
        tx.prepare(i+1);
        if(!receiver.arm())return "receiver arm";
        if(!tx.transmit())return "transmission";
        waitFor(stamp,96000);
        Capture capture;
        if(!receiver.finish(capture))return "receiver reset";
        const char code=receiving(mode)?grade(capture,i+1):'-';
        waitFor(stamp,periodUs);
        row.record(code,micros()-stamp);
    }
    for(unsigned c=0;c<2;++c)row.idle[c]=idle[c].count.load()-initial[c];
    row.duration=micros()-started;
    row.bytes=local_audio::bytes()-b;
    if(!row.idle[0]||!row.idle[1])return "idle unavailable";
    if(!warmup && mode!=Mode::quiet && (!local_audio::healthy()||!row.bytes))return "audio stalled";
    return nullptr;
}
bool stopPending=false;
const char *experiment(unsigned frames,bool audible){
    if(!psramFound())return "PSRAM required";
    if(stopPending)return "reset board";
    auto gpio=gpio_install_isr_service(0);
    if(gpio!=ESP_OK && gpio!=ESP_ERR_INVALID_STATE)return "gpio service";
    Transmitter tx;
    if(!tx.begin())return "transmitter init";
    IdleMeter meter;
    if(!meter.begin())return "idle hook";
    for(Mode method:{Mode::gpio,Mode::rmt}){
        Results verification;
        if(auto problem=pass(tx,method,3,verification,true))return problem;
        if(verification.ok<2)return method==Mode::gpio?"preflight GPIO":"preflight RMT";
    }
    const auto speed=getCpuFrequencyMhz();
    for(unsigned i=0;i<passCount;++i){
        if(i==1){
            if(!local_audio::start(audible))return "audio task";
            for(unsigned t=0;t<300 && !local_audio::healthy();++t){
                if(cancelled())return "cancelled";
                delay(10);
            }
            if(!local_audio::healthy())return "audio init";
            for(unsigned t=0;t<150;++t){
                if(cancelled())return "cancelled";
                delay(10);
            }
        }
        if(i+1==passCount){
            if(!local_audio::stop())return "audio shutdown";
            delay(150);
        }
        results[i]={};
        if(auto problem=pass(tx,sequence[i],frames,results[i]))return problem;
        if(speed!=getCpuFrequencyMhz())return "frequency changed";
    }
    return nullptr;
}
void command(const char *line){
    if(strcmp(line,"?")==0){
        Serial.printf("{\"irBench\":1,\"ready\":%s,\"psramBytes\":%u}\n",
                      psramFound()&&!stopPending?"true":"false",unsigned(ESP.getPsramSize()));
        return;
    }
    const bool audible=!strncmp(line,"PLAY ",5);
    if(!audible&&strncmp(line,"TEST ",5)){Serial.println("ERR use TEST 10..100 or PLAY 10..100");return;}
    unsigned count=0;
    for(auto p=line+5;*p;p++){
        if(*p<'0'||*p>'9'||count>100){count=0;break;}
        count=count*10+unsigned(*p-'0');
    }
    if(count<10||count>capacity){Serial.println("ERR count 10..100");return;}
    auto error=experiment(count,audible);
    if(!local_audio::stop()){error="reset board";stopPending=true;}
    if(error)Serial.printf("ERR %s\n",error);
    else report(Serial,results,count,audible,getCpuFrequencyMhz());
}
}
void setup(){Serial.begin(115200);}
void loop(){
    static char line[24];
    static size_t n=0;
    static bool invalid=false;
    for(unsigned i=0;i<48&&Serial.available();i++){
        auto c=Serial.read();
        if(c=='\r')continue;
        if(c=='\n'){
            line[n]=0;
            if(invalid)Serial.println("ERR invalid line");
            else if(n)command(line);
            n=0;invalid=false;
        }else if(c<32||c>126||n+1>=sizeof line)invalid=true;
        else line[n++]=char(c);
    }
    delay(2);
}
