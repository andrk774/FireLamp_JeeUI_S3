/*
    This file is a part of FireLamp_JeeUI project
    https://github.com/vortigont/FireLamp_JeeUI

    Copyright © 2023-2024 Emil Muratov (Vortigont)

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

  (Этот файл — часть FireLamp_JeeUI.

   FireLamp_JeeUI - свободная программа: вы можете перераспространять ее и/или
   изменять ее на условиях Стандартной общественной лицензии GNU в том виде,
   в каком она была опубликована Фондом свободного программного обеспечения;
   либо версии 3 лицензии, либо (по вашему выбору) любой более поздней
   версии.

   FireLamp_JeeUI распространяется в надежде, что она будет полезной,
   но БЕЗО ВСЯКИХ ГАРАНТИЙ; даже без неявной гарантии ТОВАРНОГО ВИДА
   или ПРИГОДНОСТИ ДЛЯ ОПРЕДЕЛЕННЫХ ЦЕЛЕЙ. Подробнее см. в Стандартной
   общественной лицензии GNU.

   Вы должны были получить копию Стандартной общественной лицензии GNU
   вместе с этой программой. Если это не так, см.
   <https://www.gnu.org/licenses/>.)
*/

/*

An object file for LED output devices, backends and buffers
*/

#include "health.hpp"
#include "display.hpp"
#ifdef FIRELAMP_PRO
#include "studio_frame.hpp"
#include "gear_frame.hpp"
static gear::Output frameOutput;
#endif
#include "gear_logic.hpp"
#include "devices.h"
#include "embuifs.hpp"
#include "char_const.h"
#include "ESP32-HUB75-MatrixPanel-I2S-DMA.h"
#include "gpio_check.hpp"
#include "driver/gpio.h"
#include "log.h"

#define FASTLED_VOLTAGE         5
#define FASTLED_MIN_CURRENT     1000
#define DEFAULT_I2S_CLOCK_RATE  8000000

bool LEDDisplay::start(){
    if (_dengine) return true;   // Overlay engine already running
    LOGI("Display", println, "Starting display");

    JsonDocument doc;
    // if config can't be loaded, then just quit, 'cause we need at least an engine type to run
    if (embuifs::deserializeFile(doc, TCONST_fcfg_display)) return false;

    // a shortcut for hub75 testing
    if (doc[T_display_type] == static_cast<int>(engine_t::hub75))
        return _start_hub75(doc);

    return _start_rmt(doc);
}

bool LEDDisplay::_start_rmt(const JsonDocument& doc){
    if (_dengine) return true;  // RMT already running

    LOGI(T_Display, println, "starting RMT engine");

    // shortcut
    JsonVariantConst o = doc[T_ws2812];

    if (o == nullptr) return false;    // no object with stripe config

    if (!fitsStripe(o[T_width],o[T_height],o[T_wcnt],o[T_hcnt])) return false;
    // load gpio value, if defined
    int gpio = o[T_mx_gpio] | -1;
    setGPIO(gpio);

    setColorOrder(o[T_col_order]);

    // set current, if defined
    setCurrentLimit(o[T_CLmt] | FASTLED_CURRENT_LIMIT);

    // load canvas topology
    tiles.setTileDimensions(
        o[T_width],
        o[T_height],
        o[T_wcnt],
        o[T_hcnt]
    );

    // matrix layout
    tiles.setLayout( o[T_snake], o[T_vertical], o[T_vflip], o[T_hflip] );
    // tiles layout
    tiles.tileLayout.setLayout(o[T_tsnake], o[T_tvertical], o[T_tvflip], o[T_thflip]);

    return _start_rmt_engine();
}

