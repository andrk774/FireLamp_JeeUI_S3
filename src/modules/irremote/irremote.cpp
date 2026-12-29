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

#include "irremote.hpp"
#include "remote_rgb.hpp"
#include "radio_fw.hpp"
#ifdef FIRELAMP_PRO
#include "gear_telemetry.hpp"
#include "ir_profiles.hpp"
#endif
#include "lamp.h"
#include "components.hpp"
#include "esp_timer.h"
#include "gpio_check.hpp"
#include "log.h"

#ifdef FIRELAMP_PRO
#define IR_TASK_STACK 5120
#else
#define IR_TASK_STACK       3072
#endif
#define IR_TASK_PRIO        tskIDLE_PRIORITY + 1
#define IR_LEARN_TIMEOUT    15000       // ms
#define IR_REPEAT_WINDOW    250000      // NEC repeat frame must follow previous frame within this time, us
#define IR_REPEAT_FLAG      0x80000000  // queue item flag for repeat frames

static constexpr const char* T_codes = "codes";
static constexpr const char* A_ir_learn = "ir_learn";
static constexpr const char* A_ir_clear = "ir_clear";
static constexpr const char* A_ir_status = "ir_status";

static constexpr std::array<const char*, static_cast<size_t>(IRRemote::action_t::count)> action_names = {
  "-",
  "⏻ Вкл/выкл",
  "Включить",
  "Выключить",
  "🔆 Яркость +",
  "🔅 Яркость -",
  "⏩ Следующий эффект",
  "⏪ Предыдущий эффект",
  "🎲 Случайный эффект",
  "🟔 Демо вкл/выкл",
  "💤 Таймер сна 30 мин",
  "🕰 Часы вкл/выкл",
#ifdef FIRELAMP_PRO
  "Красный", "Зелёный", "Синий", "Белый", "Тёплый белый",
  "Оранжевый", "Жёлтый", "Мята", "Бирюзовый", "Голубой", "Фиолетовый", "Розовый",
  "R +", "R −", "G +", "G −", "B +", "B −",
  "Гирлянда / следующий узор", "Огонь", "Светомузыка / сменить вид",
  "Ступени вверх", "Ступени вниз", "Закат 15 мин", "Цвет датчика", "Завершить шоу",
#ifdef LAMP_FEATURE_RADIO
  "Радио вкл/выкл", "Радио назад", "Радио вперёд", "Радио тише", "Радио громче",
#endif
#endif
};

#ifdef FIRELAMP_PRO
void IRRemote::_snapshot() const {
  std::lock_guard<std::mutex> lock(gear::stateMutex);
  gear::keyCount=0;
  for(size_t i=1;i<_codes.size() && gear::keyCount<gear::keys.size();++i)
    if(_codes[i])gear::keys[gear::keyCount++]={action_names[i],_codes[i]};
}
#endif

IRRemote::IRRemote() : GenericModule(T_irremote){
  embui.action.add(A_ir_learn, [this](Interface *interf, JsonVariantConst data, const char* action){
#ifdef FIRELAMP_PRO
    if(gear::childLocked)return;
#endif
    unsigned a = data.as<unsigned>();
    if(!a){_learn=action_t::none;_publish("обучение отменено");return;}
#ifdef FIRELAMP_PRO
    if(a==255 && _hasUndo){
      _learn=action_t::none;_codes=_before;_hasUndo=false;_snapshot();save();
      _publish("раскладка восстановлена");return;
    }
#endif
    if (a >= e2int(action_t::count)) return;
    _learn = static_cast<action_t>(a);
    _learn_until = millis() + IR_LEARN_TIMEOUT;
    _publish("нажмите кнопку на пульте...");
  });
  embui.action.add(A_ir_clear, [this](Interface *interf, JsonVariantConst data, const char* action){
#ifdef FIRELAMP_PRO
    if(gear::childLocked)return;
#endif
    unsigned a = data.as<unsigned>();
    if(!a||a>=_codes.size())return;
#ifdef FIRELAMP_PRO
    _before=_codes;_hasUndo=true;
#endif
    _codes[a]=0;
#ifdef FIRELAMP_PRO
    _snapshot();
#endif
    save();
    if (interf) mkEmbUIpage(interf, {}, NULL);
  });
}

