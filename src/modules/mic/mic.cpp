/*
    This file is part of FireLamp_JeeUI.

    FireLamp_JeeUI is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    FireLamp_JeeUI is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with FireLamp_JeeUI.  If not, see <https://www.gnu.org/licenses/>.
*/

#ifdef LAMP_FEATURE_MIC

#include "mic.hpp"
#include "driver/gpio.h"
#include "audio.hpp"
#include <complex>
#ifdef FIRELAMP_PRO
#include "plus_audio.hpp"
#endif
#include "gpio_check.hpp"
#include "log.h"

#define MIC_SAMPLE_RATE   20480       // bin width is 40 Hz for 512 points FFT

#define MIC_TASK_STACK    4096
#define MIC_TASK_PRIO     tskIDLE_PRIORITY + 2
#define MIC_DB_RANGE      60.0f       // dynamic range mapped to 0-255 levels, dB
#define MIC_DB_TOP        -20.0f      // level that maps to max value at gain 1, dBFS
#define BEAT_RATIO        1.4f        // volume to average volume ratio to detect a beat
#define BEAT_HOLDOFF      200         // minimal interval between beats, ms

static constexpr const char* T_sck = "sck";
static constexpr const char* T_ws = "ws";
static constexpr const char* T_sd = "sd";
static constexpr const char* T_gain = "gain";
static constexpr const char* T_noise = "noise";

#include "gear_fft.hpp"
using gear_fft::cplx;
void MicI2S::load_cfg(JsonVariantConst cfg){
  bool running = _task_h;
  stop();
  _cfg.sck = cfg[T_sck] | -1;
  _cfg.ws = cfg[T_ws] | -1;
  _cfg.sd = cfg[T_sd] | -1;
  _cfg.window = gear_fft::samples(cfg["window"] | 512u);
  _cfg.right = cfg["right"] | false;
  _cfg.gain = std::clamp<uint32_t>(cfg[T_gain] | 8U, 1U, 64U);
  _cfg.noise = std::clamp<uint32_t>(cfg[T_noise] | 10U, 0U, 100U);
  if (running) start();
}

void MicI2S::generate_cfg(JsonVariant cfg) const {
  cfg[T_sck] = _cfg.sck;
  cfg[T_ws] = _cfg.ws;
  cfg[T_sd] = _cfg.sd;
  cfg["window"] = _cfg.window;
  cfg["right"] = _cfg.right;
  cfg[T_gain] = _cfg.gain;
  cfg[T_noise] = _cfg.noise;
}

void MicI2S::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_mic", "🎤 Микрофон I2S");
  interf->comment("Цифровой I2S микрофон (INMP441, SPH0645 и т.п.) для звуковых эффектов. Левый канал по умолчанию (L/R к GND). -1 - вывод не используется.");
  interf->number_constrained(T_sck, _cfg.sck, "GPIO SCK (BCLK)", 1, -1, 48);
  interf->number_constrained(T_ws, _cfg.ws, "GPIO WS (LRCL)", 1, -1, 48);
  interf->number_constrained(T_sd, _cfg.sd, "GPIO SD (DOUT)", 1, -1, 48);
  interf->select("window", _cfg.window, "Окно FFT · задержка набора");
    interf->option(256, "256 · 12,5 мс");
    interf->option(512, "512 · 25 мс");
    interf->option(1024, "1024 · 50 мс");
  interf->json_section_end();
  interf->checkbox("right", _cfg.right, "Правый канал I2S (L/R к 3,3 В)");
  interf->range(T_gain, static_cast<int>(_cfg.gain), 1, 64, 1, "Усиление");
  interf->range(T_noise, static_cast<int>(_cfg.noise), 0, 100, 1, "Порог шума, %");
  mkEmbUIpage_footer(interf);
}

