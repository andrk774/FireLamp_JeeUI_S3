#pragma once
#include <cstddef>
#include <cstdint>

constexpr int ESP_OK=0,I2S_NUM_1=1,I2S_ROLE_MASTER=1,I2S_DATA_BIT_WIDTH_16BIT=16,
              I2S_SLOT_MODE_STEREO=2,I2S_GPIO_UNUSED=-1;
using gpio_num_t=int;
using i2s_chan_handle_t=void*;
struct i2s_chan_config_t {
    int port,role,dma_desc_num=0,dma_frame_num=0;
    bool auto_clear=false;
};
struct i2s_std_config_t {
    unsigned clk_cfg;
    struct { int bits,channels; } slot_cfg;
    struct { int mclk,bclk,ws,dout,din; } gpio_cfg;
};
#define I2S_CHANNEL_DEFAULT_CONFIG(n,role) {n,role}
#define I2S_STD_CLK_DEFAULT_CONFIG(rate) (rate)
#define I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(bits,mode) {bits,mode}

int i2s_new_channel(const i2s_chan_config_t*,i2s_chan_handle_t*,i2s_chan_handle_t*);
int i2s_channel_init_std_mode(i2s_chan_handle_t,const i2s_std_config_t*);
int i2s_channel_enable(i2s_chan_handle_t);
int i2s_channel_disable(i2s_chan_handle_t);
int i2s_del_channel(i2s_chan_handle_t);
int i2s_channel_write(i2s_chan_handle_t,const void*,size_t,size_t*,uint32_t);