IRRemote::~IRRemote(){
  stop();
  embui.action.remove(A_ir_learn);
  embui.action.remove(A_ir_clear);
}

void IRRemote::load_cfg(JsonVariantConst cfg){
  bool running = _task_h;
  stop();
  _gpio = cfg[T_gpio] | -1;
  // The GPIO form contains no codes. Only a saved code table replaces bindings.
  if (cfg[T_codes].is<JsonArrayConst>()){
    _codes.fill(0);
    JsonArrayConst codes = cfg[T_codes];
    for (size_t i = 1; i < codes.size() && i < _codes.size(); ++i)
      _codes[i] = codes[i];
  }
#ifdef FIRELAMP_PRO
  _snapshot();
#endif
  if (running) start();
}

void IRRemote::generate_cfg(JsonVariant cfg) const {
  cfg[T_gpio] = _gpio;
  JsonArray codes = cfg[T_codes].to<JsonArray>();
  for (auto c : _codes) codes.add(c);
}

void IRRemote::start(){
  if (_task_h || _gpio < 0) return;
  if (!gpio_usable(_gpio)){
    LOGE(T_irremote, printf, "GPIO %d is not usable\n", _gpio);
    return;
  }
#ifdef FIRELAMP_PRO
  _q = xQueueCreate(192,sizeof(uint32_t));
#else
  _q = xQueueCreate(8, sizeof(uint32_t));
#endif
  if (!_q) return;
  _run = true;
  _last_edge=0;_last_frame=0;_rx=false;
  if (xTaskCreate(IRRemote::_task, "irremote", IR_TASK_STACK, this, IR_TASK_PRIO, &_task_h)!=pdPASS){
    _run=false;vQueueDelete(_q);_q=nullptr;return;
  }
  pinMode(_gpio, INPUT_PULLUP);
#ifdef FIRELAMP_PRO
  _change=0;handset::stuck=false;
  {std::lock_guard<std::mutex> lock(handset::guard);handset::online=true;}
  attachInterruptArg(_gpio, IRRemote::_isr, this, CHANGE);
#else
  attachInterruptArg(_gpio, IRRemote::_isr, this, FALLING);
#endif
  LOGI(T_irremote, printf, "started on gpio %d\n", _gpio);
}

void IRRemote::stop(){
#ifdef FIRELAMP_PRO
  {std::lock_guard<std::mutex> lock(handset::guard);handset::online=handset::armed=false;}
#endif
  if (_task_h) detachInterrupt(_gpio);
  if (_task_h){
    _run = false;
    uint32_t wake = 0;
    xQueueSend(_q, &wake, 0);
    for (int i = 0; _task_h && i != 100; ++i)
      vTaskDelay(pdMS_TO_TICKS(10));
  }
  if (_q){
    vQueueDelete(_q);
    _q = nullptr;
  }
}