bool LEDDisplay::_start_rmt_engine(){
  // RMT engine setup
  if (_gpio == -1){
      LOGW(T_Display, println, "Won't run on GPIO -1");
      return false;      // won't run on disabled pin
  }
  if (!gpio_usable(_gpio) || !GPIO_IS_VALID_OUTPUT_GPIO(_gpio)){
      LOGE(T_Display, printf, "GPIO %d is not usable\n", _gpio);
      return false;
  }

  LOGD(T_Display, printf, "run on GPIO %d\n", _gpio);

  // create new led strip object using our configured pin
  _dengine = new ESP32RMTDisplayEngine(_gpio, _color_ordr, tiles.canvas_w() * tiles.canvas_h());

  // attach buffer to an object that will perform matrix layout trasformation on buffer access
  if (!_canvas){
      _canvas = std::make_shared< LedFB<CRGB> >(tiles.canvas_w(), tiles.canvas_h(), _dengine->getBuffer());
      _canvas->setRemapFunction( [this](unsigned w, unsigned h, unsigned x, unsigned y) -> size_t { return this->tiles.transpose(w, h, x, y); } );
    _gfx = std::make_shared< LedFB_GFX >(_canvas);
  }

  brightness(_brt);   // reset FastLED brightness level

  print_stripe_cfg();

  return true;
}

bool LEDDisplay::_start_hub75(const JsonDocument& doc){
  // do not mess with existing engine
  if (_dengine) return false;
    _etype = engine_t::hub75;


    // shortcut to hub75 config object
    JsonVariantConst o = doc[T_hub75];

    // check if config is empty
    if (o.isNull() || !o.size())
        return false;

    if (!fitsStripe(o[T_width],o[T_height],1,1) || o[T_height].as<unsigned>()%2) return false;
#ifdef FIRELAMP_PRO
    unsigned bits=o[T_color_depth] | 6u;
    unsigned maxDepth=gear::dmaDepth(o[T_width],o[T_height],bits,
        heap_caps_get_free_size(MALLOC_CAP_DMA),heap_caps_get_largest_free_block(MALLOC_CAP_DMA));
    gear::clockHz=unsigned(o[T_clk_rate] | DEFAULT_I2S_CLOCK_RATE);
    gear::dma=gear::dmaBytes(o[T_width],o[T_height],bits);
    gear::depth=maxDepth;
    if(bits<2 || maxDepth<bits){
      LOGE(T_Display, printf, "HUB75: DMA insufficient, try depth %u\n", maxDepth);
      return false;
    }
#endif
    tiles.setTileDimensions(o[T_width], o[T_height], 1, 1);

    // HUB75 config struct
    HUB75_I2S_CFG::i2s_pins _pins{ o[T_R1], o[T_G1], o[T_B1], o[T_R2], o[T_G2], o[T_B2],
                                    o[T_A], o[T_B], o[T_C], o[T_D], o[T_E],
                                    o[T_LAT], o[T_OE], o[T_CLK]
    };

    HUB75_I2S_CFG mxconfig(
                        o[T_width], o[T_height],
                        1,                                                              // chain length
                        _pins,                                                          // pin mapping
                        static_cast<HUB75_I2S_CFG::shift_driver>( o[T_shift_drv] ),     // driver chip
			                  HUB75_I2S_CFG::line_driver::TYPE138,                            // default
                        false,                                                          // double buff (we do not need it)
                        static_cast<HUB75_I2S_CFG::clk_speed>( o[T_clk_rate] | DEFAULT_I2S_CLOCK_RATE ),
                        o[T_lat_blank] | 2,
                        o[T_clk_phase],
                        o[T_min_refresh] | 60,
                        o[T_color_depth] | 6
    );

    // check if panel size not a zero
    if (!mxconfig.mx_width || !mxconfig.mx_height) return false;

    uint64_t outputs=0;
    // unused pins are set to -1
    for (int p : { _pins.r1, _pins.g1, _pins.b1, _pins.r2, _pins.g2, _pins.b2, _pins.a, _pins.b, _pins.c, _pins.d, _pins.e, _pins.lat, _pins.oe, _pins.clk }){
        if (p >= 0 && (!gpio_usable(p) || !GPIO_IS_VALID_OUTPUT_GPIO(p) || (outputs & (1ULL << p)))){
            LOGE(T_Display, printf, "HUB75: GPIO %d is not usable\n", p);
            return false;
        }
        if (p >= 0) outputs |= 1ULL << p;
    }

    _dengine = new ESP32HUB75_DisplayEngine(mxconfig);

    // attach buffer to an object that will perform matrix layout trasformation on buffer access
    _canvas = std::make_shared< LedFB<CRGB> >(o[T_width], o[T_height], _dengine->getBuffer());
    // this is a simple flat matrix so I use default 2D transformation
    _gfx = std::make_shared< LedFB_GFX >(_canvas);

    brightness(_brt);   // reset brightness level

#ifdef LAMP_FEATURE_PWRLIMIT
    _pwr_full = o[T_pwr_full] | 0;
    _pwr_limit = o[T_pwr_limit] | 0;
#ifdef FIRELAMP_PRO
    gear::panelFull=_pwr_full;gear::panelCap=_pwr_limit;
#endif
#endif

    return true;
}

