// Run via tests/test_radio_player.sh. Include the actual translation unit to
// exercise Session::pump, its FIFO, frame parser, mixer and cleanup unchanged.
#include "../src/radio_player.cpp"
#include <initializer_list>
#include <iostream>
#include <vector>

using namespace radio_fw;
using Bytes=std::vector<uint8_t>;
using Samples=std::vector<int16_t>;

namespace fake {
enum class Fault { none, open, decode, outputSize, channels, bits, sampleRate,
                   zero, partial, excess, create, init, enable, write, shortWrite };
enum class Cancel { never, delay, decode, enable, write };
struct Driver {
    Fault fault=Fault::none;
    Cancel cancel=Cancel::never;
    bool allocated=false,enabled=false,mono=false,maxOutput=false;
    Codec codec=Codec::none;
    int attempts=0,closes=0,releases=0;
    std::vector<Codec> opens;
    std::vector<unsigned> rates;
    std::vector<Samples> writes;
    std::vector<esp_audio_err_t> replies;
} drv;
void cancelAt(Cancel point){if(drv.cancel==point)++generation;}
void reset() {
    drv={};generation=7;levels=0;prebufferOnly=false;now=0;onDelay=[](){cancelAt(Cancel::delay);};
}
esp_audio_err_t start(Codec codec,void** handle){
    assert(!*handle && drv.codec==Codec::none);
    if(drv.fault==Fault::open)return ESP_AUDIO_ERR_MEM_LACK;
    drv.opens.push_back(codec);drv.codec=codec;
    *handle=&drv;
    return ESP_AUDIO_ERR_OK;
}
esp_audio_err_t close(Codec codec,void* handle){
    assert(handle==&drv && drv.codec==codec);
    drv.codec=Codec::none;
    ++drv.closes;
    return ESP_AUDIO_ERR_OK;
}
esp_audio_err_t decode(Codec codec,void* handle,esp_audio_dec_in_raw_t* in,
                       esp_audio_dec_out_frame_t* out,esp_audio_dec_info_t* info){
    assert(handle==&drv && drv.codec==codec && in->len>=7);
    const auto h=header(in->buffer);
    assert(h.type==codec && h.bytes==in->len && out->len>=8192);
    int attempt=drv.attempts++;
    in->consumed=in->len;
    if(drv.fault==Fault::zero)in->consumed=0;
    if(drv.fault==Fault::partial)--in->consumed;
    if(drv.fault==Fault::excess)++in->consumed;
    cancelAt(Cancel::decode);
    if(drv.fault==Fault::decode)return ESP_AUDIO_ERR_FAIL;
    if(size_t(attempt)<drv.replies.size() && drv.replies[attempt]!=ESP_AUDIO_ERR_OK)
        return drv.replies[attempt];
    const bool mono=drv.mono || codec==Codec::aac;
    info->sample_rate=codec==Codec::mp3?44100:48000;
    info->channel=mono?1:2;info->bits_per_sample=16;
    // Synthetic constants only. A mono block is expanded in place by Mixer.
    const Samples pcm=drv.maxOutput?Samples(4096,800):
            mono?Samples{400,-800,1200}:Samples{200,600,-400,-1200,0,2400};
    out->decoded_size=pcm.size()*sizeof(int16_t);
    memcpy(out->buffer,pcm.data(),out->decoded_size);
    if(drv.fault==Fault::outputSize)out->decoded_size=out->len+1;
    if(drv.fault==Fault::channels)info->channel=0;
    if(drv.fault==Fault::bits)info->bits_per_sample=24;
    if(drv.fault==Fault::sampleRate)info->sample_rate=96001;
    return ESP_AUDIO_ERR_OK;
}
} // namespace fake