/*
  NEC protocol decoder, IR receiver output is active-low, ISR is called on each falling edge (start of a burst)
  intervals between falling edges:
    13.5 ms - start of a frame (9ms burst + 4.5ms space)
    11.25 ms - repeat frame (9ms burst + 2.25ms space)
    1.125 ms - logical 0, 2.25 ms - logical 1, bits are sent LSB first
*/
void IRAM_ATTR IRRemote::_isr(void* arg){
  IRRemote *self = static_cast<IRRemote*>(arg);
  int64_t now = esp_timer_get_time();
#ifdef FIRELAMP_PRO
  const bool low=digitalRead(self->_gpio)==LOW;
  const uint32_t elapsed=uint32_t(now-self->_change);
  self->_change=now;
  uint32_t item=((elapsed>65535?65535:elapsed)<<1)|uint32_t(low);
  BaseType_t awaken=pdFALSE;
  if(xQueueSendFromISR(self->_q,&item,&awaken)!=pdTRUE)
    handset::dropped.fetch_add(1,std::memory_order_relaxed);
  if(awaken)portYIELD_FROM_ISR();
  return;
#endif
  uint32_t d = now - self->_last_edge;
  self->_last_edge = now;

  if (d > 12500 && d < 14500){          // frame start
    self->_bits = 0;
    self->_data = 0;
    self->_rx = true;
    return;
  }

  if (d > 10500 && d < 12200){          // repeat frame
    self->_rx = false;
    if (now - self->_last_frame < IR_REPEAT_WINDOW){
      self->_last_frame = now;
      uint32_t r = IR_REPEAT_FLAG;
      BaseType_t woken = pdFALSE;
      xQueueSendFromISR(self->_q, &r, &woken);
      if (woken) portYIELD_FROM_ISR();
    }
    return;
  }

  if (!self->_rx) return;

  if (d > 800 && d < 1500){}                                // 0
  else if (d > 1800 && d < 2700) self->_data |= 1UL << self->_bits;   // 1
  else { self->_rx = false; return; }                       // noise

  self->_bits = self->_bits + 1;
  if (self->_bits != 32) return;
  self->_rx = false;

  uint32_t code = self->_data;
  // command byte must be followed by it's inverted copy, address could be extended (16 bit)
  if (((code >> 16) & 0xff) != (~(code >> 24) & 0xff)) return;
  self->_last_frame = now;
  BaseType_t woken = pdFALSE;
  xQueueSendFromISR(self->_q, &code, &woken);
  if (woken) portYIELD_FROM_ISR();
}

void IRRemote::_loop(){
#ifdef FIRELAMP_PRO
  using namespace handset;
  Pulses pulses;
  Gesture gesture;
  Frame last;
  uint32_t seen=0,token,loss=dropped.load(),lastHigh=millis();
  bool wasOn=myLamp.getPwr();
  {std::lock_guard<std::mutex> lock(guard);token=version;}
  bool collecting=false,muted=false;
  Sequence macro;
  unsigned cursor=3;
  uint32_t due=0;
  auto advance=[&](uint32_t now){
    if(cursor==3||int32_t(now-due)<0)return;
    auto a=macro.step[cursor++];
    if(!a||a>=unsigned(action_t::count)||gear::childLocked){cursor=3;return;}
    _exec(action_t(a),false);
    due=now+200;
  };
  auto run=[&](Sequence s,bool repeat){
    if(gear::childLocked)return;
    if(repeat){
      if(!s.step[1] && s.step[0] && s.step[0]<unsigned(action_t::count))_exec(action_t(s.step[0]),true);
      return;
    }
    macro=s;cursor=0;due=millis();advance(due);
  };
  auto finish=[&](){
    Frame f=pulses.decode(gear::cfg[gear::rc5Mode]);
    if(!f.type){
      if(pulses.n){std::lock_guard<std::mutex> lock(guard);++rejected;}
      return;
    }
    if(gear::childLocked)return;
    const uint32_t now=millis();
    const bool repeat=samePress(f,last,now-seen);
    if(f.type==Repeat){
      if(!repeat)return;
      f=last;
    }
    last=f;seen=now;
    if(!repeat)muted=false;
    Slot slot;
    if(capture(f,now,slot,repeat,&pulses)){muted=true;gesture={};cursor=3;return;}
    if(muted)return;
    if(!repeat)cursor=3;
    if(slot.type){
      gesture.press(slot,now,repeat,run);
    }else if(f.legacy())_on_code(f.legacy(),repeat);
  };
  while(_run){
    uint32_t edge;
    bool received=xQueueReceive(_q,&edge,pdMS_TO_TICKS(12)+1)==pdTRUE;
    if(!_run)break;
    // Check before finishing a frame or running a delayed step. Continuous
    // edges may prevent a queue timeout for the whole lifetime of a macro.
    const uint32_t now=millis();
    if(!received||((edge&1)&&(edge>>1)>=6500)||(cursor<3&&int32_t(now-due)>=0)){
      const bool on=myLamp.getPwr();
      std::lock_guard<std::mutex> lock(guard);
      if((wasOn&&!on)||gear::childLocked||learning(now)||token!=version){
        muted=true;gesture={};cursor=3;
      }
      wasOn=on;token=version;
    }
    if(received){
      const uint32_t lost=dropped.load();
      if(loss!=lost){
        loss=lost;
        // A prefix of a long SIRC frame could be a valid short command.
        // Drop the queued fragments and require a fresh leader.
        xQueueReset(_q);pulses.n=0;collecting=false;last={};gesture={};cursor=3;
        continue;
      }
      unsigned dt=edge>>1;
      if(!(edge&1)&&dt<150)++shortPulses;
      lastHigh=millis();stuck=false;
      if(dt>=6500 && (edge&1)){
        if(collecting)finish();
        pulses.n=0;collecting=true;
      }else if(collecting){
        if((edge&1)!=(pulses.n&1)){collecting=false;pulses.n=0;}
        else pulses.add(dt);
      }
    }else{
      if(digitalRead(_gpio)!=LOW){lastHigh=millis();stuck=false;}
      else if(millis()-lastHigh>=250)stuck=true;
      if(collecting)finish();
      pulses.n=0;collecting=false;
    }
    if(!collecting)gesture.tick(millis(),run);
    advance(millis());
  }
#else
  uint32_t code,last=0;
  while (_run){
    if (xQueueReceive(_q, &code, portMAX_DELAY) != pdTRUE || !_run) continue;
    if (code == IR_REPEAT_FLAG){ // sentinel fails NEC command complement check
      if (last) _on_code(last, true);
      continue;
    }
    if (!code) continue;
    last = code;
    _on_code(code, false);
  }
#endif
  _task_h = nullptr;
  vTaskDelete(NULL);
}