void MicI2S::start(){
  if (_task_h) return;
  if (_cfg.sck < 0 || _cfg.ws < 0 || _cfg.sd < 0){
    LOGW(T_mic, println, "gpios are not set");
    return;
  }
  if (_cfg.sck == _cfg.ws || _cfg.sck == _cfg.sd || _cfg.ws == _cfg.sd ||
      !GPIO_IS_VALID_OUTPUT_GPIO(_cfg.sck) || !GPIO_IS_VALID_OUTPUT_GPIO(_cfg.ws)){
    LOGE(T_mic, println, "I2S requires three distinct GPIOs and two outputs");
    return;
  }
  if (!gpio_usable(_cfg.sck) || !gpio_usable(_cfg.ws) || !gpio_usable(_cfg.sd)){
    LOGE(T_mic, println, "gpios are not usable");
    return;
  }

  // I2S0 is used explicitly: on ESP32 HUB75 driver takes I2S1 via direct register access, so I2S driver is not aware of it
  i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
  if (i2s_new_channel(&chan_cfg, NULL, &_rx) != ESP_OK){
    LOGE(T_mic, println, "can't allocate I2S channel");
    return;
  }

  i2s_std_config_t std_cfg{};
  std_cfg.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(MIC_SAMPLE_RATE);
  std_cfg.slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO);
  std_cfg.slot_cfg.slot_mask = _cfg.right ? I2S_STD_SLOT_RIGHT : I2S_STD_SLOT_LEFT;
  std_cfg.gpio_cfg.mclk = I2S_GPIO_UNUSED;
  std_cfg.gpio_cfg.bclk = static_cast<gpio_num_t>(_cfg.sck);
  std_cfg.gpio_cfg.ws = static_cast<gpio_num_t>(_cfg.ws);
  std_cfg.gpio_cfg.dout = I2S_GPIO_UNUSED;
  std_cfg.gpio_cfg.din = static_cast<gpio_num_t>(_cfg.sd);

  if (i2s_channel_init_std_mode(_rx, &std_cfg) != ESP_OK || i2s_channel_enable(_rx) != ESP_OK){
    LOGE(T_mic, println, "I2S init failed");
    i2s_del_channel(_rx);
    _rx = nullptr;
    return;
  }

  _run = true;
  if(ESP.getMaxAllocHeap()<_cfg.window*16+MIC_TASK_STACK+4096 ||
     xTaskCreate(MicI2S::_task, "mic", MIC_TASK_STACK, this, MIC_TASK_PRIO, &_task_h)!=pdPASS){
    _run=false;
    stop();
    LOGE(T_mic, println, "Insufficient memory for microphone");
    return;
  }
  LOGI(T_mic, printf, "started, sck:%d ws:%d sd:%d\n", _cfg.sck, _cfg.ws, _cfg.sd);
}

void MicI2S::stop(){
  if (_task_h){
    _run = false;
    for (int i = 0; _task_h && i != 100; ++i)
      vTaskDelay(pdMS_TO_TICKS(20));
  }
  if (_rx){
    i2s_channel_disable(_rx);
    i2s_del_channel(_rx);
    _rx = nullptr;
  }
}

