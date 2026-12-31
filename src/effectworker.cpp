/*
Copyright © 2020 Dmytro Korniienko (kDn)
JeeUI2 lib used under MIT License Copyright (c) 2019 Marsel Akhkamov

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
#include "preset_values.hpp"
#include "effectworker.h"
#include "effects.h"
#include "effects_extra.h"
#include "fiery/fiery_effect.hpp"
#include "char_const.h"
#include "embui_constants.h"        // EmbUI string literals
#include "templates.hpp"
#include "evtloop.h"
#include "display.hpp"
#ifdef FIRELAMP_PRO
#include "studio_frame.hpp"
#include "health.hpp"
#endif
#include "templates.hpp"
#include "log.h"

#ifndef MAX_FPS
#define MAX_FPS               (50U)                   // Максимальное число обсчитываемых и выводимых кадров в секунду
#endif

#define WRKR_TASK_CORE          CONFIG_ARDUINO_RUNNING_CORE    // task MUST be pinned to the second core to avoid LED glitches (if applicable)
#define WRKR_TASK_PRIO          tskIDLE_PRIORITY+1    // task priority
#define WRKR_TASK_STACK         4096                  // effects ported from FieryLedLamp were written for Arduino's loop() task with 8k stack
#define WRKR_TASK_NAME          "EFF_WRKR"

#define MAX_NUM_OF_CTRL_PROFILES  10
#define CFG_AUTOSAVE_TIMEOUT       (60*1000U)         // таймаут сохранения конфигурации эффекта, по умолчанию - 60 секунд

constexpr int target_fps{MAX_FPS};                     // desired FPS rate for effect runner
constexpr int interframe_delay_ms = 1000 / target_fps;
static constexpr const char* effects_cfg_fldr = "/eff/";
static constexpr const char* effects_controls_manifest_file = "/eff/controls.json";
// LOG tags
static constexpr const char* T_EffCtrl = "EffCtrl";


// TaskScheduler - Let the runner object be a global, single instance shared between object files.
extern Scheduler ts;


EffectControl::EffectControl(
        size_t idx,
        const char* name,
        int32_t val,
        int32_t min,
        int32_t max,
        int32_t scale_min,
        int32_t scale_max,
        const char* title,
        ui_t ui
        ) : 
        _idx(idx), _name(name), _val(val), _minv(min), _maxv(max), _scale_min(scale_min), _scale_max(scale_max), _title(title), _ui(ui){

  if (_name == nullptr){
    _name = T_ctrl;
    _name += _idx;
  }

  if (_minv == _maxv){
    _minv = 1;
    _maxv = 10;
  }

  if (_scale_min == _scale_max){
    _scale_min = _minv;
    _scale_max = _maxv;
  }

  if (_val < _minv || _val > _maxv)
    _val = (_maxv - _minv + 1) / 2;
}

int32_t EffectControl::setVal(int32_t v){
  _val = clamp(v, _minv, _maxv);
  return getScaledVal();
}

int32_t EffectControl::getScaledVal() const {
  LOGV(T_EffCtrl, printf, "getScaledV idx:%u v:%d scaled:%d min:%d max:%d smn:%d smx:%d\n", _idx, _val, map(_val,  _minv, _maxv, _scale_min, _scale_max), _minv, _maxv, _scale_min, _scale_max);
  return map(_val,  _minv, _maxv, _scale_min, _scale_max);
}

int32_t EffectControl::getScaledRandomVal() const {
  // random value within [_scale_min, _scale_max] range (both min/max could be in reversed order)
  int32_t lo = std::min(_scale_min, _scale_max);
  int32_t hi = std::max(_scale_min, _scale_max);
  return lo + std::rand() % (hi - lo + 1);
};

const char* EffectsListItem_t::getLbl(effect_t eid){
  if (static_cast<size_t>(eid) >= fw_effects_nameindex.size())
    return fw_effects_nameindex.at(0);
  else
    return fw_effects_nameindex.at(static_cast<size_t>(eid));
};




EffConfiguration::EffConfiguration(effect_t effid) : _eid(effid), _locked(false) {
  loadEffconfig(effid);
};

EffConfiguration::~EffConfiguration(){
  // save config if any changes are pending
  if (tConfigSave){
    delete tConfigSave;
    _savecfg();
  }
}

DeserializationError EffConfiguration::_load_cfg(JsonDocument& doc){
  String fname(effects_cfg_fldr);
  fname += EffectsListItem_t::getLbl(_eid);
  fname += T__json;

  DeserializationError error = embuifs::deserializeFile(doc, fname.c_str());

  if (error) {
    LOGD("EffCfg", printf, "can't load file:%s\n", fname.c_str());
  }
  return error;
}

void EffConfiguration::_lock(){
  if (_locked) return;
  _locked = true;
  flushcfg();
}

bool EffConfiguration::loadEffconfig(effect_t effid){
  if (_locked) return false;   // won't load if locked

  _lock();
  _eid = effid;
  _preset_idx = 0;

  if (effid == effect_t::empty){
    _controls.clear();
    _unlock();
    return true;
  }

  LOGI(T_EffCfg, printf, "loadEffconfig:%u:%s\n", _eid, EffectsListItem_t::getLbl(_eid));
  _load_manifest();
  // load controls values from an fs json file
  // switch to the last saved preset if any
  switchPreset();

  // no need to publish UI page if no one is listening
  if (embui.feeders.available()){
    Interface interf(&embui.feeders);
    mkEmbUIpage(&interf);
  }

  _unlock();
  return true;
}

bool EffConfiguration::_load_manifest(){
  _controls.clear();
  _auto_ui = false;

  // load controls schema from manifest config
  // make a filter document
  JsonDocument filter;
  filter[EffectsListItem_t::getLbl(_eid)] = true;
  JsonDocument doc;

  DeserializationError error = embuifs::deserializeFileWFilter(doc, effects_controls_manifest_file, filter);

  if (error){
    LOGW(T_EffCfg, printf, "can't load manifest for eff:%s, err:%s\n", EffectsListItem_t::getLbl(_eid), error.c_str());
    // use default speed/scale controls so that effect would be still usable
    _controls.emplace_back(0, "speed", 128, 1, 255, 1, 255, "Скорость");
    _controls.emplace_back(1, "scale", 128, 1, 255, 1, 255, "Масштаб");
    _auto_ui = true;
    return false;
  }

  JsonArray arr = doc[EffectsListItem_t::getLbl(_eid)][T_ctrls];

  if (!arr.size()){
    LOGE(T_EffCfg, printf, "manifest for eff %u:%s, err:%s is empty!\n", _eid, EffectsListItem_t::getLbl(_eid), error.c_str());
    // i.e. LittleFS image is older than firmware, use default speed/scale controls so that effect would be still usable
    _controls.emplace_back(0, "speed", 128, 1, 255, 1, 255, "Скорость");
    _controls.emplace_back(1, "scale", 128, 1, 255, 1, 255, "Масштаб");
    _auto_ui = true;
    return false;
  }

  _controls.reserve(arr.size());
  // "ui":"auto" - WebUI controls are generated from manifest
  _auto_ui = doc[EffectsListItem_t::getLbl(_eid)][T_ui] == T_auto;

  // create control objects from manifest
  size_t idx{0};
  for (JsonObject o : arr){
    EffectControl::ui_t ui{EffectControl::ui_t::range};
    if (o[P_type] == P_chckbox) ui = EffectControl::ui_t::checkbox;
    else if (o[P_type] == T_palette) ui = EffectControl::ui_t::palette;
    _controls.emplace_back(idx, o[P_label].as<const char*>(), o[P_value], o[T_min] | 1, o[T_max] | 10, o[T_smin] | 1, o[T_smax] | 1, o[T_title].as<const char*>(), ui);
    LOGV(T_EffCfg, printf, "_load_manifest Ctrl:%u v:%d %d %d %d %d\n", idx, o[P_value] | -1, o[T_min] | 1, o[T_max] | 10, o[T_smin] | 1, o[T_smax] | 1);
    ++idx;
  }

  LOGD(T_EffCfg, printf, "Loaded %u ctrls from manifest for eff: %u:%s\n", arr.size(), _eid, EffectsListItem_t::getLbl(_eid));
  return true;
}

void EffConfiguration::switchPreset(int32_t idx){
  JsonDocument doc;

  if (_load_cfg(doc)){  // if error
    return;
  }
  flushcfg();
  _switchPreset(idx, doc);
  
}

void EffConfiguration::_switchPreset(int32_t idx, JsonVariant doc){
  LOGI(T_EffCfg, printf, "_switchPreset to:%d\n", idx);

  // restore last used profile if specified one is wrong or < 0
  if (idx < 0 || idx >= MAX_NUM_OF_CTRL_PROFILES)
    _preset_idx = doc[T_last_profile] | 0;
  else
    _preset_idx = idx;

  // get total num of presets
  if (doc[T_profiles].size())
    _presets_total = doc[T_profiles].size();

  JsonObject o = doc[T_profiles][_preset_idx][T_ctrls];
  if (!o.size()){
    LOGD(T_EffCfg, printf, "preset is missing for idx:%d\n", idx);
    return;
  }

  // restore label
  JsonVariantConst lbl = doc[T_profiles][_preset_idx][P_label];
  if(!lbl.is<const char*>())lbl=o[P_label].as<JsonVariantConst>();
  if (lbl.is<const char*>()){
    _profile_lbl = lbl.as<const char*>();
  } else {
    LOGD(T_EffCfg, println, "preset's label is bad!");
    _profile_lbl = T_profile;
    _profile_lbl += _preset_idx;
  }

  applyPresetValues(_controls,o);

}

int32_t EffConfiguration::setValue(size_t idx, int32_t v){
  LOGD("EffCfg", printf, "Control:%u/%u, setValue:%d\n", idx, _controls.size(), v);
  if (idx < _controls.size()){
    if (_locked){
      LOGW("EffCfg", println, "Locked! Skip setValue.");
      return _controls.at(idx).getScaledVal();
    }
    autosave();
    return _controls.at(idx).setVal(v);
  }

  // for non-existing controls let's return -1
  return -1;
}

int32_t EffConfiguration::getValue(size_t idx) const {
  if (idx < _controls.size())
    return _controls.at(idx).getVal();

  return -1;
}

void EffConfiguration::_savecfg(){
  JsonDocument doc;
  _load_cfg(doc);
  _savecfg(doc);
}

void EffConfiguration::_savecfg(JsonVariant doc){

  doc[T_last_profile] = _preset_idx;

  if (!doc[T_profiles].as<JsonArray>().size())
    doc[T_profiles].to<JsonArray>();

  JsonObject a;

  if ( _preset_idx >= doc[T_profiles].size() )
    a = doc[T_profiles].add<JsonObject>()[T_ctrls].to<JsonObject>();
  else {
    a = doc[T_profiles][_preset_idx][T_ctrls];
    a.clear();
  }

  doc[T_profiles][_preset_idx][P_label] = _profile_lbl.c_str();

  for (const auto& i: _controls){
    a[i.getName()] = i.getVal();
  }

  String fname(effects_cfg_fldr);
  fname += EffectsListItem_t::getLbl(_eid);
  fname += T__json;
  LOGD(T_EffCfg, printf, "_savecfg:%s\n", fname.c_str());
  embuifs::serialize2file(doc, fname.c_str());
}

void EffConfiguration::autosave(bool force) {
  if (force){
    if(tConfigSave)
      tConfigSave->cancel();
    LOGD(T_EffCfg, printf, "Force save eff cfg: %u\n", _eid);
    _savecfg();
    return;
  }

  if(!tConfigSave){ // task for delayed config autosave
    tConfigSave = new Task(CFG_AUTOSAVE_TIMEOUT, TASK_ONCE, [this](){
      _savecfg();
      //fsinforenew();
      LOGD(T_EffCfg, printf, "Autosave effect #%u\n", _eid);
    }, &ts, false, nullptr, [this](){tConfigSave=nullptr;}, true);
    tConfigSave->enableDelayed();
  } else {
    tConfigSave->restartDelayed();
  }
}

void EffConfiguration::mkEmbUIpage(Interface *interf){
  interf->json_frame_interface();
  if (_auto_ui){
    // generate controls from manifest, this saves firmware space for embedded WebUI resources
    interf->json_section_begin(T_eff_ctrls, P_EMPTY, false, false, false, true);
    for (const auto &c : _controls){
      String id(A_effect_control);
      id += c.getIdx();
      switch (c.getUiType()){
        case EffectControl::ui_t::checkbox :
          interf->checkbox(id, c.getVal(), c.getTitle(), true);
          break;
        // palette selector list could be taken from uidata, it's index must be 2 to match base EffectCalc class
        case EffectControl::ui_t::palette :
          if (c.getIdx() == 2){
            interf->json_section_uidata();
            interf->uidata_pick("lampui.effCommon.palette");
            interf->json_section_end();
            break;
          }
          [[fallthrough]];
        default:
          interf->range(id, c.getVal(), c.getMin(), c.getMax(), static_cast<int32_t>(1), c.getTitle(), true);
      }
    }
    interf->json_section_end();
  } else {
    // load effect's controls from uidata
    interf->json_section_uidata();
      String key( "lampui.effControls." );
      key += EffectsListItem_t::getLbl(_eid);
      interf->uidata_pick( key.c_str() );
  }

  _jscall_preset_list_rebuild(interf);

  // publish control values
  embui_control_vals(interf);
}

void EffConfiguration::_jscall_preset_list_rebuild(Interface *interf){
  if (interf){
    JsonObject o = interf->json_frame_jscall(T_mk_eff_profile_list);
    o[T_Effect] = EffectsListItem_t::getLbl(_eid);
    o[P_idx] = _preset_idx;
    interf->json_frame_flush();
  }
}

void EffConfiguration::embui_control_vals(Interface *interf) const {
  interf->json_frame_value();
    // publish current effect index (for drop-down selector)
    interf->value(A_effect_switch_idx, e2int(_eid) );
    // publish control values
    size_t idx{0};
    for (const auto &i : _controls){
        String id(A_effect_control);
        id += idx++;
        interf->value(id, i.getVal());
    }
    // controls preset index
    interf->value(A_eff_preset, _preset_idx );
  interf->json_frame_flush();
}

void EffConfiguration::embui_preset_rename(Interface *interf, JsonVariantConst data, const char* action){
  JsonVariantConst lbl = data[P_label];
  if (!lbl.is<const char*>()) return;   // some bad data

  _profile_lbl = lbl.as<const char*>();
  _savecfg();
  _jscall_preset_list_rebuild(interf);
}

void EffConfiguration::embui_preset_clone(Interface *interf){
  if (_presets_total >= MAX_NUM_OF_CTRL_PROFILES) return;   // do not allow too many preset clones

  _preset_idx = _presets_total;
  ++_presets_total;
  _savecfg();
  _jscall_preset_list_rebuild(interf);
}

void EffConfiguration::embui_preset_delete(Interface *interf){
  if (_preset_idx == 0) return;   // won't remove last profile

  JsonDocument doc;
  if (_load_cfg(doc)){  // if error
    return;
  }

  doc[T_profiles].remove(_preset_idx);
  --_preset_idx;

  _switchPreset(_preset_idx, doc);

  _savecfg(doc);
  _jscall_preset_list_rebuild(interf);
}




///////////////////////////////////////////
//  ***** EffectWorker implementation *****

EffectWorker::~EffectWorker(){
  if(_runnerTask_h) vTaskDelete(_runnerTask_h);
  _runnerTask_h = nullptr;
  embui.action.remove(A_effect_ctrls);
  embui.action.remove(A_eff_preset_lbl);
  embui.action.remove(A_eff_preset_new);
  embui.action.remove(A_eff_preset_remove);
  embui.action.remove(A_eff_preset);
};

void EffectWorker::embui_register(){
  // сформировать и опубликовать блок контролов текущего эффекта
  embui.action.add(A_effect_ctrls, [&](Interface *interf, JsonVariantConst data, const char* action){ _effCfg.embui_control_vals(interf); });
  // preset switcher
  embui.action.add(A_eff_preset, [&](Interface *interf, JsonVariantConst data, const char* action){ switchEffectPreset(data[A_eff_preset]); _effCfg.embui_control_vals(interf); });
  embui.action.add(A_eff_preset_lbl, [&](Interface *interf, JsonVariantConst data, const char* action){ _effCfg.embui_preset_rename(interf, data, action); });
  embui.action.add(A_eff_preset_new, [&](Interface *interf, JsonVariantConst data, const char* action){ _effCfg.embui_preset_clone(interf); });
  embui.action.add(A_eff_preset_remove, [&](Interface *interf, JsonVariantConst data, const char* action){ _effCfg.embui_preset_delete(interf); });
}


EffectWorker::effect_iterator_t EffectWorker::_getCurEffIterator(){
  auto idx = _effItem.eid;
  auto i = std::find_if(effects.begin(), effects.end(), [idx](const EffectsListItem_t &e){ return e.eid == idx; });
  return i == effects.end() ? effects.begin() : i;
}

// effects ported from older FireLamp firmware
static bool legacy_effect(effect_t eid){
  switch (eid){
    case effect_t::whitelight: case effect_t::colors: case effect_t::attractor: case effect_t::balls:
    case effect_t::bubbles: case effect_t::cells: case effect_t::cube: case effect_t::DNA:
    case effect_t::fairy: case effect_t::fountain: case effect_t::fireflies: case effect_t::flags:
    case effect_t::frizzles: case effect_t::maze: case effect_t::oscillator: case effect_t::paintball:
    case effect_t::pile: case effect_t::pulse: case effect_t::rainbow2d: case effect_t::rubik:
    case effect_t::sinusoid: case effect_t::smoker: case effect_t::sparkles: case effect_t::spballs:
    case effect_t::spiral: case effect_t::starfall: case effect_t::stars: case effect_t::starships:
    case effect_t::twinkles: case effect_t::watercolors: case effect_t::waves:
      return true;
    default:
      return false;
  }
}

// ported effects that draw over the previous frame content
static bool legacy_persistent_effect(effect_t eid){
  if (!legacy_effect(eid)) return false;
  switch (eid){
    // these effects redraw the whole frame each time
    case effect_t::rainbow2d: case effect_t::sinusoid: case effect_t::bubbles: case effect_t::oscillator:
    case effect_t::rubik: case effect_t::whitelight: case effect_t::colors: case effect_t::twinkles:
      return false;
    default:
      return true;
  }
}

// ported effects with orientation-dependent picture (gravity, falling/rising objects, flags) drawn in GyverLamp coordinates
static bool legacy_yup_effect(effect_t eid){
  switch (eid){
    case effect_t::starfall: case effect_t::cells: case effect_t::fairy: case effect_t::flags:
    case effect_t::pile: case effect_t::smoker: case effect_t::watercolors:
      return true;
    default:
      return false;
  }
}

/*
 * Создаем экземпляр класса калькулятора в зависимости от требуемого эффекта
 */
