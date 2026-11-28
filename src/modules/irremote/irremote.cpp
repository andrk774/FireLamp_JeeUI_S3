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
#include "lamp.h"
#include "components.hpp"
#include "esp_timer.h"
#include "gpio_check.hpp"
#include "log.h"

#define IR_TASK_STACK       3072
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
  "🕰 Часы вкл/выкл"
};

IRRemote::IRRemote() : GenericModule(T_irremote){
  embui.action.add(A_ir_learn, [this](Interface *interf, JsonVariantConst data, const char* action){
    unsigned a = data.as<unsigned>();
    if (!a || a >= e2int(action_t::count)) return;
    _learn = static_cast<action_t>(a);
    _learn_until = millis() + IR_LEARN_TIMEOUT;
    _publish("нажмите кнопку на пульте...");
  });
  embui.action.add(A_ir_clear, [this](Interface *interf, JsonVariantConst data, const char* action){
    unsigned a = data.as<unsigned>();
    if (a < _codes.size()) _codes[a] = 0;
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
  _codes.fill(0);
  JsonArrayConst codes = cfg[T_codes];
  for (size_t i = 0; i < codes.size() && i < _codes.size(); ++i)
    _codes[i] = codes[i];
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
  _q = xQueueCreate(8, sizeof(uint32_t));
  if (!_q) return;
  _run = true;
  xTaskCreate(IRRemote::_task, "irremote", IR_TASK_STACK, this, IR_TASK_PRIO, &_task_h);
  pinMode(_gpio, INPUT_PULLUP);
  attachInterruptArg(_gpio, IRRemote::_isr, this, FALLING);
  LOGI(T_irremote, printf, "started on gpio %d\n", _gpio);
}

void IRRemote::stop(){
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

  if (++self->_bits != 32) return;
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
  uint32_t code, last{0};
  while (_run){
    if (xQueueReceive(_q, &code, portMAX_DELAY) != pdTRUE || !_run) continue;
    if (code & IR_REPEAT_FLAG){
      if (last) _on_code(last, true);
      continue;
    }
    if (!code) continue;
    last = code;
    _on_code(code, false);
  }
  _task_h = nullptr;
  vTaskDelete(NULL);
}

void IRRemote::_on_code(uint32_t code, bool repeat){
  if (!repeat){
    LOGD(T_irremote, printf, "code: %08lx\n", code);
    _last_code = code;
  }

  // learning mode
  if (_learn != action_t::none && !repeat){
    if (millis() < _learn_until){
      // a key could be bound to one action only
      for (auto &c : _codes) if (c == code) c = 0;
      _codes[e2int(_learn)] = code;
      _learn = action_t::none;
      save();
      _publish("кнопка сохранена");
      return;
    }
    _learn = action_t::none;
  }

  for (size_t i = 1; i != _codes.size(); ++i){
    if (_codes[i] == code){
      _exec(static_cast<action_t>(i), repeat);
      break;
    }
  }
  if (!repeat) _publish();
}

void IRRemote::_exec(action_t a, bool repeat){
  // only brightness keys support autorepeat on key hold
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
  interf->comment("ИК-приемник (VS1838B, TSOP и т.п.) с выходом на GPIO. Поддерживается протокол NEC. Для назначения кнопки нажмите \"Обучить\" напротив действия, затем кнопку на пульте.");
  interf->number_constrained(T_gpio, _gpio, "GPIO ИК-приемника (-1 - отключен)", 1, -1, 48);
  interf->spacer("Кнопки пульта");
  interf->comment(A_ir_status, "последний код: -");
  char buff[12];
  for (size_t i = 1; i != _codes.size(); ++i){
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