void MicI2S::_loop(){
  const unsigned MIC_FFT_SIZE=_cfg.window;
  std::vector<int32_t> raw(MIC_FFT_SIZE);
  std::vector<cplx> buf(MIC_FFT_SIZE);
  std::vector<float> window(MIC_FFT_SIZE);
  for (size_t i = 0; i != MIC_FFT_SIZE; ++i)
    window[i] = gear_fft::hann(i,MIC_FFT_SIZE);     // Hann window

  // log-spaced band edges in FFT bins, from ~80 Hz to ~8 kHz
  std::array<size_t, audio::BANDS + 1> edges;
  for (size_t b = 0; b <= audio::BANDS; ++b)
    edges[b] = gear_fft::edge(b,MIC_FFT_SIZE);

  const float fullscale = 8388608.0f * MIC_FFT_SIZE / 4;   // 24 bit sample amplitude, Hann window gain
  float dc{0}, avg_vol{0};
  uint32_t last_beat{0};
  audio::AudioData d;

  // map level in dBFS to 0-255 with gain and noise floor applied
  auto level = [this](float dbfs) -> uint8_t {
    float db = dbfs + 20.0f * log10f(_cfg.gain) - MIC_DB_TOP + MIC_DB_RANGE;
    float v = constrain(db / MIC_DB_RANGE, 0.0f, 1.0f) * 255;
    return v < _cfg.noise * 2.55f ? 0 : v;
  };

#ifdef FIRELAMP_PRO
  bool running=true;
  gear::micRunning=true;
#endif
  while (_run){
#ifdef FIRELAMP_PRO
    if(!gear::needsAudio(millis(),plus50::calibrate.load()!=0)){
      if(running && i2s_channel_disable(_rx)==ESP_OK){
        running=false;gear::micRunning=false;audio::set({});
        dc=avg_vol=0;d={};
      }
      vTaskDelay(pdMS_TO_TICKS(50));
      continue;
    }
    if(!running){
      if(i2s_channel_enable(_rx)!=ESP_OK){vTaskDelay(pdMS_TO_TICKS(100));continue;}
      running=true;gear::micRunning=true;
    }
#endif
    size_t got = 0;
    if (i2s_channel_read(_rx, raw.data(), raw.size() * sizeof(int32_t), &got, pdMS_TO_TICKS(200)) != ESP_OK || got != raw.size() * sizeof(int32_t)){
      ++d.missed;
      continue;
    }

    // convert to 24 bit samples, remove DC offset, calculate RMS
    double sq{0};
    float peak=0;
    for (size_t i = 0; i != MIC_FFT_SIZE; ++i){
      float s = static_cast<float>(raw[i] >> 8);
      peak = std::max(peak, fabsf(s));
      dc += (s - dc) * 0.001f;
      s -= dc;
      sq += s * s;
      buf[i] = cplx(s * window[i], 0);
    }
    d.peak = static_cast<uint8_t>(peak * (255.0f/8388608.0f));
    if (peak >= 8388607.0f) ++d.clipped;
    float rms = sqrtf(sq / MIC_FFT_SIZE);
    uint8_t vol = level(20.0f * log10f(rms / 8388608.0f + 1e-9f));
    d.volume = std::max<uint8_t>(vol, d.volume * 0.8f);

    // beat detection
    avg_vol += (vol - avg_vol) * 0.05f;
    d.beat = vol > avg_vol * BEAT_RATIO && vol > 32 && millis() - last_beat > BEAT_HOLDOFF;
    if (d.beat) last_beat = millis();

    gear_fft::fft(buf);
    for (size_t b = 0; b != audio::BANDS; ++b){
      float m{0};
      for (size_t k = edges[b]; k < edges[b+1] && k < MIC_FFT_SIZE / 2; ++k)
        m = std::max(m, std::abs(buf[k]));
      uint8_t v = level(20.0f * log10f(m / fullscale + 1e-9f));
      // fast attack, slow decay
#ifdef FIRELAMP_PRO
      d.bands[b]=gear_fft::smooth(d.bands[b],v,gear::cfg[gear::attack],gear::cfg[gear::decay]);
#else
      d.bands[b] = std::max<uint8_t>(v, d.bands[b] * 0.85f);
#endif
    }

    d.timestamp = millis();
#ifdef FIRELAMP_PRO
    auto processed=d;
    plus50::windowSamples=MIC_FFT_SIZE;
    plus50::analyse(processed);
    audio::set(processed);
#else
    audio::set(d);
#endif
  }
#ifdef FIRELAMP_PRO
  gear::micRunning=false;
  audio::set({});
#endif
  // FreeRTOS task deletion does not unwind C++ local vectors.
  std::vector<int32_t>().swap(raw);
  std::vector<cplx>().swap(buf);
  std::vector<float>().swap(window);
  _task_h = nullptr;
  vTaskDelete(NULL);
}

#endif  // LAMP_FEATURE_MIC
