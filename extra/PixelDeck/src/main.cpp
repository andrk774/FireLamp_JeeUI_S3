// Dedicated S3 fixture. Commands are finite, require a physical arm input and
// never address the main FireLamp controller. See doc/PIXELDECK.md.
#include <Arduino.h>
#include <Wire.h>
#include <driver/spi_master.h>
#include "pixel.h"

namespace {
using namespace pixel;
constexpr int gatePin=4, enablePin=5, armPin=6, photoPin=7;
constexpr int dataPin=18, mosiPin=11, clockPin=12, writePin=13;
constexpr int eeprom=0x50;
bool ready=false;
bool armed(){return digitalRead(armPin)==LOW;}

bool readBytes(uint8_t *out) {
    Wire.beginTransmission(eeprom);
    Wire.write(0);Wire.write(0);
    if(Wire.endTransmission(false)!=0 || Wire.requestFrom(uint8_t(eeprom),size_t(profileSize))!=profileSize)
        return false;
    for(int i=0;i<profileSize;i++)out[i]=Wire.read();
    return true;
}
bool storeBlank(const Profile &p) {
    uint8_t bytes[profileSize],next[profileSize];
    if(!armed()||digitalRead(writePin)||!pack(p,next)||!readBytes(bytes))return false;
    for(uint8_t b:bytes)if(b!=255)return false;
    Wire.beginTransmission(eeprom);
    Wire.write(0);Wire.write(0);
    Wire.write(next,profileSize);
    if(Wire.endTransmission()!=0)return false;
    delay(12);
    return readBytes(bytes)&&memcmp(bytes,next,profileSize)==0;
}
bool profile(Profile &out) {
    uint8_t bytes[profileSize];
    if(!readBytes(bytes)||!parse(bytes,out))return false;
    Serial.printf("profile %u RGB = %u %u %u\n",out.id,out.r,out.g,out.b);
    return true;
}

rmt_data_t wave[32*count];
GRBW leds[count];
bool rgbw=false;
bool push() {
    size_t index=0;
    for(auto led:leds) {
        uint8_t values[]={led.g,led.r,led.b,led.w};
        for(int c=0;c<(rgbw?4:3);c++) {
            for(int bit=7;bit>=0;bit--) {
                // 20 MHz ticks. WS281x 0.35/0.80 us, SK6812 0.30/0.60 us.
                int high=(values[c]&(1<<bit))?(rgbw?12:16):(rgbw?6:7);
                auto &s=wave[index++];
                s.level0=1;s.duration0=high;
                s.level1=0;s.duration1=25-high;
            }
        }
    }
    bool ok=rmtWrite(dataPin,wave,index,20);
    delayMicroseconds(400);
    return ok;
}

struct Power {
    void buffer(bool on){digitalWrite(enablePin,on);}
    void power(bool on){digitalWrite(gatePin,on);}
    void pause(unsigned ms){delay(ms);}
    bool black() {
        memset(leds,0,sizeof(leds));
        return push();
    }
    bool start(bool w) {
        if(!ready||!armed())return false;
        rgbw=w;
        buffer(false);
        power(true);delay(50);
        if(!armed()){power(false);return false;}
        buffer(true);
        if(!black()){shutdown(*this);return false;}
        return true;
    }
} pins;

// Use an external comparator with positive logic. Latch the first rising edge,
// not a PWM average. A dark settling interval separates consecutive slots.
portMUX_TYPE photoMux=portMUX_INITIALIZER_UNLOCKED;
volatile bool seen=false;
volatile uint32_t edgeAt=0;
void ARDUINO_ISR_ATTR sense(){
    portENTER_CRITICAL_ISR(&photoMux);
    if(!seen) {edgeAt=micros();seen=true;}
    portEXIT_CRITICAL_ISR(&photoMux);
}

void photodiode(uint8_t id) {
    if(!pins.start(false))return;
    unsigned measured=0;
    uint32_t latency=0;
    bool ok=true;
    delay(35);
    for(unsigned i=0;i<11;i++) {
        if(!armed()||digitalRead(photoPin)){ok=false;break;}
        leds[0].g=markerBit(id,i)?maxLevel:0;
        portENTER_CRITICAL(&photoMux);
        uint32_t command=micros();
        seen=false;
        portEXIT_CRITICAL(&photoMux);
        if(!push()){ok=false;break;}
        delay(30);
        portENTER_CRITICAL(&photoMux);
        bool pulse=seen;
        uint32_t delta=edgeAt-command;
        portEXIT_CRITICAL(&photoMux);
        if(pulse) {
            measured|=1<<i;
            if(i==0)latency=delta;
        }
        if(!pins.black()){ok=false;break;}
        delay(25);
    }
    ok=shutdown(pins)&&ok;
    int decoded=markerID(measured);
    if(!ok||decoded!=id||latency<450||latency>32000)
        Serial.printf("invalid optical sample decoded=%d\n",decoded);
    else Serial.printf("frame=%u first_edge_us=%lu\n",id,(unsigned long)latency);
}

void sweep(const char *model,bool useProfile) {
    Profile p;
    if(useProfile&&!profile(p)){Serial.println("profile unavailable");return;}
    if(!pins.start(strcmp(model,"SK6812")==0))return;
    bool ok=true;
    int observed=-1;
    unsigned completed=0;
    // Synchronize with pixel_probe.py. A detector on the final pixel can
    // locate its active slot even if an alternate data path shifts the chain.
    for(int j=0;j<20&&armed();j++)delay(50);
    for(int i=0;i<count&&armed();i++) {
        memset(leds,0,sizeof(leds));
        leds[i]=convert(18,18,18,p,rgbw);
        portENTER_CRITICAL(&photoMux);
        seen=false;
        portEXIT_CRITICAL(&photoMux);
        if(!push()){ok=false;break;}
        Serial.printf("%s pixel %d\n",model,i+1);
        for(int j=0;j<5&&armed();j++)delay(50);
        portENTER_CRITICAL(&photoMux);
        const bool detected=seen;
        portEXIT_CRITICAL(&photoMux);
        if(detected)observed=observed==-1?i+1:-2;
        if(!pins.black()){ok=false;break;}
        for(int j=0;j<4&&armed();j++)delay(50);
        ++completed;
    }
    ok=shutdown(pins)&&ok;
    if(ok&&completed==count)Serial.printf("%s sweep complete, optical_slot=%d\n",model,observed);
    else Serial.println("sweep interrupted");
}

Lease lease;
bool paired=false;
uint32_t beginPair=0;
void endPair() {
    if(!paired)return;
    paired=false;
    if(!shutdown(pins))Serial.println("black frame failed");
    Serial.println("pair stopped");
}
void pairTick() {
    static unsigned prior=0;
    if(!paired){prior=0;return;}
    uint32_t now=millis();
    if(!armed()||now-beginPair>=30000){endPair();return;}
    unsigned level=lease.level(now);
    if(level==prior)return;
    for(auto &p:leds)p=convert(level,level,level,Profile{},false);
    if(!push()){endPair();return;}
    prior=level;
    Serial.printf("cap=%u mA level=%u\n",lease.limit(now),level);
}

DMA_ATTR uint8_t buffers[2][400];
bool clockRun(spi_device_handle_t device,unsigned length) {
    unsigned long renderTotal=0, wallTotal=0;
    size_t n=apa(buffers[0],length,0);
    for(int i=0;i<64;i++) {
        if(!armed())return false;
        spi_transaction_t tx={};
        tx.length=n*8;
        tx.tx_buffer=buffers[i%2];
        uint32_t start=micros();
        if(spi_device_queue_trans(device,&tx,10)!=ESP_OK)return false;
        uint32_t clocked=micros();
        apa(buffers[1-i%2],length,i+1);
        renderTotal+=micros()-clocked;
        spi_transaction_t *done=nullptr;
        if(spi_device_get_trans_result(device,&done,portMAX_DELAY)!=ESP_OK||done!=&tx)return false;
        wallTotal+=micros()-start;
        delay(1);
    }
    Serial.printf("APA102 length=%u bytes=%u avg_render_us=%.2f avg_cycle_us=%.2f\n",
                  length,unsigned(n),renderTotal/64.,wallTotal/64.);
    return true;
}
struct ClockPower {
    spi_device_handle_t device;
    bool black() {
        spi_transaction_t tx={};
        tx.length=8*apa(buffers[0],maxLength,maxLength);
        buffers[0][6]=0;
        tx.tx_buffer=buffers[0];
        return spi_device_transmit(device,&tx)==ESP_OK;
    }
    void pause(unsigned ms){pins.pause(ms);}
    void power(bool on){pins.power(on);}
    void buffer(bool on){pins.buffer(on);}
};
void clocks() {
    spi_bus_config_t b={};
    b.mosi_io_num=mosiPin;b.sclk_io_num=clockPin;
    b.miso_io_num=b.quadwp_io_num=b.quadhd_io_num=-1;
    b.max_transfer_sz=400;
    spi_device_interface_config_t d={};
    d.clock_speed_hz=1000000;d.mode=0;d.spics_io_num=-1;d.queue_size=1;
    if(spi_bus_initialize(SPI2_HOST,&b,SPI_DMA_CH_AUTO)!=ESP_OK){Serial.println("SPI unavailable");return;}
    ClockPower cp={};
    bool good=false;
    if(spi_bus_add_device(SPI2_HOST,&d,&cp.device)==ESP_OK) {
        if(armed()) {
            pins.power(true);delay(50);
            if(armed())pins.buffer(true);
            good=armed()&&cp.black()&&clockRun(cp.device,24)&&cp.black()&&clockRun(cp.device,maxLength);
            good=shutdown(cp)&&good;
        }
        spi_bus_remove_device(cp.device);
    }
    spi_bus_free(SPI2_HOST);
    Serial.println(good?"SPI complete":"SPI aborted");
}

// Bound and validate serial input before interpreting a hardware command.
bool number(const char *text,unsigned high,unsigned &out) {
    out=0;
    if(!text||!*text)return false;
    while(*text) {
        char c=*text++;
        if(c<'0'||c>'9')return false;
        out=out*10+c-'0';
        if(out>high)return false;
    }
    return true;
}
void command(char *line) {
    char *args[6]={};
    int n=0;
    for(char *part=strtok(line," ");part;part=strtok(nullptr," ")) {
        if(n==6)return;
        args[n++]=part;
    }
    if(!n)return;
    const char *cmd=args[0];
    if(!strcmp(cmd,"STOP")){endPair();return;}
    if(!strcmp(cmd,"IDENTIFY")&&n==1) {
        Serial.println(armed()&&ready&&!paired?"PIXELDECK ready 1":"PIXELDECK unavailable");
        return;
    }
    if(!armed()){Serial.println("not armed");return;}
    unsigned value;
    if(paired) {
        if(n!=2||strcmp(cmd,"LIMIT")||!number(args[1],hardMA,value)||!lease.offer(value,millis()))
            Serial.println("invalid lease");
        else Serial.println("lease accepted");
        return;
    }
    if(n==1&&!strcmp(cmd,"APA102"))clocks();
    else if(n==1&&!strcmp(cmd,"PAIR")) {
        if(pins.start(false)) {
            paired=true;lease=Lease{};beginPair=millis();
            Serial.println("pair ready");
        }
    }
    else if(n==2&&!strcmp(cmd,"PHOTO")&&number(args[1],255,value))photodiode(value);
    else if(n==1&&(!strcmp(cmd,"WS2813")||!strcmp(cmd,"WS2812B")||!strcmp(cmd,"SK6812")))
        sweep(cmd,false);
    else if(n==1&&!strcmp(cmd,"PROFILE"))sweep("WS2812B",true);
    else if(n==5&&!strcmp(cmd,"STORE")) {
        unsigned a[4];
        for(int i=0;i<4;i++)if(!number(args[i+1],i?100:65535,a[i]))return;
        Profile p={uint16_t(a[0]),uint8_t(a[1]),uint8_t(a[2]),uint8_t(a[3])};
        Serial.println(storeBlank(p)?"stored":"write refused");
    } else Serial.println("unknown command");
}
}

void setup() {
    Serial.begin(115200);
    for(int pin:{gatePin,enablePin}){pinMode(pin,OUTPUT);digitalWrite(pin,LOW);}
    pinMode(armPin,INPUT_PULLUP);pinMode(writePin,INPUT_PULLUP);
    pinMode(photoPin,INPUT_PULLDOWN);
    attachInterrupt(photoPin,sense,RISING);
    ready=rmtInit(dataPin,RMT_TX_MODE,RMT_MEM_NUM_BLOCKS_2,20000000)&&rmtSetEOT(dataPin,0);
    Wire.begin(8,9,100000);Wire.setTimeOut(20);
    Serial.println(ready?"PIXELDECK 1":"RMT unavailable");
}

void loop() {
    static char line[64];
    static size_t n=0;
    static bool bad=false;
    for(int i=0;i<64&&Serial.available();i++) {
        int c=Serial.read();
        if(c=='\n') {
            if(!bad) {line[n]=0;command(line);}
            n=0;bad=false;
        } else if(c!='\r') {
            if(n>=sizeof(line)-1||c<32||c>126)bad=true;
            else line[n++]=char(c);
        }
    }
    pairTick();
    delay(2);
}
