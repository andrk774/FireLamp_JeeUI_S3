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

#ifdef LAMP_FEATURE_TELEGRAM

#include "telegram.hpp"
#include "main.h"
#include "lamp.h"
#include "components.hpp"
#include "modules/mod_textq.hpp"
#include "https_client.hpp"
#include "log.h"

#define TG_TASK_STACK     8192
#define TG_TASK_PRIO      tskIDLE_PRIORITY + 1
#define TG_API            "https://api.telegram.org/bot"

static constexpr const char* T_token = "token";
static constexpr const char* T_chats = "chats";
static constexpr const char* T_notify = "notify";

static constexpr const char* TG_HELP =
  "Команды:\n"
  "/status - состояние лампы\n"
  "/on, /off - включить/выключить\n"
  "/next, /prev - следующий/предыдущий эффект\n"
  "/effect N - эффект номер N\n"
  "/bri N - яркость\n"
  "/demo [0|1] - демо-режим\n"
  "/sleep N - таймер сна, мин (0 - отключить)\n"
  "/msg текст - вывести текст бегущей строкой";

void TelegramBot::load_cfg(JsonVariantConst cfg){
  // polling task must not run while config is changing
  bool running = _worker != nullptr;
  stop();
  _cfg.token = cfg[T_token] | "";
  _cfg.interval = std::clamp<uint32_t>(cfg[T_interval] | 5U, 2U, 300U);
  _cfg.notify = cfg[T_notify];
  // parse comma separated list of chat ids
  _cfg.chats.clear();
  const char* s = cfg[T_chats] | "";
  while (*s){
    char *end;
    long long id = std::strtoll(s, &end, 10);
    if (end == s){ ++s; continue; }
    _cfg.chats.push_back(id);
    s = end;
  }
  if (running) start();
}

void TelegramBot::generate_cfg(JsonVariant cfg) const {
  cfg[T_token] = _cfg.token;
  cfg[T_interval] = _cfg.interval;
  cfg[T_notify] = _cfg.notify;
  std::string chats;
  for (auto c : _cfg.chats){
    if (chats.length()) chats += ',';
    chats += std::to_string(c);
  }
  cfg[T_chats] = chats;
}

void TelegramBot::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  JsonDocument doc;
  generate_cfg(doc.to<JsonObject>());
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_telegram", "✈ Telegram бот");
  interf->comment("Создайте бота через @BotFather и укажите его токен. Узнать свой chat id можно у бота @userinfobot. Команды бота: /status /on /off /next /prev /effect N /bri N /demo /sleep N /msg текст");
  interf->password(T_token, _cfg.token.c_str(), "Токен бота");
  interf->text(T_chats, doc[T_chats].as<const char*>(), "Разрешенные chat id (через запятую)");
  interf->number_constrained(T_interval, static_cast<int>(_cfg.interval), "Период опроса, с", 1, 2, 300);
  interf->checkbox(T_notify, _cfg.notify, "Сообщать о включении контроллера");
  mkEmbUIpage_footer(interf);
}

void TelegramBot::start(){
  if (_worker || _cfg.token.empty()) return;
  auto w = std::make_shared<Worker>();
  w->cfg = _cfg;
  w->prev = std::move(_last);
  auto arg = new std::shared_ptr<Worker>(w);
  if (xTaskCreate(TelegramBot::_task, "telegram", TG_TASK_STACK, arg, TG_TASK_PRIO, NULL) != pdPASS){
    LOGE(T_telegram, println, "can't create task");
    _last = std::move(w->prev);
    delete arg;
    return;
  }
  _worker = std::move(w);
}

void TelegramBot::stop(){
  if (!_worker) return;
  // the task quits on it's own after current network operation is cancelled, it owns it's state
  _worker->run = false;
  _last = std::move(_worker);
}

void TelegramBot::_task(void* arg){
  auto w = static_cast<std::shared_ptr<Worker>*>(arg);
  (*w)->loop();
  (*w)->done = true;
  delete w;
  vTaskDelete(NULL);
}

void TelegramBot::Worker::loop(){
  // continue from the state of a previous worker when it's finished
  if (prev){
    while (!prev->done)
      vTaskDelay(pdMS_TO_TICKS(100));
    offset = prev->offset;
    notified = prev->notified;
    prev.reset();
  }

  LOGI(T_telegram, println, "bot started");
  while (run){
    if (WiFi.isConnected()){
      if (cfg.notify && !notified){
        notified = true;
        std::string m("💡 ");
        m += embui.hostname();
        m += " запущена, IP: ";
        m += WiFi.localIP().toString().c_str();
        for (auto c : cfg.chats){
          if (!run) break;
          send(c, m);
        }
      }
      // get all pending updates at once, poll interval applies only when there is nothing to do
      while (run && poll()){}
    }
    // short waits to quit soon after stop request
    uint32_t started = millis();
    while (run && millis() - started < cfg.interval * 1000)
      vTaskDelay(pdMS_TO_TICKS(100));
  }
  LOGI(T_telegram, println, "bot stopped");
}