void IRRemote::_on_code(uint32_t code, bool repeat){
#ifdef FIRELAMP_PRO
  if(gear::childLocked){_learn=action_t::none;return;}
#endif
  if (!repeat){
    LOGD(T_irremote, printf, "code: %08lx\n", code);
    _last_code = code;
  }

  // learning mode
  if (_learn != action_t::none && !repeat){
    if (int32_t(_learn_until - millis()) > 0){
      // Never silently steal a binding from another action.
      for(size_t i=1;i<_codes.size();++i)if(_codes[i]==code&&i!=size_t(_learn)){
        _learn=action_t::none;_publish("уже назначено, сначала удалите привязку");return;
      }
#ifdef FIRELAMP_PRO
      _before=_codes;_hasUndo=true;
#endif
      _codes[e2int(_learn)] = code;
#ifdef FIRELAMP_PRO
      _snapshot();
#endif
      _learn = action_t::none;
      save();
      _publish("кнопка сохранена");
      return;
    }
    _learn = action_t::none;
  }

  const uint32_t now=millis();
  auto phase=_key.update(now,code,repeat);
  size_t index=0;
  for(size_t i=1;i<_codes.size();++i)if(_codes[i]==code){index=i;break;}
#ifdef FIRELAMP_PRO
  {
    std::lock_guard<std::mutex> lock(gear::stateMutex);
    gear::phase=phase;gear::lastRemote=code;gear::remoteTime=now;
    gear::action=action_names[index];
  }
#endif
  if(index){
    const auto key=static_cast<action_t>(index);
    bool again=repeat || phase!=gear::Key::press;
    if(key==action_t::pwrtoggle){
      if(again || (_lastToggle && now-_lastToggle<500))return;
      _lastToggle=now;
    }
#ifdef FIRELAMP_PRO
    if(!again && gear::cfg[gear::feedback] && myLamp.getPwr()){
      gear::feedbackUntil=now+240;gear::refresh=true;
    }
#endif
    _exec(key,again);
  }
  if (!repeat) _publish(action_names[index]);
}

