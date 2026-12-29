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

/*
    Additional WebUI pages:
     - device diagnostics
     - effects list editor (hidden / demo / favorite flags)
     - configuration backup / restore
*/

#include "main.h"
#include "extra_ui.hpp"
#include "lamp.h"
#include "display.hpp"
#include "profile.hpp"
#include "restore_plan.hpp"
#include "embuifs.hpp"
#include "nvs_flash.h"
#include "nvs_handle.hpp"
#include "esp_system.h"
#include "esp_chip_info.h"
#include "log.h"

static constexpr const char* T_ExtUI = "ExtUI";

// actions
static constexpr const char* A_ui_page_diag     = "ui_page_diag";
static constexpr const char* A_ui_page_efflist  = "ui_page_efflist";
static constexpr const char* A_ui_page_backup   = "ui_page_backup";
static constexpr const char* A_set_efflist      = "set_efflist";

// backup
static constexpr const char* URI_backup         = "/backup";
static constexpr const char* URI_restore        = "/restore";
static constexpr size_t BACKUP_MAX_FILE_SIZE = restore_plan::file_limit;
static constexpr const char* effects_manifest   = "/eff/controls.json";        // files larger than this are not included into backup
static constexpr size_t RESTORE_MAX_SIZE = restore_plan::limit;       // max size of a backup file to restore
// NVS namespaces to backup
static constexpr std::array<const char*, 2> nvs_namespaces = { T_lamp, T_module };

// effect list editor element prefixes, followed by effect number
static constexpr const char* P_efl_show = "efl_s";
static constexpr const char* P_efl_demo = "efl_d";
static constexpr const char* P_efl_fav  = "efl_f";


// ****  Diagnostics page  ****

static const char* reset_reason_str(esp_reset_reason_t r){
  switch (r){
    case ESP_RST_POWERON:   return "power-on";
    case ESP_RST_EXT:       return "external pin";
    case ESP_RST_SW:        return "software restart";
    case ESP_RST_PANIC:     return "exception/panic";
    case ESP_RST_INT_WDT:   return "interrupt watchdog";
    case ESP_RST_TASK_WDT:  return "task watchdog";
    case ESP_RST_WDT:       return "other watchdog";
    case ESP_RST_DEEPSLEEP: return "deep sleep wakeup";
    case ESP_RST_BROWNOUT:  return "brownout (low power supply voltage!)";
    case ESP_RST_SDIO:      return "SDIO";
    default:                return "unknown";
  }
}

static void diag_line(Interface *interf, const char* label, const String &value){
  String s(label);
  s += ": <b>";
  s += value;
  s += "</b>";
  interf->comment(s);
}

