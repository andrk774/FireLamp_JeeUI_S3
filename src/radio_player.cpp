#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
#include "radio_player.hpp"
#include "radio_net.hpp"
#include <Arduino.h>
#include <driver/i2s_std.h>
#include <esp_heap_caps.h>
#include <esp_mp3_dec.h>
#include <esp_aac_dec.h>

namespace radio_fw {
namespace {
constexpr const char* memoryError="Не хватает памяти для аудио";
constexpr const char* formatError="Ожидается прямой поток MP3 или AAC ADTS";
constexpr uint32_t packetLimit=8192;
struct Buffers {
    alignas(4) uint8_t frame[packetLimit+32];
    // Leave expansion room for SBR and mono to stereo conversion.
    alignas(4) int16_t pcm[8192];
    alignas(4) uint8_t bytes[AudioFifo::length];
};
struct Output {
    i2s_chan_handle_t tx=nullptr;
    unsigned hz=0;
    ~Output(){release();}
    void release(){
        if(tx){
            if(hz)i2s_channel_disable(tx);
            i2s_del_channel(tx);
            tx=nullptr;hz=0;
        }
    }
    bool configure(uint32_t pins,unsigned rate){
        if(hz && rate==hz)return true;
        if(rate<8000||rate>96000)return false;
        release();
        // I2S0 is reserved for the optional microphone on the S3.
        i2s_chan_config_t c=I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_1,I2S_ROLE_MASTER);
        c.dma_desc_num=6;c.dma_frame_num=240;c.auto_clear=true;
        if(i2s_new_channel(&c,&tx,nullptr)!=ESP_OK)return false;
        i2s_std_config_t fmt{};
        fmt.clk_cfg=I2S_STD_CLK_DEFAULT_CONFIG(rate);
        fmt.slot_cfg=I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT,I2S_SLOT_MODE_STEREO);
        fmt.gpio_cfg.mclk=I2S_GPIO_UNUSED;fmt.gpio_cfg.din=I2S_GPIO_UNUSED;
        fmt.gpio_cfg.bclk=gpio_num_t(pin(pins,0));
        fmt.gpio_cfg.ws=gpio_num_t(pin(pins,1));
        fmt.gpio_cfg.dout=gpio_num_t(pin(pins,2));
        if(i2s_channel_init_std_mode(tx,&fmt)!=ESP_OK||i2s_channel_enable(tx)!=ESP_OK)return false;
        hz=rate;return true;
    }
    bool send(const int16_t* pcm,size_t frames){
        size_t n=0;
        return i2s_channel_write(tx,pcm,4*frames,&n,500)==ESP_OK&&n==frames*4;
    }
};
struct Decoder {
    Codec type=Codec::none;
    void* handle=nullptr;
    esp_audio_dec_info_t info{};
    ~Decoder(){reset();}
    void reset(){
        if(handle) {
            if(type==Codec::mp3)esp_mp3_dec_close(handle);
            else esp_aac_dec_close(handle);
        }
        type=Codec::none;handle=nullptr;info={};
    }
    bool start(Codec target){
        if(type==target&&handle)return true;
        reset();type=target;
        if(type==Codec::mp3)return esp_mp3_dec_open(nullptr,0,&handle)==ESP_AUDIO_ERR_OK&&handle;
        esp_aac_dec_cfg_t cfg=ESP_AAC_DEC_CONFIG_DEFAULT();
        cfg.aac_plus_enable=true;
        return esp_aac_dec_open(&cfg,sizeof(cfg),&handle)==ESP_AUDIO_ERR_OK&&handle;
    }
    int decode(Buffers& b,uint32_t count){
        esp_audio_dec_in_raw_t in{};
        in.buffer=b.frame;in.len=count;
        esp_audio_dec_out_frame_t out{};
        out.buffer=reinterpret_cast<uint8_t*>(b.pcm);out.len=sizeof(b.pcm)/2;
        const auto status=type==Codec::mp3
            ?esp_mp3_dec_decode(handle,&in,&out,&info)
            :esp_aac_dec_decode(handle,&in,&out,&info);
        if(status==ESP_AUDIO_ERR_CONTINUE||status==ESP_AUDIO_ERR_DATA_LACK)return 0;
        // A successful decode must account for exactly one delimited access unit.
        if(status!=ESP_AUDIO_ERR_OK||in.consumed!=count||out.decoded_size>sizeof(b.pcm)/2)return -1;
        if(!out.decoded_size)return 0;
        if(info.bits_per_sample!=16||(info.channel!=1&&info.channel!=2)||
           out.decoded_size%(2*info.channel)||info.sample_rate<8000||info.sample_rate>96000)return -1;
        return int(out.decoded_size/(2*info.channel));
    }
};
struct Session {
    uint32_t ticket,gpio;
    AudioFifo fifo;
    Buffers* storage=nullptr;
    std::atomic<bool> done{false},eof{false},ready{false};
    const char* error=nullptr;
    bool stop()const{return ticket!=generation.load();}
    const char* pump(){
        Output out;
        Mixer dsp;
        Decoder decoder;
        auto& b=*storage;
        size_t size=0,skip=0,badBytes=0;
        unsigned failures=0;
        bool sync=false;
        uint32_t lastSound=millis();
        // The alarm may open the network early. Keep I2S and the decoder closed
        // until the control task has persisted the firing date. Never unmute on a timeout.
        while(!stop()&&prebufferOnly.load()){
            if(millis()-lastSound>=8000)return "Истекло ожидание будильника";
            vTaskDelay(5);
        }
        if(stop())return nullptr;
        lastSound=millis();
        // Short prebuffer. Receiver and decoder have independent lifetimes.
        while(!stop()&&!eof.load()&&fifo.available()<6144&&millis()-lastSound<1500)vTaskDelay(2);
        while(!stop()){
            if(millis()-lastSound>15000)return "Нет декодируемого звука";
            if(size<packetLimit+10)size+=fifo.take(b.frame+size,packetLimit+10-size);
            if(skip){
                auto n=std::min(skip,size);
                skip-=n;size-=n;
                if(size)memmove(b.frame,b.frame+n,size);
                if(n)continue;
            }
            if(size<10){
                if(eof.load()&&!fifo.available())break;
                vTaskDelay(1);continue;
            }
            if(!memcmp(b.frame,"ID3",3)){
                skip=0;
                for(unsigned i=6;i<10;++i){
                    if(b.frame[i]&128)return formatError;
                    skip=skip*128+b.frame[i];
                }
                if(skip>512*1024u)return formatError;
                skip+=10;
                continue;
            }
            size_t discard=0;
            while(size-discard>=10&&header(b.frame+discard).type==Codec::none)++discard;
            if(discard){
                badBytes+=discard;if(badBytes>65536)return formatError;
                memmove(b.frame,b.frame+discard,size-discard);size-=discard;
                sync=false;continue;
            }
            const auto h=header(b.frame);
            if(size<h.bytes+7){
                if(!eof.load() || fifo.available()){vTaskDelay(1);continue;}
                if(size<h.bytes)break;
            }
            if(!sync&&size>=h.bytes+7&&header(b.frame+h.bytes).type!=h.type){
                skip=1;continue;
            }
            if(!decoder.start(h.type))return memoryError;
            int samples=decoder.decode(b,h.bytes);
            skip=h.bytes;
            if(samples<=0){
                if(++failures>20)return formatError;
                if(samples<0){decoder.reset();sync=false;}
                continue;
            }
            sync=true;badBytes=failures=0;
            if(stop())break;
            if(!out.configure(gpio,decoder.info.sample_rate))return "Не удалось запустить I²S 1. Проверьте GPIO и доступную память";
            dsp.setup(decoder.info.sample_rate,mix.load());
            const auto meter=dsp.process(b.pcm,samples,decoder.info.channel);
            if(stop())break;
            if(!out.send(b.pcm,samples))return "Ошибка передачи звука на I²S";
            if(stop())break;
            levels.store(meter);
            lastSound=millis();ready=true;
        }
        return ready.load()?nullptr:formatError;
    }
    static void task(void* ptr){
        auto s=static_cast<Session*>(ptr);
        s->error=s->pump();levels=0;
        s->done.store(true);
        vTaskDelete(nullptr);
    }
};
// Only one network task exists. Its code checks the ticket even during DNS/redirect handling.
static uint32_t activeTicket=0;
static bool cancelled(){return generation.load()!=activeTicket;}
}
void run(const char* url,uint32_t gpio,uint32_t ticket,char (&error)[192],bool catalogOnly){
    activeTicket=ticket;
    Session s{};
    s.ticket=ticket;s.gpio=gpio;
    auto fail=[&](const char* text){snprintf(error,sizeof(error),"%s",text&&*text?text:"Поток прерван");};
    radio_net::Stream net;
    if(!net.open(url,cancelled,catalogOnly)){fail(net.error());return;}
    if(cancelled())return;
    s.storage=static_cast<Buffers*>(heap_caps_calloc(1,sizeof(Buffers),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
    if(!s.storage){fail(memoryError);return;}
    s.fifo.mem=s.storage->bytes;
    if(xTaskCreatePinnedToCore(Session::task,"RadioPCM",12288,&s,3,nullptr,1)!=pdPASS){
        heap_caps_free(s.storage);fail(memoryError);return;
    }
    uint32_t updated=millis()-1000;
    bool playing=false;
    while(!cancelled()&&!s.done.load()){
        if(playing!=s.ready.load()||millis()-updated>=500){
            updated=millis();playing=s.ready.load();
            info(ticket,net.station(),net.title(),playing);
        }
        unsigned n=std::min<uint32_t>(2048,s.fifo.writable());
        if(!n){vTaskDelay(2);continue;}
        int count=net.read(s.fifo.next(),n);
        if(count<0){fail(net.error());break;}
        if(count)s.fifo.received+=uint32_t(count);
        else vTaskDelay(1);
    }
    s.eof=true;
    net.close();
    while(!s.done.load())vTaskDelay(2);
    if(s.error&&!error[0])fail(s.error);
    if(!error[0])fail("Станция закрыла соединение");
    heap_caps_free(s.storage);
}
}
#endif