void IRRemote::_exec(action_t a, bool repeat){
#ifdef FIRELAMP_PRO
  static_assert(unsigned(action_t::endShow)-unsigned(action_t::red)==unsigned(studio::Remote::end));
#ifdef LAMP_FEATURE_RADIO
  if(a>=action_t::radioToggle && a<action_t::count) {
    if(!repeat||a>=action_t::radioDown)radio_fw::remote(unsigned(a)-unsigned(action_t::radioToggle));
    return;
  }
#endif
  if(a>=action_t::red && a<=action_t::endShow){
    auto key=studio::Remote(unsigned(a)-unsigned(action_t::red));
    if(!repeat||studio::adjust(key))studio::remoteAction(key);
    return;
  }
  if(!repeat && (a==action_t::next||a==action_t::prev||a==action_t::rnd||a==action_t::demo))
    studio::remoteCancel();
#endif
  if (repeat && a != action_t::brtup && a != action_t::brtdown) return;

  switch (a){
    case action_t::pwrtoggle : EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwrtoggle)); break;
    case action_t::pwron : EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwron)); break;
    case action_t::pwroff : EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwroff)); break;
    case action_t::brtup :
    case action_t::brtdown : {
      int step = a == action_t::brtup ? 1 : -1;
      EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::brightness_step), &step, sizeof(step));
      break;
    }
    case action_t::next : EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchNext)); break;
    case action_t::prev : EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchPrev)); break;
    case action_t::rnd : EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchRnd)); break;
    case action_t::demo : {
      uint32_t v = 2;   // toggle
      EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::demo), &v, sizeof(v));
      break;
    }
    case action_t::sleep30 : {
      uint32_t m = myLamp.getSleepTimer() ? 0 : 30;
      EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::sleepTimer), &m, sizeof(m));
      break;
    }
    case action_t::clock : {
      // toggle relative to actual module state, it could be changed from WebUI
      int32_t v = !zookeeper.getModuleStatus(T_clock);
      EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::modClk), &v, sizeof(v));
      break;
    }
    default:;
  }
}

void IRRemote::_publish(const char* msg){
  if (!embui.feeders.available()) return;
  Interface interf(&embui.feeders);
  interf.json_frame_value();
  String s("последний код: ");
  char buff[12];
  std::snprintf(buff, sizeof(buff), "%08lX", _last_code);
  s += _last_code ? buff : "-";
  if (msg){
    s += ", ";
    s += msg;
  }
  interf.value(A_ir_status, s, true);
  interf.json_frame_flush();
}

void IRRemote::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_irremote", "📺 ИК-пульт");
#ifdef FIRELAMP_PRO
  interf->comment(gear::cfg[gear::rc5Mode]?"Активен RC5. Обучите кнопки, одиночные нажатия и повторы различаются автоматически.":"Авто · здесь привязки NEC и RC5. Для остальных протоколов и макросов откройте /ir.html.");
#else
  interf->comment("ИК-приемник (VS1838B, TSOP и т.п.) с выходом на GPIO. Поддерживается протокол NEC. Для назначения кнопки нажмите \"Обучить\" напротив действия, затем кнопку на пульте.");
#endif
  interf->number_constrained(T_gpio, _gpio, "GPIO ИК-приемника (-1 - отключен)", 1, -1, 48);
  interf->spacer("Кнопки пульта");
  interf->comment(A_ir_status, "последний код: -");
  interf->button_value(button_t::generic,A_ir_learn,0,"Отменить обучение");
#ifdef FIRELAMP_PRO
  interf->button_value(button_t::generic,A_ir_learn,255,"Вернуть прошлую раскладку");
#endif
  char buff[12];
  for (size_t i = 1; i != _codes.size(); ++i){
#ifdef FIRELAMP_PRO
    if(i==unsigned(action_t::red))interf->spacer("RGB · включите лампу перед выбором");
    if(i==unsigned(action_t::garland))interf->spacer("Шоу на лампе");
#endif
    interf->json_section_line();
      String lbl(action_names[i]);
      lbl += ": ";
      if (_codes[i]){
        std::snprintf(buff, sizeof(buff), "%08lX", _codes[i]);
        lbl += buff;
      } else
        lbl += "не задана";
      interf->comment(lbl);
      interf->button_value(button_t::generic, A_ir_learn, static_cast<int>(i), "Обучить");
      interf->button_value(button_t::generic, A_ir_clear, static_cast<int>(i), "✖", P_RED);
    interf->json_section_end();
  }
  interf->spacer();
  mkEmbUIpage_footer(interf);
}