void EffectWorker::_spawn(effect_t eid, bool rnd_ctrls){
  LOGD(T_EffWrkr, printf, "_spawn %u:%s\n", eid, EffectsListItem_t::getLbl(eid));

  LedFB<CRGB> *canvas = display.getCanvas().get();
  if (!canvas) { LOGW(T_EffWrkr, println, "no canvas buffer!"); return; }

  // не создаем экземпляр калькулятора если воркер неактивен (лампа выключена и т.п.)
  if (!_status) {
#ifdef FIRELAMP_PRO
    std::lock_guard<std::mutex> guard(_mtx);
#endif
    _switch_current_effect_item(eid);
    LOGI(T_EffWrkr, println, "worker is inactive");
    return;
  }

  // grab mutex
  std::unique_lock<std::mutex> lock(_mtx);
  // destroy previous effect to release memory
  worker.reset();

  // create a new instance of effect child
  switch (eid){

   case effect_t::empty :
    worker = std::make_unique<EffectNone>(canvas);
    break;

   case effect_t::bouncingballs :
    worker = std::make_unique<EffectBBalls>(canvas);
    break;

  case effect_t::fireveil :
    worker = std::make_unique<EffectFireVeil>(canvas);
    break;

   case effect_t::fire2012 :
    worker = std::make_unique<EffectFire2012>(canvas);
    break;

   case effect_t::liquidlamp :
    worker = std::make_unique<EffectLiquidLamp>(canvas);
    break;

   case effect_t::magma :
    worker = std::make_unique<EffectMagma>(canvas);
    break;

   case effect_t::metaballs :
    worker = std::make_unique<EffectMetaBalls>(canvas);
    break;

  case effect_t::nexus :
    worker = std::make_unique<EffectNexus>(canvas);
    break;

  case effect_t::picassoBalls :
    worker = std::make_unique<EffectPicassoMetaBalls>(canvas);
    break;

  case effect_t::picassoShapes :
    worker = std::make_unique<EffectPicassoShapes>(canvas);
    break;

  case effect_t::radialfire :
    worker = std::make_unique<EffectRadialFire>(canvas);
    break;

   case effect_t::smokeballs :
    worker = std::make_unique<EffectSmokeballs>(canvas);
    break;

   case effect_t::whirls :
    worker = std::make_unique<EffectWhirl>(canvas);
    break;

    case effect_t::noise3d :
    worker = std::make_unique<Effect3DNoise>(canvas);
    break;

    case effect_t::flock :
    worker = std::make_unique<EffectFlock>(canvas);
    break;


  // effects ported from older firmware
  case effect_t::whitelight :
    worker = std::make_unique<EffectWhiteColorStripe>(canvas);
    break;

  case effect_t::colors :
    worker = std::make_unique<EffectColors>(canvas);
    break;

  case effect_t::attractor :
    worker = std::make_unique<EffectAttract>(canvas);
    break;

  case effect_t::balls :
    worker = std::make_unique<EffectBalls>(canvas);
    break;

  case effect_t::bubbles :
    worker = std::make_unique<EffectCircles>(canvas);
    break;

  case effect_t::cells :
    worker = std::make_unique<EffectCell>(canvas);
    break;

  case effect_t::cube :
    worker = std::make_unique<EffectBall>(canvas);
    break;

  case effect_t::DNA :
    worker = std::make_unique<EffectDNA>(canvas);
    break;

  case effect_t::fireflies :
    worker = std::make_unique<EffectLighterTracers>(canvas);
    break;

  case effect_t::flags :
    worker = std::make_unique<EffectFlags>(canvas);
    break;

  case effect_t::frizzles :
    worker = std::make_unique<EffectFrizzles>(canvas);
    break;

  case effect_t::maze :
    worker = std::make_unique<EffectMaze>(canvas);
    break;

  case effect_t::oscillator :
    worker = std::make_unique<EffectOscillator>(canvas);
    break;

  case effect_t::paintball :
    worker = std::make_unique<EffectLightBalls>(canvas);
    break;

  case effect_t::pile :
    worker = std::make_unique<EffectPile>(canvas);
    break;

  case effect_t::pulse :
    worker = std::make_unique<EffectPulse>(canvas);
    break;

  case effect_t::rainbow2d :
    worker = std::make_unique<EffectRainbow>(canvas);
    break;

  case effect_t::rubik :
    worker = std::make_unique<EffectCube2d>(canvas);
    break;

  case effect_t::sinusoid :
    worker = std::make_unique<EffectSinusoid3>(canvas);
    break;

  case effect_t::smoker :
    worker = std::make_unique<EffectSmoker>(canvas);
    break;

  case effect_t::sparkles :
    worker = std::make_unique<EffectSparcles>(canvas);
    break;

  case effect_t::spballs :
    worker = std::make_unique<EffectSplashBals>(canvas);
    break;

  case effect_t::spiral :
    worker = std::make_unique<EffectSpiro>(canvas);
    break;

  case effect_t::starfall :
    worker = std::make_unique<EffectStarFall>(canvas);
    break;

  case effect_t::stars :
    worker = std::make_unique<EffectStar>(canvas);
    break;

  case effect_t::starships :
    worker = std::make_unique<EffectStarShips>(canvas);
    break;

  case effect_t::twinkles :
    worker = std::make_unique<EffectTwinkles>(canvas);
    break;

  case effect_t::watercolors :
    worker = std::make_unique<EffectWcolor>(canvas);
    break;

  case effect_t::waves :
    worker = std::make_unique<EffectWaves>(canvas);
    break;

  case effect_t::tetris :
    worker = std::make_unique<EffectTetris>(canvas);
    break;
  case effect_t::snakegame :
    worker = std::make_unique<EffectSnakeGame>(canvas);
    break;
  case effect_t::arkanoid :
    worker = std::make_unique<EffectArkanoid>(canvas);
    break;
  case effect_t::traffic :
    worker = std::make_unique<EffectTraffic>(canvas);
    break;
  case effect_t::curtain :
    worker = std::make_unique<EffectCurtain>(canvas);
    break;
  case effect_t::dawn :
    worker = std::make_unique<EffectDawn>(canvas);
    break;
  case effect_t::patchwork :
    worker = std::make_unique<EffectPatchwork>(canvas);
    break;
  case effect_t::balance :
    worker = std::make_unique<EffectBalance>(canvas);
    break;
  case effect_t::patterns :
    worker = std::make_unique<EffectPatterns>(canvas);
    break;

#ifdef LAMP_FEATURE_MIC
  case effect_t::spectrum :
    worker = std::make_unique<EffectSpectrum>(canvas);
    break;
#endif

  case effect_t::fairy :
  case effect_t::fountain :
    worker = std::make_unique<EffectFairy>(canvas, eid);
    break;

  default:
    // effects from FieryLedLamp project
    if (int fid = EffectFiery::fieryId(eid); fid >= 0){
      worker = std::make_unique<EffectFiery>(canvas, fid);
      break;
    }
    LOGW(T_EffWrkr, println, "Attempt to spawn nonexistent effect!");
    worker = std::make_unique<EffectNone>(canvas);
    lock.unlock();  // release mutex
    return;
  }

  if (!worker){
    lock.unlock();
    // unable to create worker object somehow
    _switch_current_effect_item(effect_t::empty);
    return;
  }

  // initialize effect
  worker->load();

  _switch_current_effect_item(eid);
  // apply effect's controls
  rnd_ctrls ? applyRandomControls() : applyControls();

  // effects ported from older firmware expect controls to be applied BEFORE load(), so it is called once again with actual values
  if (legacy_effect(eid))
    worker->load();
  // effects drawn with y axis going from bottom to top
  worker->setYup(legacy_yup_effect(eid));

  // set 'persistent' frambuffer flag if effect's manifest demands it,
  // ported effects that draw over the previous frame (trails, fading, shifting) need it also, otherwise overlays (clock, text) would leave traces
  display.canvasProtect(worker->getCanvasProtect() || legacy_persistent_effect(eid));

  // release mutex after effect init has complete
  lock.unlock();
  _start_runner();  // start calculator task IF we are marked as active

  // set newly loaded luma curve to the lamp
  setLumaCurve(_effItem.curve);

  // send event about eefect switch completition    
  uint32_t n = e2int(eid);
  EVT_POST_DATA(LAMP_CHANGE_EVENTS, e2int(evt::lamp_t::effSwitchTo), &n, sizeof(uint32_t));
}