static void ui_page_diag(Interface *interf, JsonVariantConst data, const char* action){
  if (!interf) return;
  interf->json_frame_interface();
  interf->json_section_main(A_ui_page_diag, "🩺 Диагностика");

  char buff[64];

  interf->comment("<a href=\"/pro.html\">Открыть пульт FireLamp</a>");
  interf->spacer("Прошивка");
  diag_line(interf, "Профиль", lamp_profile);
#ifdef FIRELAMP_PRO
  if (!psramFound() || ESP.getPsramSize() < 8U * 1024 * 1024 || ESP.getFlashChipSize() < 16U * 1024 * 1024)
    diag_line(interf, "Память", "Проверьте Flash 16 МиБ и Octal PSRAM 8 МиБ");
#endif
  diag_line(interf, "Версия FireLamp", LAMPFW_VERSION_STRING);
  diag_line(interf, "Версия EmbUI", EMBUI_VERSION_STRING);
  diag_line(interf, "Сборка", __DATE__ " " __TIME__);
  diag_line(interf, "Причина последней перезагрузки", reset_reason_str(esp_reset_reason()));
  uint32_t sec = esp_timer_get_time() / 1000000;
  std::snprintf(buff, sizeof(buff), "%lu дн. %02lu:%02lu:%02lu", sec/86400, (sec/3600)%24, (sec/60)%60, sec%60);
  diag_line(interf, "Время работы", buff);

  interf->spacer("Контроллер");
  std::snprintf(buff, sizeof(buff), "%s rev %u, ядер: %u, %lu MHz", ESP.getChipModel(), ESP.getChipRevision(), ESP.getChipCores(), ESP.getCpuFreqMHz());
  diag_line(interf, "Чип", buff);
  diag_line(interf, "Flash, МиБ", String(ESP.getFlashChipSize() / (1024*1024)));
  std::snprintf(buff, sizeof(buff), "%luk (мин: %luk, макс. блок: %luk)", ESP.getFreeHeap()/1024, ESP.getMinFreeHeap()/1024, ESP.getMaxAllocHeap()/1024);
  diag_line(interf, "Свободно RAM", buff);
  if (psramFound()){
    std::snprintf(buff, sizeof(buff), "%luk из %luk", ESP.getFreePsram()/1024, ESP.getPsramSize()/1024);
    diag_line(interf, "Свободно PSRAM", buff);
  }
  std::snprintf(buff, sizeof(buff), "%uk из %uk", LittleFS.usedBytes()/1024, LittleFS.totalBytes()/1024);
  diag_line(interf, "Занято LittleFS", buff);

  interf->spacer("Сеть");
  diag_line(interf, "Имя устройства", embui.hostname());
  if (WiFi.getMode() & WIFI_MODE_STA){
    diag_line(interf, "WiFi SSID", WiFi.SSID());
    std::snprintf(buff, sizeof(buff), "%d dBm", WiFi.RSSI());
    diag_line(interf, "Уровень сигнала", buff);
    diag_line(interf, "IP", WiFi.localIP().toString());
  }
  diag_line(interf, "MAC", WiFi.macAddress());
  diag_line(interf, "MQTT", embui.mqttAvailable() ? "подключен" : "не подключен");

  interf->spacer("Лампа");
  diag_line(interf, "Питание", myLamp.getPwr() ? "вкл." : "выкл.");
  auto canvas = display.getCanvas();
  if (canvas){
    std::snprintf(buff, sizeof(buff), "%u x %u", canvas->w(), canvas->h());
    diag_line(interf, "Размер матрицы", buff);
  } else
    diag_line(interf, "Размер матрицы", "дисплей не настроен");
  std::snprintf(buff, sizeof(buff), "%u: %s", e2int(myLamp.effwrkr.getCurrentEffectNumber()), myLamp.effwrkr.getCurrentEffectItem().getLbl());
  diag_line(interf, "Текущий эффект", buff);
  diag_line(interf, "FPS (среднее за 10 с)", String(myLamp.effwrkr.getFPS()));
  diag_line(interf, "Запас стека задачи эффектов, байт", String(myLamp.effwrkr.getStackFree()));
  diag_line(interf, "Яркость", String(myLamp.getBrightness()) + " / " + String(myLamp.getBrightnessScale()));
  diag_line(interf, display.get_engine_type() == engine_t::hub75 ? "HUB75 после ограничения (0–255)" : "Команда до лимита FastLED (0–255)", String(display.engineBrightness()));
  uint32_t sleep = myLamp.getSleepTimer();
  diag_line(interf, "Таймер сна", sleep ? String(sleep) + " мин" : String("выкл."));

  interf->spacer();
  interf->button(button_t::generic, A_ui_page_diag, "🔄 Обновить");
  interf->button(button_t::generic, A_sys_page_settings, "🔙 Выход", P_GREEN);
  interf->json_frame_flush();
}


// ****  Effects list editor  ****

static void ui_page_efflist(Interface *interf, JsonVariantConst data, const char* action){
  if (!interf) return;
  interf->json_frame_interface();
  interf->json_section_main(A_ui_page_efflist, "📋 Список эффектов");
  interf->comment("👁 - показывать эффект в списке, 🟔 - использовать в Демо, ★ - избранный эффект");

  interf->json_section_begin(A_set_efflist);
  interf->checkbox(T_demoFavOnly, myLamp.getDemoFavOnly(), "Демо: только избранные эффекты");
  interf->spacer();

  String id;
  for (const auto &e : myLamp.effwrkr.getEffectsList()){
    if (e.eid == effect_t::empty) continue;
    unsigned n = e2int(e.eid);
    interf->json_section_line();
      String lbl(n);
      lbl += " - ";
      lbl += e.getLbl();
      interf->comment(lbl);
      id = P_efl_show; id += n;
      interf->checkbox(id, !e.flags.hidden, "👁");
      id = P_efl_demo; id += n;
      interf->checkbox(id, !e.flags.disabledInDemo, "🟔");
      id = P_efl_fav; id += n;
      interf->checkbox(id, e.flags.favorite, "★");
    interf->json_section_end();
  }

  interf->button(button_t::submit, A_set_efflist, "🖫 Сохранить");
  interf->json_section_end();

  interf->spacer();
  interf->button(button_t::generic, A_sys_page_settings, "🔙 Выход", P_GREEN);
  interf->json_frame_flush();
}