/*
std::shared_ptr< LedFB<uint16_t> > LEDDisplay::getOverlay(){
  auto instance = _ovr.lock();

  // if engine or canvas does not exist (yet) just return empty obj here
  if (!_dengine || !_canvas)
    return instance;

  if (!instance){
    // no overlay exist at the moment, let's create one
    //instance = std::make_shared< LedFB<CRGB> >(tiles.canvas_w(), tiles.canvas_h(), _dengine->getOverlay());
    instance = std::make_shared< LedFB<uint16_t> >( tiles.canvas_w(), tiles.canvas_h(), std::make_shared<PixelDataBuffer<uint16_t>>(tiles.canvas_w() * tiles.canvas_h()) );

    if (_etype == engine_t::ws2812){
        // set topology mapper
        instance->setRemapFunction( [this](unsigned w, unsigned h, unsigned x, unsigned y) -> size_t { return this->tiles.transpose(w, h, x, y); } );
    }

    // add instance watcher
    _ovr = instance;
  }
  return instance;
}
*/

bool LEDDisplay::fitsStripe(unsigned w,unsigned h,unsigned nx,unsigned ny) const {
    if(_canvas && w && h && nx && ny && w<=32767 && h<=32767 &&
       nx<=32767 && ny<=32767 && w*nx==_canvas->w() && h*ny==_canvas->h())return true;
    return gear::fits(w,h,nx,ny,ESP.getMaxAllocHeap());
}

void LEDDisplay::updateStripeLayout(uint16_t w, uint16_t h, uint16_t wcnt, uint16_t hcnt,
                            bool snake, bool vert, bool vmirr, bool hmirr,
                            bool tsnake, bool tvert, bool tvmirr, bool thmirr){

    if (_etype == engine_t::hub75) return;   // no resize for HUB75 driver

    if(!fitsStripe(w,h,wcnt,hcnt))return;
    if(!_dengine)tiles.setTileDimensions(w,h,wcnt,hcnt);
    tiles.setLayout(snake, vert, vmirr, hmirr);
    tiles.tileLayout.setLayout(tsnake, tvert, tvmirr, thmirr);

    // start rmt, if has not been started yet
    if (!_dengine && !_start_rmt_engine()){
        LOG(println, "can't start RMT engine");
    }

    // check if I really need to resize LED buffer
    if (w != tiles.tile_w() || h != tiles.tile_h() || wcnt != tiles.tile_wcnt() || hcnt != tiles.tile_hcnt()){
        if (!_dengine) return;  // no engine running

        _dengine->clear();
        if(!_canvas->resize(w*wcnt, h*hcnt))return;
        //auto instance = _ovr.lock();
        //if (instance) instance->resize(w*wcnt, h*hcnt);
        tiles.setTileDimensions(w, h, wcnt, hcnt);
    }
    print_stripe_cfg();
}

uint8_t LEDDisplay::brightness(uint8_t brt){
    _brt = brt;
    uint8_t b = _brt_dimmed();
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_PWRLIMIT)
    // Upward changes on a continuously scanned HUB75 must pass through
    // the frame limiter before touching its live brightness register.
    if(!brt)++gear::resetBanks;
    gear::refresh=true;
    if (b>_brt_applied)return brt;
#endif
#ifdef LAMP_FEATURE_PWRLIMIT
    _brt_applied = b;
#endif
    if (_dengine) _dengine->brightness(b);
    return brt;
};

uint8_t LEDDisplay::brightness(){
  return _brt;
}

void LEDDisplay::setDimmer(uint8_t div){
  _dim = div ? div : 1;
  brightness(_brt);
}