void EffectWorker::loadIndex(){
  // first generate a list from fw constants
  _load_default_fweff_list();


  if (!LittleFS.exists(F_effects_idx)){
    LOGD(T_EffWrkr, printf, "eff index file %s missing\n", F_effects_idx);
    makeIndexFileFromList();
    return;
  }

  // merge data from FS index file, it containes changed values for flags, etc...
  JsonDocument doc;
  embuifs::deserializeFile(doc, F_effects_idx);

  JsonArray arr = doc.as<JsonArray>();
  size_t len = arr.size();
  size_t eff_len = effects.size();

  for (JsonObject o : arr){
    // index file is written with T_idx key in makeIndexFileFromList()
    effect_t eid = static_cast<effect_t>( o[T_idx].as<unsigned>() );
    auto i = std::find_if(effects.begin(), effects.end(), [eid](const EffectsListItem_t &e){ return e.eid == eid; });
    if (i == effects.end())
      continue;

    i->flags.hidden = o[P_hidden];
    i->flags.disabledInDemo = o[T_demoDisabled];
    i->flags.favorite = o[T_favorite];
    i->curve = static_cast<luma::curve>( o[T_luma].as<unsigned>() );
  }

  // if fw list and json lists have different size then save current list to file
  if (len != eff_len){
    LOGD(T_EffWrkr, println, "Update effects index file");
    makeIndexFileFromList();
  }
}