using namespace fake;
// The function declarations (and frame and config layouts) come from the
// vendored ESP32 codec headers. No implementation from the archive is used.
esp_audio_err_t esp_mp3_dec_open(void* p,uint32_t size,void** out){
    assert(!p && !size);return start(Codec::mp3,out);
}
esp_audio_err_t esp_aac_dec_open(void* p,uint32_t size,void** out){
    auto cfg=static_cast<esp_aac_dec_cfg_t*>(p);
    assert(size==sizeof(*cfg) && cfg->aac_plus_enable && !cfg->no_adts_header);
    return start(Codec::aac,out);
}
esp_audio_err_t esp_mp3_dec_close(void* p){return fake::close(Codec::mp3,p);}
esp_audio_err_t esp_aac_dec_close(void* p){return fake::close(Codec::aac,p);}
esp_audio_err_t esp_mp3_dec_decode(void* p,esp_audio_dec_in_raw_t* in,
                                  esp_audio_dec_out_frame_t* out,esp_audio_dec_info_t* info){
    return decode(Codec::mp3,p,in,out,info);
}
esp_audio_err_t esp_aac_dec_decode(void* p,esp_audio_dec_in_raw_t* in,
                                  esp_audio_dec_out_frame_t* out,esp_audio_dec_info_t* info){
    return decode(Codec::aac,p,in,out,info);
}
int i2s_new_channel(const i2s_chan_config_t* cfg,void** tx,void** rx){
    assert(!drv.allocated && !rx && cfg->port==1 && cfg->role==I2S_ROLE_MASTER);
    if(drv.fault==Fault::create)return -1;
    *tx=&drv;drv.allocated=true;
    return ESP_OK;
}
int i2s_channel_init_std_mode(void* tx,const i2s_std_config_t* fmt){
    assert(tx==&drv && drv.allocated && !drv.enabled);
    assert(fmt->gpio_cfg.bclk==4 && fmt->gpio_cfg.ws==5 && fmt->gpio_cfg.dout==6);
    assert(fmt->gpio_cfg.mclk==-1 && fmt->gpio_cfg.din==-1);
    assert(fmt->slot_cfg.bits==16 && fmt->slot_cfg.channels==2);
    drv.rates.push_back(fmt->clk_cfg);
    return drv.fault==Fault::init?-1:ESP_OK;
}
int i2s_channel_enable(void* tx){
    assert(tx==&drv && drv.allocated && !drv.enabled);
    if(drv.fault==Fault::enable)return -1;
    drv.enabled=true;cancelAt(Cancel::enable);
    return ESP_OK;
}
int i2s_channel_disable(void* tx){
    assert(tx==&drv && drv.enabled);
    drv.enabled=false;return ESP_OK;
}
int i2s_del_channel(void* tx){
    assert(tx==&drv && drv.allocated && !drv.enabled);
    drv.allocated=false;++drv.releases;return ESP_OK;
}
int i2s_channel_write(void* tx,const void* data,size_t len,size_t* n,uint32_t ms){
    assert(tx==&drv && drv.enabled && len && len%4==0 && ms>0 && ms<=500);
    auto pcm=static_cast<const int16_t*>(data);
    drv.writes.emplace_back(pcm,pcm+len/2);
    cancelAt(Cancel::write);
    *n=drv.fault==Fault::shortWrite?len-2:len;
    return drv.fault==Fault::write?-1:ESP_OK;
}