bool TelegramBot::Worker::poll(){
  std::string url(TG_API);
  url += cfg.token;
  // Fetch one update at a time so several long messages cannot exceed the response budget.
  url += "/getUpdates?timeout=0&limit=1&allowed_updates=%5B%22message%22%5D&offset=";
  // on start skip messages sent while the lamp was offline, only the last update is fetched to get it's id
  bool skip_backlog = !offset;
  url += skip_backlog ? "-1" : std::to_string(offset);

  std::string body;
  int code = https::get(url.c_str(), body, 65536, [this](){ return !run.load(); });
  if (code != 200){
    LOGW(T_telegram, printf, "getUpdates code: %d\n", code);
    return false;
  }

  JsonDocument filter;
  filter["result"][0]["update_id"] = true;
  filter["result"][0]["message"]["chat"]["id"] = true;
  filter["result"][0]["message"]["text"] = true;
  JsonDocument doc;
  if (deserializeJson(doc, body, DeserializationOption::Filter(filter))) return false;

  bool got{false};
  for (JsonObject u : doc["result"].as<JsonArray>()){
    // update stays unconfirmed, next worker will handle it
    if (!run) return false;
    offset = u["update_id"].as<int64_t>() + 1;
    if (skip_backlog) continue;
    got = true;
    int64_t chat = u["message"]["chat"]["id"];
    const char* text = u["message"]["text"];
    if (chat && text) process(chat, text);
  }
  // no updates at all - start from the beginning next time
  if (skip_backlog && !offset) offset = 1;
  return got;
}

void TelegramBot::Worker::process(int64_t chat, const char* text){
  if (std::find(cfg.chats.cbegin(), cfg.chats.cend(), chat) == cfg.chats.cend()){
    LOGW(T_telegram, printf, "chat %lld is not allowed\n", chat);
    send(chat, "⛔ Доступ запрещен. Ваш chat id: " + std::to_string(chat) + "\nДобавьте его в настройках модуля Telegram на лампе.");
    return;
  }

  std::string_view cmd(text);
  std::string_view arg;
  auto sp = cmd.find(' ');
  if (sp != cmd.npos){
    arg = cmd.substr(sp + 1);
    cmd = cmd.substr(0, sp);
  }
  // strip bot name from commands like /on@mybot
  auto at = cmd.find('@');
  if (at != cmd.npos) cmd = cmd.substr(0, at);
  int32_t n = std::atoi(std::string(arg).c_str());
  LOGD(T_telegram, printf, "cmd from %lld: %s\n", chat, text);

  if (cmd == "/on")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwron));
  else if (cmd == "/off")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwroff));
  else if (cmd == "/next")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchNext));
  else if (cmd == "/prev")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchPrev));
  else if (cmd == "/effect" && arg.length()){
    uint32_t e = n;
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchTo), &e, sizeof(e));
  } else if (cmd == "/bri" && arg.length()){
    int b = std::clamp<int32_t>(n, 0, myLamp.getBrightnessScale());
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::brightness), &b, sizeof(b));
  } else if (cmd == "/demo"){
    uint32_t v = arg.length() ? n : 2;
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::demo), &v, sizeof(v));
  } else if (cmd == "/sleep"){
    uint32_t v = n;
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::sleepTimer), &v, sizeof(v));
  } else if (cmd == "/msg" && arg.length()){
    auto scroller = zookeeper.getModulePtr(T_txtscroll);
    if (!scroller){
      send(chat, "Модуль бегущей строки выключен");
      return;
    }
    TextMessage m(std::string(arg).c_str());
    static_cast<ModTextDisplay*>(scroller)->enqueueMSG(std::move(m));
  } else if (cmd != "/status"){
    send(chat, TG_HELP);
    return;
  }

  // let the lamp process command, then report state
  vTaskDelay(pdMS_TO_TICKS(500));
  send(chat, status());
}

std::string TelegramBot::Worker::status() const {
  std::string s(myLamp.getPwr() ? "💡 Включена" : "⚫ Выключена");
  s += "\nЭффект: ";
  s += std::to_string(e2int(myLamp.effwrkr.getCurrentEffectNumber()));
  s += " - ";
  s += myLamp.effwrkr.getCurrentEffectItem().getLbl();
  s += "\nЯркость: ";
  s += std::to_string(myLamp.getBrightness()) + "/" + std::to_string(myLamp.getBrightnessScale());
  if (myLamp.getDemoMode()) s += "\nДемо: вкл.";
  if (auto t = myLamp.getSleepTimer()) s += "\nТаймер сна: " + std::to_string(t) + " мин";
  return s;
}

void TelegramBot::Worker::send(int64_t chat, const std::string &text){
  std::string url(TG_API);
  url += cfg.token;
  url += "/sendMessage?chat_id=";
  url += std::to_string(chat);
  url += "&text=";
  url += https::urlencode(text.c_str());
  std::string body;
  int code = https::get(url.c_str(), body, 65536, [this](){ return !run.load(); });
  if (code != 200)
    LOGW(T_telegram, printf, "sendMessage code: %d\n", code);
}

#endif  // LAMP_FEATURE_TELEGRAM