void EffectWorker::makeIndexFileFromList(){
  LOGD(T_EffWrkr, println, "writing effects index file" );

  // need to save current element first
  auto idx = _effItem.eid;
  auto i = std::find_if(effects.begin(), effects.end(), [idx](const EffectsListItem_t &e){ return e.eid == idx; });
  if (i != effects.end()){
    (*i) = _effItem;
  }

  JsonDocument doc;
  JsonArray arr = doc.to<JsonArray>();

  for (const auto& i : effects){
    JsonObject o = arr.add<JsonObject>();
    o[T_idx] = e2int(i.eid);
    o[P_label] = EffectsListItem_t::getLbl(i.eid);
    o[P_hidden] = i.flags.hidden;
    o[T_demoDisabled] = i.flags.disabledInDemo;
    if (i.flags.favorite) o[T_favorite] = true;
    o[T_luma] = e2int( i.curve );
  }

  embuifs::serialize2file(doc, F_effects_idx);
}

void EffectWorker::_switch_current_effect_item(effect_t eid){
  //LOGV(T_EffWrkr, printf, "_switch_current_effect_item: %u\n", eid);
  if (eid == effect_t::empty){
    _effItem = effects.front();
  } else {
    // change current effect element to the one from a list
    //auto idx = _effItem.eid;
    auto i = std::find_if(effects.begin(), effects.end(), [eid](const EffectsListItem_t &e){ return e.eid == eid; });
    if (i == effects.end()){
      // something is crazy wrong, there is no such effect in a list with given eid, switch to default empty one
      _effItem = effects.front();
      LOGI(T_EffWrkr, printf, "_switch_current_effect_item: %u not found!\n", eid);
    } else {
      _effItem = *i;
      LOGV(T_EffWrkr, printf, "_switch_current_effect_item: %u:%s\n", i->eid, i->getLbl());
    }
  }
 
  // load effect configuration from a saved file
  _effCfg.loadEffconfig(_effItem.eid);
}

