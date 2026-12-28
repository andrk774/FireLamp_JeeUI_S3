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
#include "bridge_device.hpp"
#include <esp_random.h>
#include "components.hpp"
#include "modules/mod_textq.hpp"
#include "https_client.hpp"
#include "log.h"
#ifdef FIRELAMP_PRO
#include "pro_actions.hpp"
#include <Preferences.h>
#include "pro_pair.hpp"
static RTC_NOINIT_ATTR uint32_t recentBoots;
#endif

#define TG_TASK_STACK     8192
#define TG_TASK_PRIO      tskIDLE_PRIORITY + 1
#define TG_API            "https://api.telegram.org/bot"

static constexpr const char* T_token = "token";
static constexpr const char* T_chats = "chats";
static constexpr const char* T_notify = "notify";

static constexpr const char* TG_HELP =
  "Команды:\n"
  "/status - состояние лампы\n"
  "/on, /off, /toggle - включить/выключить\n"
  "/next, /prev, /rnd - следующий/предыдущий эффект\n"
  "/effect N - эффект номер N\n"
  "/bri N - яркость, /brightness N - проценты 0–100\n"
  "/demo [0|1] - демо-режим\n"
  "/sleep N - таймер сна, мин (0 - отключить)\n"
  "/effects [N] - страница эффектов\n"
  "/rnd fav - случайный избранный эффект\n"
  "/sensors - измерения Pro\n"
  "/msg текст - поставить в очередь на 15 с\n"
  "/cancel - отменить отложенную строку";

static std::string csv(const std::vector<int64_t>& list){
  std::string out;
  for(auto id:list){if(!out.empty())out+=',';out+=std::to_string(id);}
  return out;
}

void TelegramBot::load_cfg(JsonVariantConst cfg){
  // polling task must not run while config is changing
  bool running = _worker != nullptr;
  stop();
  _cfg.token = cfg[T_token] | "";
  _cfg.interval = std::clamp<uint32_t>(cfg[T_interval] | 5U, 2U, 300U);
  _cfg.notify = cfg[T_notify];
  _cfg.chats=bridge::ids(cfg[T_chats]|"");
  _cfg.read=bridge::ids(cfg["tgRead"]|"");
  _cfg.members=bridge::ids(cfg["tgUsers"]|"");
#ifdef FIRELAMP_PRO
  _cfg.english=bridge::ids(cfg["tgEnglish"]|"");
#endif
  _cfg.quiet=cfg["tgQuiet"]|false;
  if (running) start();
}

void TelegramBot::generate_cfg(JsonVariant cfg) const {
  cfg[T_token] = _cfg.token;
  cfg[T_interval] = _cfg.interval;
  cfg[T_notify] = _cfg.notify;
  cfg[T_chats]=csv(_cfg.chats);
  cfg["tgRead"]=csv(_cfg.read);
  cfg["tgUsers"]=csv(_cfg.members);
#ifdef FIRELAMP_PRO
  cfg["tgEnglish"]=csv(_cfg.english);
#endif
  cfg["tgQuiet"]=_cfg.quiet;
}

void TelegramBot::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  JsonDocument doc;
  generate_cfg(doc.to<JsonObject>());
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_telegram", "✈ Telegram бот");
  interf->comment("Создайте бота через @BotFather и укажите его токен. Узнать свой chat id можно у бота @userinfobot. Команды бота: /status /on /off /toggle /rnd /brightness N /next /prev /effect N /bri N /demo /sleep N /msg текст");
  interf->password(T_token, _cfg.token.c_str(), "Токен бота");
  interf->text(T_chats, doc[T_chats].as<const char*>(), "Разрешенные chat id (через запятую)");
  interf->text("tgRead",doc["tgRead"].as<const char*>(),"Чаты только для чтения");
  interf->text("tgUsers",doc["tgUsers"].as<const char*>(),"ID отправителей в группах, обязательно");
  interf->checkbox("tgQuiet",_cfg.quiet,"Без уведомлений с 22 до 8 по времени лампы");
  interf->number_constrained(T_interval, static_cast<int>(_cfg.interval), "Период опроса, с", 1, 2, 300);