namespace {
void mp3(Bytes& data,int n=1){
    // Header only (MPEG-1 Layer III, 128 kbps, 44.1 kHz); no recorded payload.
    for(int i=0;i<n;i++){
        data.insert(data.end(),{0xff,0xfb,0x90,0});
        data.resize(data.size()+417-4);
    }
}
void aac(Bytes& data,int n=1,unsigned len=32){
    for(int i=0;i<n;i++){
        data.insert(data.end(),{0xff,0xf1,0x4c,uint8_t(0x40|(len>>11)),
                                uint8_t(len>>3),uint8_t((len<<5)|31),0xfc});
        data.resize(data.size()+len-7);
    }
}

struct Run {
    Buffers buffer{};
    Session s{};
    Options opt;
    Run(){
        reset();
        opt.bclk=4;opt.lrck=5;opt.dout=6;opt.volume=100;opt.light=true;
        s.ticket=generation.load();s.gpio=opt.gpio();s.storage=&buffer;s.fifo.mem=buffer.bytes;
    }
    void fill(const Bytes& data,uint32_t start=0){
        assert(data.size()<=s.fifo.length);
        s.fifo.played=start;s.fifo.received=start;
        for(size_t p=0;p<data.size();){
            auto len=std::min<size_t>(s.fifo.writable(),data.size()-p);
            assert(len);
            memcpy(s.fifo.next(),data.data()+p,len);
            s.fifo.received+=len;p+=len;
        }
    }
    const char* go(const Bytes& data,bool eof=true,uint32_t start=0){
        mix=opt.mixer();fill(data,start);s.eof=eof;
        auto error=s.pump();
        assert(!drv.enabled && !drv.allocated && drv.codec==Codec::none);
        assert(drv.opens.size()==size_t(drv.closes));
        return error;
    }
};
void transitions(){
    Run r;
    Bytes bytes={'I','D','3',4,0,0,0,0,1,2};
    bytes.resize(bytes.size()+130,0x20); // Synchsafe ID3 size and tag body
    mp3(bytes,2);aac(bytes,2,8191);mp3(bytes,2);
    assert(!r.go(bytes,true,UINT32_MAX-3)); // FIFO physical and uint32 wrap
    assert(r.s.ready && r.s.fifo.available()==0);
    assert((drv.opens==std::vector<Codec>{Codec::mp3,Codec::aac,Codec::mp3}));
    assert((drv.rates==std::vector<unsigned>{44100,48000,44100}));
    assert(drv.releases==3 && drv.writes.size()==6 && levels.load()!=0);
    for(const auto& block:drv.writes){
        assert(block.size()==6);
        for(int i=0;i<3;i++){
            assert(block[i*2]==block[i*2+1]);
            assert(std::abs(int(block[i*2])-Samples{400,-800,1200}[i])<=1);
        }
    }
}
void fragmented(){
    // Simulate short reads on every yield, including fragmented ID3 and
    // packets crossing the physical FIFO boundary while the producer runs.
    Bytes bytes={'I','D','3',4,0,0,0,4,0,0};
    bytes.resize(bytes.size()+65536,0xff);
    mp3(bytes,170);aac(bytes,2,8191);
    for(size_t chunk:{37u,2048u}){
        Run r;
        size_t pos=0;
        onDelay=[&](){
            auto& q=r.s.fifo;
            size_t n=std::min({bytes.size()-pos,chunk,size_t(q.writable())});
            memcpy(q.next(),bytes.data()+pos,n);
            q.received+=n;
            pos+=n;
            if(pos==bytes.size())r.s.eof=true;
        };
        assert(!r.go({},false));
        onDelay=nullptr;
        assert(r.s.ready && pos==bytes.size() && drv.writes.size()==172 && !r.s.fifo.available());
    }
}
void monoAndRecovery(){
    Bytes in;mp3(in,4);
    Run r;drv.mono=true;drv.maxOutput=true;
    assert(!r.go(in));
    for(const auto& block:drv.writes){
        assert(block.size()==8192);
        for(int16_t value:block)assert(std::abs(int(value)-800)<=1);
    }
    Run retry;drv.replies={ESP_AUDIO_ERR_FAIL,ESP_AUDIO_ERR_CONTINUE,ESP_AUDIO_ERR_DATA_LACK};
    assert(!retry.go(in) && drv.writes.size()==1 && drv.closes==2);
    Run mute;mute.opt.volume=0;
    assert(!mute.go(in) && levels==0);
    for(auto value:drv.writes.front())assert(value==0);
}
void errors(){
    Bytes in;aac(in,24);
    for(auto error:{Fault::open,Fault::decode,Fault::outputSize,Fault::channels,
                    Fault::bits,Fault::sampleRate,Fault::zero,Fault::partial,Fault::excess,
                    Fault::create,Fault::init,Fault::enable,
                    Fault::write,Fault::shortWrite}){
        Run r;drv.fault=error;
        auto text=r.go(in);
        assert(text && *text && !r.s.ready && levels==0);
        assert(drv.attempts<=21);
        if(error==Fault::decode || error==Fault::zero || error==Fault::partial || error==Fault::excess)
            assert(drv.attempts==21 && drv.writes.empty());
    }
    for(const auto& data:std::vector<Bytes>{
          {},{'I','D','3',4,0,0,0,0,0,128},{'I','D','3',4,0,0,1,0,0,0},
          {0xff,0xfb,0x90,0,0,0,0,0,0,0}, Bytes(65536,0x20)}){
        Run r;
        assert(r.go(data) && drv.attempts==0 && !r.s.ready);
    }
    Run stalled;now=UINT32_MAX-200;
    auto text=stalled.go({},false);
    assert(text && strstr(text,"звука") && drv.attempts==0);
}
void silentAlarm(){
    Bytes in;mp3(in,4);
    Run alarm;prebufferOnly=true;
    fake::onDelay=[](){
        assert(!drv.enabled && !drv.allocated && drv.writes.empty() && drv.attempts==0 && !levels);
        if(now>=3000)prebufferOnly=false;
    };
    assert(!alarm.go(in) && !drv.writes.empty());
    Run cancelled;prebufferOnly=true;
    fake::onDelay=[](){++generation;prebufferOnly=false;};
    cancelled.go(in);
    assert(drv.attempts==0 && !drv.enabled && drv.writes.empty());
    Run stalled;prebufferOnly=true;now=UINT32_MAX-17;
    assert(stalled.go(in) && drv.attempts==0 && drv.writes.empty());
}
void cancellation(){
    Bytes in;mp3(in,3);
    Run prebuffer;drv.cancel=Cancel::delay;
    prebuffer.go(in,false);
    assert(drv.attempts==0 && drv.writes.empty());
    Run interrupted;drv.cancel=Cancel::decode;
    interrupted.go(in);
    assert(drv.attempts==1 && drv.writes.empty() && levels==0);
    Run writing;drv.cancel=Cancel::write;
    writing.go(in);
    assert(drv.writes.size()==1 && levels==0 && !writing.s.ready);
    Run opened;drv.cancel=Cancel::enable;
    opened.go(in);
    assert(drv.writes.empty() && levels==0 && !opened.s.ready);
}
}
int main(){
    transitions();fragmented();monoAndRecovery();errors();silentAlarm();cancellation();
    std::cout<<"Radio Session::pump host checks passed. No stream or hardware used.\n";
}