effect_t EffectWorker::getNextEffIndexForDemo(bool rnd, bool favOnly){
  if (!effects.size()) return effect_t::empty;

  // if favorites only mode requested, but no favorites are selected, then use all effects
  if (favOnly && std::none_of(effects.cbegin(), effects.cend(), [](const EffectsListItem_t &e){ return e.flags.favorite && !e.flags.hidden; }))
    favOnly = false;

  // check if effect is allowed for demo
  auto allowed = [favOnly](const EffectsListItem_t &e){ return !e.flags.hidden && !e.flags.disabledInDemo && (!favOnly || e.flags.favorite); };

  // look for random effect
  if (rnd){
    size_t attempt{20};     // limit number of iterations
    long n;
    do {
      // random() upper bound is exclusive, index 0 is 'empty' effect
      n = random(1, effects.size());
    } while ( ( !allowed(effects.at(n)) || effects.at(n).eid == _effItem.eid) && --attempt);

    if (attempt) return effects.at(n).eid;
    // random lookup failed, fall back to sequential lookup
  }

  // otherwise find current effect in a list
  auto i = _getCurEffIterator();

  // ищем следующий доступный эффект для демо после текущего
  while ( ++i != effects.end()){
    if (allowed(*i))
      return i->eid;
  }

  // если не нашли, ищем с начала списка пропуская первую пустоту
  i = effects.begin();
  while ( ++i != effects.end()){
    if (allowed(*i))
      return i->eid;
  }

  // if nothing found, then return current effect
  return _effItem.eid;
}