#ifdef FIRELAMP_PRO
  interf->text("tgEnglish",csv(_cfg.english).c_str(),"ID чатов с ответами на английском через запятую");
#endif
  interf->checkbox(T_notify, _cfg.notify, "Сообщать о включении контроллера");
  mkEmbUIpage_footer(interf);
}

#include "telegram_worker.ipp"

void TelegramBot::_task(void* arg){
  auto w = static_cast<std::shared_ptr<Worker>*>(arg);
  (*w)->loop();
  (*w)->done = true;
  delete w;
  vTaskDelete(NULL);
}

void TelegramBot::Worker::flush(){
  if(!pendingChat || millis()-pendingAt<15000)return;
  auto scroller=zookeeper.getModulePtr(T_txtscroll);
  if(scroller && millis()-pendingAt<60000)
    static_cast<ModTextDisplay*>(scroller)->enqueueMSG(TextMessage(std::move(pending)));
  pending.clear();pendingChat=0;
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
#ifdef FIRELAMP_PRO
  if(cfg.notify&&!notified)
    recentBoots=bridge::registerBoot(recentBoots);
#endif
  while (run){
    if (WiFi.isConnected()){
      if (cfg.notify && !notified
#ifdef FIRELAMP_PRO
          && millis()>45000
#endif
      ){
        notified = true;
        time_t now=time(nullptr);
        struct tm here{};
        localtime_r(&now,&here);
        if(cfg.quiet && (now<1600000000 || here.tm_hour>=22 || here.tm_hour<8)){
#ifdef FIRELAMP_PRO
          recentBoots=0;
#endif
          continue;
        }
#ifdef FIRELAMP_PRO
        if(bridge::quiet.load()){recentBoots=0;continue;}
        Preferences versions;
        bool updated=false;
        if(versions.begin("fl-tg",false)){
          String previous=versions.getString("version","");
          updated=previous.length() && previous!=LAMPFW_VERSION_STRING;
          if(previous!=LAMPFW_VERSION_STRING)versions.putString("version",LAMPFW_VERSION_STRING);
          versions.end();
        }
        std::string m(updated?"✅ Обновлено · ":"💡 ");
#else
        std::string m("💡 ");
#endif
        m += embui.hostname();
        m += " · " LAMPFW_VERSION_STRING " · IP ";
        m += WiFi.localIP().toString().c_str();
#ifdef FIRELAMP_PRO
        if((recentBoots&65535)>1)m+=" × "+std::to_string(recentBoots&65535);
        recentBoots=0;
#endif
        for (auto c : cfg.chats){
          if (!run) break;
          send(c, m);
        }
      }
      // get all pending updates at once, poll interval applies only when there is nothing to do
      while (run && poll())flush();
    }
    // short waits to quit soon after stop request
    uint32_t started = millis();
    while (run && millis() - started < cfg.interval * 1000){
      flush();
      vTaskDelay(pdMS_TO_TICKS(100));
    }
  }
  LOGI(T_telegram, println, "bot stopped");
}