void LEDDisplay::print_stripe_cfg(){
    LOGD(T_Display, printf, "Stripe layout W=%dx%d, H=%dx%d\n", tiles.tile_w(), tiles.tile_wcnt(), tiles.tile_h(), tiles.tile_hcnt() );
    LOGD(T_Display, printf, "Matrix: snake:%o, vert:%d, vflip:%d, hflip:%d\n", tiles.snake(), tiles.vertical(), tiles.vmirror(), tiles.hmirror() );
    LOGD(T_Display, printf, "Tiles: snake:%o, vert:%d, vflip:%d, hflip:%d\n", tiles.tileLayout.snake(), tiles.tileLayout.vertical(), tiles.tileLayout.vmirror(), tiles.tileLayout.hmirror() );
}

void LEDDisplay::setCurrentLimit(uint32_t i){
    // The FastLED global power scaler can divide by zero at a zero
    // budget and zero demand. Preserve any positive low user limit.
    fastled_current_limit = i ? std::min<uint32_t>(i,16000) : FASTLED_CURRENT_LIMIT;
    FastLED.setMaxPowerInVoltsAndMilliamps(FASTLED_VOLTAGE, fastled_current_limit);
}

void LEDDisplay::setColorOrder(int order){

    EOrder c_order;

    switch(order){
        case 1 :
            c_order = RBG;
            break;
        case 2 :
            c_order = GRB;
            break;
        case 3 :
            c_order = GBR;
            break;
        case 4 :
            c_order = BRG;
            break;
        case 5 :
            c_order = BGR;
            break;
        default :
            c_order = RGB;
    };

    _color_ordr = c_order;
}

int LEDDisplay::getColorOrder() const {
    // return an index in the same notation as setColorOrder() accepts (WebUI selector value)
    switch(_color_ordr){
        case RBG :
            return 1;
        case GRB :
            return 2;
        case GBR :
            return 3;
        case BRG :
            return 4;
        case BGR :
            return 5;
        default :
            return 0;
    };
}

void LEDDisplay::show(){
  if (!_dengine) return;
  if (_use_db){
    std::lock_guard<std::mutex> lock(_dbuff_mtx);
    // save buffer content
    _dengine->copyFront2Back();
  }

#ifdef FIRELAMP_PRO
  if (_canvas){
    studio::compose(*_canvas);
    frameOutput.beforeOverlay(*_canvas,_brt_dimmed(),_dim>1);
  }
#endif
  // for all overlay structs in stack call a callback function that will render it over canvas
  {
    std::lock_guard<std::mutex> lock(_stack_mtx);
    for (auto &s : _stack)
      s.callback( _gfx.get() );
  }

  uint8_t target=_brt_dimmed();
  _currentLimited=false;
#ifdef FIRELAMP_PRO
  target=frameOutput.prepare(*_canvas,target,_dim>1);
  if(_etype==engine_t::ws2812){
    const uint8_t scaled=calculate_max_brightness_for_power_mW(target,uint32_t(FASTLED_VOLTAGE)*fastled_current_limit);
    _currentLimited=scaled<target||gear::feedLimited.load();
    target=scaled;
  }
#endif
#ifdef LAMP_FEATURE_PWRLIMIT
  if (_etype == engine_t::hub75 && _pwr_limit && _pwr_full){
    _hub75_pwr_limit(target);
    _currentLimited=_brt_applied<target;
    target=_brt_applied;
  }else if (target!=_brt_applied){
    _dengine->brightness(target);
    _brt_applied=target;
  }
#elif defined(FIRELAMP_PRO)
  _dengine->brightness(target);
#endif

#ifdef FIRELAMP_PRO
  if (_canvas) studio::capture(*_canvas);
  const auto startUs=micros();
#endif
  _dengine->show();
#ifdef FIRELAMP_PRO
  if(!health::firstFrameMs.load())health::firstFrameMs=millis();
  frameOutput.finish(*_canvas,target,startUs,_currentLimited);
#endif

  if (_use_db){
    std::lock_guard<std::mutex> lock(_dbuff_mtx);
    // restore buffer content
    _dengine->flipBuffer();
  }
};