void EffectWorker::setEffectFlags(effect_t eid, eff_flags_t flags){
  auto i = std::find_if(effects.begin(), effects.end(), [eid](const EffectsListItem_t &e){ return e.eid == eid; });
  if (i == effects.end()) return;
  i->flags = flags;
  // makeIndexFileFromList() writes current item back to the list, so it must be updated also
  if (_effItem.eid == eid)
    _effItem.flags = flags;
}

effect_t EffectWorker::getEffIndexByOffset(int32_t step){
  if (!effects.size()) return effect_t::empty;
  if (!step) return getCurrentEffectNumber();
  auto i = _getCurEffIterator();

  if (step > 0){
    // advancing forward
    do {
      auto cur = i;
      do {
        ++i;
        if (i == effects.end())
          i = effects.begin();
        if (cur == i)
          break;                    // if I returned to self, then no other effects available to advance to, break
      } while(i->flags.hidden);     // iterate till I find non-hidden effect or return back to starting point
    } while (--step);
  } else {
    // advancing backward
    do{
      auto cur = i;
      do {
        if (i == effects.begin())
          i = effects.end();
        --i;
        if (cur == i)
          break;                    // if I returned to self, then no other effects available to advance to, break
      } while(i->flags.hidden);     // iterate till I find non-hidden effect or return back to starting point
    } while (++step != 0);
  }
  return i->eid;
}