void TelegramBot::Worker::process(int64_t chat, const char* text){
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
  bool allowed=bridge::allowed(chat,sender,cfg.chats,cfg.read,cfg.members,cmd,arg.empty());
#ifdef FIRELAMP_PRO
  bool paired=false;
  {
    std::lock_guard<std::mutex> lock(private_chat::guard);
    int code=0;
    auto& link=private_chat::request;
    if(cmd=="/pair" && arg.size()==6 && bridge::number(arg,999999,code))
      paired=link.claim(code,chat,sender,millis());
    if(chat>0 && chat==sender && link.reader==chat && cmd=="/status")allowed=true;
  }
  if(paired){send(chat,"OK /status");return;}
#endif
  if(!allowed)return;
  int n=0;
  if(cmd=="/sleep" && arg.empty()){
    send(chat,"Осталось минут: "+std::to_string(myLamp.getSleepTimer()));return;
  }
  if(cmd=="/sensors"){
#ifdef FIRELAMP_PRO
    JsonDocument data;
    bridge::sensors(data.to<JsonObject>());
    std::string body;
    for(auto name:{"roomC","lux","rh","co2","amps","watts","cpuC"})
      if(!data[name].isNull())body+=std::string(name)+" "+String(data[name].as<float>(),1).c_str()+"\n";
    send(chat,body.empty()?"Нет измерений":body);
#else
    send(chat,"Датчики доступны в сборке Pro");
#endif
    return;
  }
  if(cmd=="/effects"){
    n=1;
    if(!arg.empty() && (!bridge::number(arg,999,n)||n<1)){send(chat,"/effects 1");return;}
    size_t pos=0,begin=(n-1)*8;
    std::string page;
    for(auto &e:myLamp.effwrkr.getEffectsList()){
      if(e.flags.hidden||e.eid==effect_t::empty)continue;
      if(pos>=begin && pos<begin+8)
        page+=std::to_string(e2int(e.eid))+" "+e.getLbl()+(e.flags.favorite?" ★\n":"\n");
      ++pos;
    }
    if(pos>begin+8)page+="/effects "+std::to_string(n+1);
#ifdef FIRELAMP_PRO
    if(!page.empty() && bridge::contains(cfg.chats,chat)){
      JsonDocument keys;
      auto keyboard=keys["keyboard"].to<JsonArray>();
      pos=0;
      for(auto &e:myLamp.effwrkr.getEffectsList()){
        if(e.flags.hidden||e.eid==effect_t::empty)continue;
        if(pos>=begin && pos<begin+8){
          if((pos-begin)%2==0)keyboard.add<JsonArray>();
          keyboard[(pos-begin)/2].as<JsonArray>().add(std::string("/effect ")+std::to_string(e2int(e.eid)));
        }
        ++pos;
      }
      keys["one_time_keyboard"]=true;keys["resize_keyboard"]=true;
      serializeJson(keys,markup);
    }
#endif
    send(chat,page.empty()?"Страница пуста":page);return;
  }
  if(cmd=="/cancel"){
    if(pendingChat!=chat){send(chat,"Нет отложенной строки");return;}
    pendingChat=0;pending.clear();send(chat,"Строка отменена");return;
  }
  if(cmd=="/msg"){
    if(arg.empty()||arg.size()>384){send(chat,"/msg до 384 байт");return;}
    if(!zookeeper.getModulePtr(T_txtscroll)){send(chat,"Модуль бегущей строки выключен");return;}
    if(pendingChat){send(chat,"Дождитесь отправки предыдущей строки");return;}
    pending=std::string(arg);pendingChat=chat;pendingAt=millis();
    send(chat,"В очереди бота на 15 с. Отмена — /cancel");return;
  }
  if(cmd=="/rnd"&&arg=="fav"){
    uint32_t target=0,count=0;
    for(auto &e:myLamp.effwrkr.getEffectsList())
      if(!e.flags.hidden && e.flags.favorite && e.eid!=effect_t::empty && esp_random()%++count==0)
        target=e2int(e.eid);
    if(!count){send(chat,"В избранном нет эффектов");return;}
    EVT_POST_DATA(LAMP_SET_EVENTS,e2int(evt::lamp_t::effSwitchTo),&target,sizeof(target));
    vTaskDelay(pdMS_TO_TICKS(500));send(chat,status());return;
  }
#ifdef FIRELAMP_PRO
  if(cmd!="/status"){
    const auto* a=!cmd.empty() && cmd.front()=='/'?actions::find(cmd.substr(1)):nullptr;
    actions::Command action;
    if(!a||!actions::parse(*a,arg,myLamp.getBrightnessScale(),bridge::visible,action)){
      send(chat,cmd=="/effect"?"Выберите номер через /effects":TG_HELP);return;
    }
    if(action.numeric){
      EVT_POST_DATA(LAMP_SET_EVENTS,e2int(action.id),&action.value,sizeof(action.value));
    }else EVT_POST(LAMP_SET_EVENTS,e2int(action.id));
  }
#else
  if(!arg.empty()&&!bridge::number(arg,65535,n)){send(chat,TG_HELP);return;}
  if((cmd=="/sleep"&&n>1440)||(cmd=="/demo"&&n>1)){send(chat,TG_HELP);return;}
  if(cmd=="/effect"){
    bool valid=false;
    for(auto &e:myLamp.effwrkr.getEffectsList())
      if(!e.flags.hidden&&e.eid!=effect_t::empty&&int(e.eid)==n){valid=true;break;}
    if(!valid){send(chat,"Выберите номер через /effects");return;}
  }
  LOGD(T_telegram, printf, "command received\n");

  if (cmd == "/on")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwron));
  else if (cmd == "/off")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwroff));
  else if (cmd == "/toggle")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwrtoggle));
  else if (cmd == "/rnd")
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchRnd));
  else if (cmd == "/brightness"){
    if (arg.empty() || arg.size() > 3 || arg.find_first_not_of("0123456789") != arg.npos || n > 100){
      send(chat, "/brightness 0–100");
      return;
    }
    int value = n * myLamp.getBrightnessScale() / 100;
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::brightness), &value, sizeof(value));
  }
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
  } else if (cmd != "/status"){
    send(chat, TG_HELP);
    return;
  }