#ifdef LAMP_FEATURE_PWRLIMIT
void LEDDisplay::_hub75_pwr_limit(uint8_t brt){
  // panel current is roughly proportional to the sum of all color channels and brightness
  uint32_t sum{0};
  for (size_t i = 0; i != _canvas->size(); ++i){
    const CRGB &c = _canvas->at(i);
    sum += c.r + c.g + c.b;
  }
  uint64_t est = static_cast<uint64_t>(_pwr_full) * sum * brt / (static_cast<uint64_t>(_canvas->size()) * 3 * 255 * 255);
  uint8_t b = est > _pwr_limit ? brt * _pwr_limit / est : brt;
#ifdef FIRELAMP_PRO
  gear::estimateMa=brt ? uint32_t(est*b/brt) : 0;
#endif
  if (b != _brt_applied){
    _dengine->brightness(b);
    _brt_applied = b;
  }
}
#endif

void LEDDisplay::canvasProtect(bool v){
  if (_dengine){
    std::lock_guard<std::mutex> lock(_dbuff_mtx);
#ifdef FIRELAMP_PRO
    // LedFB software buffer for preserving persistent effects. Hardware DMA
    // buffering needs separate driver support and is left unchanged.
    if(v && !_use_db && (!_canvas || !gear::backBuffer(_canvas->size(),ESP.getMaxAllocHeap(),ESP.getFreeHeap())))v=false;
#endif
    _dengine->doubleBuffer(v);
#ifdef FIRELAMP_PRO
    gear::dbActive=v && _dengine->doubleBuffer();
    v=gear::dbActive.load();
#endif
    _use_db = v;
  }
}

void LEDDisplay::attachOverlay( overlay_cb_t f){
  //LOGV(T_Display, printf, "new ovr:%u\n", &f);
  // lock before lookup, stack could be modified concurrently from detachOverlay() or iterated in show()
  std::lock_guard<std::mutex> lock(_stack_mtx);
  auto cb = std::find_if(_stack.begin(), _stack.end(), [&f](const overlay_cb_t& fn){ return f.id == fn.id; } );
  if (cb == _stack.end()){
    LOGD(T_Display, printf, "add overlay: %u\n", f.id);
    _stack.push_back(f);
  } else {
    LOGV(T_Display, println, "overlay cb already exist");
  }
}

void LEDDisplay::detachOverlay( uint32_t id){
  //LOGV(T_Display, printf, "try remove ovr:%u\n", *(long *)(char *)&f);
  std::lock_guard<std::mutex> lock(_stack_mtx);
  auto cb = std::find_if(_stack.cbegin(), _stack.cend(), [id](const overlay_cb_t& fn){ return id == fn.id; } );
  if ( cb != _stack.cend() ){
    LOGD(T_Display, printf, "remove overlay: %u\n", id);
    _stack.erase(cb);
  } else {
    LOGV(T_Display, println, "overlay cb not found!");
  }
}


// template to compare std::function pointee
// https://stackoverflow.com/questions/20833453/comparing-stdfunctions-for-equality


/*
void LEDDisplay::overlay_render(){
  if (_ovr.expired()) return;

  // need to apply overlay on canvas
  auto ovr = _ovr.lock();
  if (_canvas->size() != ovr->size()) return;  // a safe-check for buffer sizes

  // since overlay has same remapping function, I could simply apply it pixel to pixel
  for (size_t i = 0; i != _canvas->size();  ++i ){
    _canvas->at(i) = LedFB_GFX::colorCRGB( ovr->at(i) );
  }

  // draw non key-color pixels from canvas, otherwise from overlay
  for (size_t y = 0; y != _canvas->h();  ++y )
    for (size_t x = 0; x != _canvas->w();  ++x ){
      //CRGB c = ovr->at(i) == _transparent_color ? _canvas->at(i) : ovr->at(i);
      if (ovr->at(x, y)) // if pixel in overlay is not 'black', draw it on canvas
        _canvas->  at(x, y) = LedFB_GFX::colorCRGB( ovr->at(x, y) );
        //_canvas->hub75.drawPixelRGB888( i % canvas->hub75.getCfg().mx_width, i / canvas->hub75.getCfg().mx_width, c.r, c.g, c.b);
    }
}
*/


// my display object
LEDDisplay display;