// предыдущий эффект, кроме enabled==false
effect_t EffectWorker::getPrev(){
  if (!effects.size()) return effect_t::empty;

  // find current effect in a list
  auto idx = _effItem.eid;
  auto i = std::find_if(effects.begin(), effects.end(), [idx](const EffectsListItem_t &e){ return e.eid == idx; });

  // quite strange if there is no current effect found
  if (i == effects.end())
    return _effItem.eid;

  // look for as may times as there are elements
  size_t cnt = effects.size();
  do {
    // rollover if we are at begining
    if (i == effects.begin())
      i = effects.end();

    --i;

    if (!i->flags.hidden)
      return i->eid;

  } while (--cnt);

  // last resort
  return _effItem.eid;
}

// следующий эффект, кроме enabled==false
effect_t EffectWorker::getNext(){
  if (!effects.size()) return effect_t::empty;

  // find current effect in a list
  auto idx = _effItem.eid;
  auto i = std::find_if(effects.begin(), effects.end(), [idx](const EffectsListItem_t &e){ return e.eid == idx; });

  // quite strange if there is no current effect found
  if (i == effects.end())
    return _effItem.eid;

  // look for as may times as there are elements
  size_t cnt = effects.size();
  do {
    ++i;
    // rollover if we are at end
    if (i == effects.end()){
      i = effects.begin();
      ++i;    // skip empty
    }


    if (!i->flags.hidden)
      return i->eid;

  } while (--cnt);

  // last resort
  return _effItem.eid;
}

void EffectWorker::switchEffect(effect_t eid, bool rnd_ctrls){
  // NOTE: if call has been made to the SAME effect number as the current one, than it MUST be force-switched anyway to recreate EffectCalc object
  // (it's required for a cases like new LedFB has been provided, etc)
  if (eid == _effItem.eid) return reset();

  LOGD(T_EffWrkr, printf, "switchEffect:%u\n", eid);
  _spawn(eid, rnd_ctrls);
}

void EffectWorker::switchEffectPreset(int32_t preset){
  _effCfg.switchPreset(preset);
  applyControls();
}

void EffectWorker::_load_default_fweff_list(){
  effects.clear();
  effects.reserve(fw_effects_index.size());

  for (const auto& i : fw_effects_index){
    effects.emplace_back(i);
    // this effect powers off the lamp when finished, it must not be picked by demo mode
    if (i == effect_t::fy_colorfaded)
      effects.back().flags.disabledInDemo = true;
    // takes minutes to develop, demo mode would show only it's dark beginning
    if (i == effect_t::dawn)
      effects.back().flags.disabledInDemo = true;
  }

  LOGD(T_EffWrkr, printf, "Loaded default list of effects, %u entries\n", effects.size());
}

void EffectWorker::reset(){
  if (worker) _spawn(getCurrentEffectNumber());
}

void EffectWorker::setLumaCurve(luma::curve c){
  if (c == _effItem.curve) return;  // quit if same value
  _effItem.curve = c;

  makeIndexFileFromList();
};

void EffectWorker::_start_runner(){
  if (_runnerTask_h) return;    // we are already running
  xTaskCreatePinnedToCore(EffectWorker::_runnerTask,
                          WRKR_TASK_NAME,
                          WRKR_TASK_STACK,
                          (void *)this,
                          WRKR_TASK_PRIO,
                          &_runnerTask_h,
                          WRKR_TASK_CORE);
}

void EffectWorker::_runnerHndlr(){
  TickType_t xLastWakeTime = xTaskGetTickCount ();
  // make a defered mutex lock
  std::unique_lock<std::mutex> lock(_mtx, std::defer_lock);

  // fps counter
  uint32_t fps{0}, t = millis();

  for (;;){
    if ( xTaskDelayUntil( &xLastWakeTime, pdMS_TO_TICKS(interframe_delay_ms) ) != pdTRUE ) {
    // if task has not been delayed, than we can't keep up with desired frame rate, let's give other tasks time to run anyway
      taskYIELD();
    }

    if (!worker || !_status){
      // worker could be respawned concurrently from _spawn(), so release it under mutex
      lock.lock();
      worker.reset();
      lock.unlock();
      display.clear();
      _runnerTask_h = nullptr;
      vTaskDelete(NULL);    // if there is no Effect instance spawned, there must be something wrong
      return;
    }

    // aquire mutex, if unseccessful then simply skip this run cycle
    if (!lock.try_lock())
      continue;

    // effects drawn in GyverLamp coordinates work on vertically flipped canvas, flip it back after frame calculation
#ifdef FIRELAMP_PRO
    const uint32_t frameStart=micros();
#endif
    bool flip = worker->yup();
    if (flip) worker->flipCanvas();
    bool drawn = worker->run();
    if (flip) worker->flipCanvas();

#ifdef FIRELAMP_PRO
    if(!drawn && studio::refreshFrame())drawn=true;
    if(drawn)health::frame(unsigned(getCurrentEffectNumber()),micros()-frameStart);
#endif
    if (drawn){
      // release mutex
      lock.unlock();
      // effect has rendered a data in buffer, need to call the engine draw it
      display.show();

      // fps counter, averaged over 10 seconds
      ++fps;
      if(millis()-t > 10000){
        _fps = fps / 10;
        LOGD(T_lamp, printf, "Eff:%u, FPS: %u, heap:%uk\n", getCurrentEffectNumber(), _fps, ESP.getFreeHeap()/1024);
        fps = 0;
        t = millis();
      }
    } else {
      // effectcalc returned no data
      // release mutex
      lock.unlock();
    }
  }
  // Task must self-terminate (if ever)
  vTaskDelete(NULL);
}