#endif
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
  s += "\nНа выходе: "+std::to_string(display.engineBrightness())+"/255";
#ifdef FIRELAMP_PRO
  JsonDocument data;
  bridge::sensors(data.to<JsonObject>());
  if(!data["roomC"].isNull())s+="\nКомната: "+std::string(String(data["roomC"].as<float>(),1).c_str())+" °C";
#endif
  if (myLamp.getDemoMode()) s += "\nДемо: вкл.";
  if (auto t = myLamp.getSleepTimer()) s += "\nТаймер сна: " + std::to_string(t) + " мин";
  return s;
}

void TelegramBot::Worker::send(int64_t chat, const std::string &text){
  std::string url(TG_API);
  url += cfg.token;
  url += "/sendMessage?chat_id=";
  url += std::to_string(chat);
#ifdef FIRELAMP_PRO
  if(!markup.empty()){
    url+="&reply_markup="+https::urlencode(markup.c_str());markup.clear();
  }
#endif
  url += "&text=";
#ifdef FIRELAMP_PRO
  if(bridge::contains(cfg.english,chat)){
    std::string output=text==TG_HELP?"/status /on /off /toggle /next /prev /rnd /effect N /brightness 0-100 /demo /sleep N /effects /sensors /msg /cancel":text;
    static const char* phrases[][2]={
      {"Обновлено","Updated"},{"Включена","On"},{"Выключена","Off"},{"Эффект","Effect"},{"Яркость","Brightness"},{"На выходе","Output"},
      {"Комната","Room"},{"Демо: вкл.","Demo on"},{"Таймер сна","Sleep timer"},{"Осталось минут","Minutes left"},
      {" мин"," min"},{"Нет измерений","No measurements"},{"Страница пуста","Empty page"},{"Нет отложенной строки","Nothing queued"},
      {"Строка отменена","Message cancelled"},{"до 384 байт","up to 384 bytes"},{"Модуль бегущей строки выключен","Scrolling text is disabled"},
      {"Дождитесь отправки предыдущей строки","Waiting for the previous message"},{"В очереди бота на 15 с. Отмена — /cancel","Queued for 15 seconds. Use /cancel"},
      {"В избранном нет эффектов","No favorites"},{"Выберите номер через /effects","Choose a number via /effects"}
    };
    for(auto &p:phrases){
      auto pos=output.find(p[0]);if(pos!=std::string::npos)output.replace(pos,strlen(p[0]),p[1]);
    }
    url += https::urlencode(output.c_str());
  }else
#endif
  url += https::urlencode(text.c_str());
  std::string body;
  int code = https::get(url.c_str(), body, 65536, [this](){ return !run.load(); });
  if (code != 200)
    LOGW(T_telegram, printf, "sendMessage code: %d\n", code);
}

#endif  // LAMP_FEATURE_TELEGRAM