static void set_efflist(Interface *interf, JsonVariantConst data, const char* action){
  if (!data.is<JsonObjectConst>()) return;

  myLamp.setDemoFavOnly(data[T_demoFavOnly]);

  String id;
  for (const auto &e : myLamp.effwrkr.getEffectsList()){
    if (e.eid == effect_t::empty) continue;
    unsigned n = e2int(e.eid);
    eff_flags_t f = e.flags;
    id = P_efl_show; id += n;
    if (data[id].is<JsonVariantConst>()) f.hidden = !data[id].as<bool>();
    id = P_efl_demo; id += n;
    if (data[id].is<JsonVariantConst>()) f.disabledInDemo = !data[id].as<bool>();
    id = P_efl_fav; id += n;
    if (data[id].is<JsonVariantConst>()) f.favorite = data[id];
    myLamp.effwrkr.setEffectFlags(e.eid, f);
  }
  myLamp.effwrkr.makeIndexFileFromList();
  LOGI(T_ExtUI, println, "effects list updated");

  if (interf){
    // rebuild effects selector list in WebUI
    interf->json_frame_jscall("make_effect_list");
    interf->json_frame_flush();
    ui_page_efflist(interf, {}, NULL);
  }
}


// ****  Backup / restore  ****

// add all *.json files from a directory (recursively) into backup object
static void backup_dir(const char* path, JsonObject files, JsonArray skipped, int depth = 0){
  File dir = LittleFS.open(path);
  if (!dir || !dir.isDirectory()) return;

  for (File f = dir.openNextFile(); f; f = dir.openNextFile()){
    String fname(path);
    if (!fname.endsWith("/")) fname += "/";
    fname += f.name();
    if (f.isDirectory()){
      if (depth < 3) backup_dir(fname.c_str(), files, skipped, depth + 1);
      continue;
    }
    if (!fname.endsWith(".json")) continue;
    if (f.size() > BACKUP_MAX_FILE_SIZE) {
      if(skipped.size()<32) skipped.add(fname);
      continue;
    }
    // effects manifest is a part of firmware's FS image, restoring an old copy would break effects from newer firmware
    if (fname == effects_manifest) continue;
    files[fname] = f.readString();
  }
}