void EffectWorker::start(){
  _status = true;
  if (_runnerTask_h) return;    // we are already running
  _spawn(getCurrentEffectNumber());      // spawn an instance of effect and run the task
}

void EffectWorker::stop(){
  _status = false;                  // task will self destruct on next iteration
  display.canvasProtect(false);     // force clear persistent flag for frambuffer (if any) 
}

void EffectWorker::applyControls(){
  if (!worker) return;
  LOGD(T_EffWrkr, println, "apply ctrls");
  for (const auto& i : _effCfg.getControls()){
    worker->setControl(i.getIdx(), i.getScaledVal());
  }
}

void EffectWorker::applyRandomControls(){
  if (!worker) return;
  LOGD(T_EffWrkr, println, "apply random ctrls");
  for (const auto& i : _effCfg.getControls()){
    worker->setControl(i.getIdx(), i.getScaledRandomVal());
  }  
}

void EffectWorker::setControlValue(size_t idx, int32_t v){
  if (idx >= _effCfg.getControls().size()){
    LOGW(T_EffWrkr, printf, "attempt to set non-exiting control:%u\n", idx);
    return;
  }
  
  if (worker)
    worker->setControl(idx, _effCfg.setValue(idx, v));
  autoSaveConfig();
};

void EffectWorker::embui_publish(Interface *interf) const {
  if (!interf){
    // no need to publish UI page if no one is listening
    if (!embui.feeders.available()) return;

    auto iface = std::make_unique<Interface>(&embui.feeders);
    _effCfg.embui_control_vals(iface.get());
    return;
  }

  _effCfg.embui_control_vals(interf);
}


////////////////////////////////////////////
/*  *** EffectCalc  implementation  ***   */

/**
 * проверка на холостой вызов для эффектов с доп. задержкой
 */
bool EffectCalc::dryrun(){
  // randomly skip frames proportional to 1/speed
  if (random8() > speed )
    return false;
  //if((millis() - lastrun - delay) < (unsigned)((255 - speed) / n)) {}
  
  //lastrun = millis();
  return true;
}

void EffectCalc::flipCanvas(){
  const int16_t h = fb->h(), w = fb->w();
  for (int16_t y = 0; y < h / 2; ++y)
    for (int16_t x = 0; x < w; ++x)
      std::swap(fb->at(x, y), fb->at(x, h - 1 - y));
}

bool EffectCalc::dryrun(float n, uint8_t delay){
  uint32_t now = millis();
  if (now - lastrun < delay + static_cast<uint32_t>((255 - clamp(speed, 0L, 255L)) / n))
    return true;
  lastrun = now;
  return false;
}

// Load palletes into array
void EffectCalc::palettesload(){
  palettes.clear();
  palettes.reserve(FASTLED_PALETTS_COUNT);
  palettes.push_back(&AcidColors_p);
  palettes.push_back(&AlcoholFireColors_p);
  palettes.push_back(&AuroraColors_p);
  palettes.push_back(&AutumnColors_p);
  palettes.push_back(&CloudColors_p);
  palettes.push_back(&CopperFireColors_p);
  palettes.push_back(&EveningColors_p);
  palettes.push_back(&ForestColors_p);
  palettes.push_back(&HeatColors_p);
  palettes.push_back(&HolyLightsColors_p);
  palettes.push_back(&LavaColors_p);
  palettes.push_back(&LithiumFireColors_p);
  palettes.push_back(&NeonColors_p);
  palettes.push_back(&NormalFire_p);
  palettes.push_back(&OceanColors_p);
  palettes.push_back(&PartyColors_p);
  palettes.push_back(&PotassiumFireColors_p);
  palettes.push_back(&RainbowColors_p);
  palettes.push_back(&RubidiumFireColors_p);
  palettes.push_back(&SodiumFireColors_p);
  palettes.push_back(&StepkosColors_p);
  palettes.push_back(&WaterfallColors_p);
  palettes.push_back(&WoodFireColors_p);
}

void EffectCalc::setPalette(int32_t value){
  // effect does not use palettes
  if (palettes.empty()) return;
  if (value < 0 || value >= palettes.size()){
    LOGW(T_Effect, printf, "palette idx out of bound:%d of %u\n", value, palettes.size());
    return;
  }
  curPalette = palettes.at(value);
  LOGV(T_Effect, printf, "Eff pallete:%d\n", value);
}

void EffectCalc::setControl(size_t idx, int32_t value){
  switch (idx){
    // speed control
    case 0:
      speed = value;
      LOGV(T_Effect, printf, "Eff speed:%d\n", value);
      break;
    // scale control
    case 1:
      scale = value;
      LOGV(T_Effect, printf, "Eff scale:%d\n", value);
      break;
    // pelette switch
    case 2:
      setPalette(value);
      break;

    default :;
  }
}