// add all integer/string keys of the NVS namespace into backup object
static void backup_nvs(const char* ns, JsonObject obj){
  nvs_iterator_t it = nullptr;
  esp_err_t err = nvs_entry_find(NVS_DEFAULT_PART_NAME, ns, NVS_TYPE_ANY, &it);
  if (err != ESP_OK) return;

  std::unique_ptr<nvs::NVSHandle> handle = nvs::open_nvs_handle(ns, NVS_READONLY, &err);
  if (err != ESP_OK){
    nvs_release_iterator(it);
    return;
  }

  while (err == ESP_OK){
    nvs_entry_info_t info;
    nvs_entry_info(it, &info);
    JsonObject o = obj[info.key].to<JsonObject>();
    o["t"] = static_cast<int>(info.type);
    switch (info.type){
      case NVS_TYPE_U8 :  { uint8_t v;  handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_I8 :  { int8_t v;   handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_U16 : { uint16_t v; handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_I16 : { int16_t v;  handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_U32 : { uint32_t v; handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_I32 : { int32_t v;  handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_U64 : { uint64_t v; handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_I64 : { int64_t v;  handle->get_item(info.key, v); o["v"] = v; break; }
      case NVS_TYPE_STR : {
        size_t len = 0;
        handle->get_item_size(nvs::ItemType::SZ, info.key, len);
        std::string s(len, '\0');
        handle->get_string(info.key, s.data(), len);
        s.resize(strnlen(s.c_str(), len));
        o["v"] = s;
        break;
      }
      default:
        obj.remove(info.key);   // blobs are not supported
    }
    err = nvs_entry_next(&it);
  }
  nvs_release_iterator(it);
}

static bool restore_nvs(const char* ns, JsonObjectConst obj){
  if (!obj.size()) return true;
  esp_err_t err;
  std::unique_ptr<nvs::NVSHandle> handle = nvs::open_nvs_handle(ns, NVS_READWRITE, &err);
  if (err != ESP_OK) return false;

  for (JsonPairConst kv : obj){
    const char* key = kv.key().c_str();
    JsonVariantConst v = kv.value()["v"];
    switch (static_cast<nvs_type_t>(kv.value()["t"].as<int>())){
      case NVS_TYPE_U8 :  if (!v.is<uint8_t>()) return false; err = handle->set_item(key, v.as<uint8_t>()); break;
      case NVS_TYPE_I8 :  if (!v.is<int8_t>()) return false; err = handle->set_item(key, v.as<int8_t>()); break;
      case NVS_TYPE_U16 : if (!v.is<uint16_t>()) return false; err = handle->set_item(key, v.as<uint16_t>()); break;
      case NVS_TYPE_I16 : if (!v.is<int16_t>()) return false; err = handle->set_item(key, v.as<int16_t>()); break;
      case NVS_TYPE_U32 : if (!v.is<uint32_t>()) return false; err = handle->set_item(key, v.as<uint32_t>()); break;
      case NVS_TYPE_I32 : if (!v.is<int32_t>()) return false; err = handle->set_item(key, v.as<int32_t>()); break;
      case NVS_TYPE_U64 : if (!v.is<uint64_t>()) return false; err = handle->set_item(key, v.as<uint64_t>()); break;
      case NVS_TYPE_I64 : if (!v.is<int64_t>()) return false; err = handle->set_item(key, v.as<int64_t>()); break;
      case NVS_TYPE_STR : if (!v.is<const char*>()) return false; err = handle->set_string(key, v.as<const char*>()); break;
      default: return false;
    }
    if (err != ESP_OK) return false;
  }
  return handle->commit() == ESP_OK;
}

static void http_backup(AsyncWebServerRequest *request){
  JsonDocument doc;
  doc["fw"] = LAMPFW_VERSION_STRING;
  const bool full = request->hasParam("full") && request->getParam("full")->value() == "1";
  doc["format"] = 2;
  doc["scope"] = full ? "full" : "presets";
  doc["profile"] = lamp_profile;
  doc["width"]=0;doc["height"]=0;
  if (auto canvas = display.getCanvas()){
    doc["width"] = canvas->w();
    doc["height"] = canvas->h();
  }
  JsonObject files = doc["files"].to<JsonObject>();
  auto skipped=doc["skipped"].to<JsonArray>();
  doc["chip"]=ESP.getChipModel();
  doc["flash"]=ESP.getFlashChipSize();
  doc["board"]=ARDUINO_BOARD;
  if (full){
    doc["host"] = embui.hostname();
    backup_dir("/", files, skipped);
    JsonObject nvs = doc["nvs"].to<JsonObject>();
    for (auto ns : nvs_namespaces) backup_nvs(ns, nvs[ns].to<JsonObject>());
  } else {
    // Only direct preset files, never network or module configuration.
    backup_dir("/eff", files, skipped, 3);
  }
  if (doc.overflowed()) return request->send(503, "text/plain", "not enough RAM");
  if (measureJson(doc) > RESTORE_MAX_SIZE)
    return request->send(413, "text/plain", "backup exceeds restore limit (256 KiB)");
  AsyncResponseStream *response = request->beginResponseStream(asyncsrv::T_application_json);
  String disp("attachment; filename=\"");
  disp += embui.hostname();
  disp += full ? "_private.json\"" : "_presets.json\"";
  response->addHeader("Cache-Control", "no-store");
  response->addHeader("Content-Disposition", disp);
  serializeJson(doc, *response);
  request->send(response);
}

// The request owns this allocation, including on disconnect. Do not share an upload
// buffer between clients. Reject a second multipart file or discontinuous chunks.
struct RestoreUpload {
  size_t length;
  bool complete, invalid;
};

static void http_restore_upload(AsyncWebServerRequest *request, const String&, size_t index, uint8_t *data, size_t len, bool final){
  auto *upload = static_cast<RestoreUpload*>(request->_tempObject);
  if (!upload && !index){
    const size_t size = std::min<size_t>(request->contentLength(), RESTORE_MAX_SIZE);
    upload = static_cast<RestoreUpload*>(calloc(1, sizeof(RestoreUpload)+size));
    request->_tempObject = upload;
  }
  if (!upload || upload->invalid) return;
  if (upload->complete || index != upload->length ||
      len > std::min<size_t>(request->contentLength(),RESTORE_MAX_SIZE)-upload->length){
    upload->invalid = true;
    return;
  }
  memcpy(reinterpret_cast<uint8_t*>(upload+1)+index,data,len);
  upload->length += len;
  upload->complete = final;
}

static void http_restore(AsyncWebServerRequest *request){
  auto *upload = static_cast<RestoreUpload*>(request->_tempObject);
  if (!upload || !upload->complete || upload->invalid)
    return request->send(400, asyncsrv::T_text_plain, "invalid upload or file exceeds 256 KiB");
  JsonDocument doc;
  auto err = deserializeJson(doc, reinterpret_cast<const char*>(upload+1), upload->length);
  free(upload);
  request->_tempObject = nullptr;
  if (err || !doc["files"].is<JsonObject>() || (doc["format"] | 1) > 2)
    return request->send(400, asyncsrv::T_text_plain, "bad backup file");
  const bool presets = doc["scope"] == "presets";
  std::vector<restore_plan::Entry> entries;
  if (!restore_plan::parse(doc["files"].as<JsonObjectConst>(),presets,entries))
    return request->send(400,"text/plain","invalid JSON file or path in backup");
  const size_t cnt=entries.size();
  if (!cnt && (presets || !doc["nvs"].size()))
    return request->send(400,"text/plain","empty backup");
  size_t needed=0;
  for (const auto &e: entries) needed += e.body.size();
  const size_t total=LittleFS.totalBytes(), used=LittleFS.usedBytes();
  const size_t staging=restore_plan::stagingBytes(entries);
  if (used>total || staging > total-used)
    return request->send(507,"text/plain","not enough space for restore");
  if (request->url() == "/restore-preview"){
    JsonDocument plan;
    plan["count"]=cnt;
    plan["bytes"]=needed;
    plan["stagingBytes"]=staging;
    plan["freeBytes"]=total-used;
    plan["includes_nvs"]=!presets && doc["nvs"].size()>0;
    plan["network_may_change"]=!presets;
    plan["different_profile"]=doc["profile"].is<const char*>() && doc["profile"] != lamp_profile;
    auto files=plan["paths"].to<JsonArray>();
    auto changes=plan["changes"].to<JsonObject>();
    for (const auto &e:entries){
      files.add(e.path);
      File current=LittleFS.open(e.path.c_str(),"r");
      if(!current) {changes[e.path]="add";continue;}
      bool same=current.size()==e.body.size();
      char block[256];
      for(size_t off=0; same && off<e.body.size(); off+=sizeof(block)){
        const size_t n=std::min(sizeof(block),e.body.size()-off);
        same=current.readBytes(block,n)==n && !memcmp(block,e.body.c_str()+off,n);
      }
      changes[e.path]=same?"same":"replace";
    }
    auto *response=request->beginResponseStream(asyncsrv::T_application_json);
    serializeJson(plan,*response);
    return request->send(response);
  }
  const char *failure = restore_plan::apply(LittleFS,entries,[&](){
    if (!presets) for (auto ns:nvs_namespaces)
      if (!restore_nvs(ns,doc["nvs"][ns].as<JsonObjectConst>())) return false;
    return true;
  });
  if (failure) return request->send(500,"text/plain",failure);

  LOGI(T_ExtUI, printf, "restored %u files from backup, rebooting\n", cnt);
  request->send(200, asyncsrv::T_text_plain, "Restored " + String(cnt) + " files, rebooting...");

  Task *t = new Task(3 * TASK_SECOND, TASK_ONCE, nullptr, &ts, false, nullptr, [](){ ESP.restart(); });
  t->enableDelayed();
}

static void ui_page_backup(Interface *interf, JsonVariantConst data, const char* action){
  if (!interf) return;
  interf->json_frame_interface();
  interf->json_section_main(A_ui_page_backup, "💾 Резервная копия");
  interf->comment("Для переноса эффектов скачайте пресеты. Личная копия также содержит настройки сети, пароли и токены. Не публикуйте её.");
  String link("<a href=\"");
  link += URI_backup;
  link += "\" download>⬇ Скачать пресеты</a>";
  interf->comment(link);
  interf->comment("<a href=\"/backup?full=1\" download>Скачать личную копию с паролями</a>");
  interf->spacer("Восстановление");
  interf->comment("После восстановления лампа перезагрузится");
  interf->file_form("restore", URI_restore, "Файл резервной копии (.json)");
  interf->spacer();
  interf->button(button_t::generic, A_sys_page_settings, "🔙 Выход", P_GREEN);
  interf->json_frame_flush();
}


// ****  registration  ****

void extra_ui_register(){
  embui.action.add(A_ui_page_diag, ui_page_diag);
  embui.action.add(A_ui_page_efflist, ui_page_efflist);
  embui.action.add(A_set_efflist, set_efflist);
  embui.action.add(A_ui_page_backup, ui_page_backup);

  embui.server.on(URI_backup, HTTP_GET, http_backup);
  embui.server.on("/restore-preview", HTTP_POST, http_restore, http_restore_upload);
  embui.server.on(URI_restore, HTTP_POST, http_restore, http_restore_upload);
}

void extra_ui_settings_buttons(Interface *interf){
  interf->button(button_t::generic, A_ui_page_efflist, "📋 Список эффектов");
  interf->button(button_t::generic, A_ui_page_diag, "🩺 Диагностика");
  interf->button(button_t::generic, A_ui_page_backup, "💾 Резервная копия");
}
