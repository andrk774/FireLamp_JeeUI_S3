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

#ifdef LAMP_FEATURE_GHUPDATE

#include "ghupdate.hpp"
#include "main.h"
#include "EmbUI.h"
#include "https_client.hpp"
#ifdef FIRELAMP_PRO
#include "pro_progress.hpp"
#include "gear_logic.hpp"
#endif
#include "log.h"

#define GH_TASK_STACK     8192
#define GH_TASK_PRIO      tskIDLE_PRIORITY + 1
#include "esp_ota_ops.h"
#define GH_FIRST_CHECK    (60 * 1000U)          // first automatic check after boot, ms
// release assets are built by CI as firmware-<chip>.bin, upstream releases have different layout and must not be installed
#define GH_DEFAULT_REPO   "andrk774/FireLamp_JeeUI_S3"
#define GH_DEFAULT_ASSET  "firmware-" CONFIG_IDF_TARGET ".bin"

static constexpr const char* T_repo = "repo";
static constexpr const char* T_asset = "asset";
static constexpr const char* T_autoupd = "autoupd";
static constexpr const char* A_ghupd_check = "ghupd_check";
static constexpr const char* A_ghupd_install = "ghupd_install";
static constexpr const char* A_ghupd_status = "ghupd_status";

// parse version string like "v4.2.1" into comparable integer
static uint32_t parse_version(const char* s){
  while (*s && !isdigit(static_cast<unsigned char>(*s))) ++s;
  unsigned maj{0}, min{0}, rev{0};
  std::sscanf(s, "%u.%u.%u", &maj, &min, &rev);
  return maj << 16 | min << 8 | rev;
}

GitHubUpdater::GitHubUpdater() : GenericModule(T_ghupdate){
  embui.action.add(A_ghupd_check, [this](Interface *interf, JsonVariantConst data, const char* action){
    if (_worker) _worker->request = cmd_t::check;
  });
  embui.action.add(A_ghupd_install, [this](Interface *interf, JsonVariantConst data, const char* action){
    if (_worker) _worker->request = cmd_t::install;
  });
}

GitHubUpdater::~GitHubUpdater(){
  stop();
  embui.action.remove(A_ghupd_check);
  embui.action.remove(A_ghupd_install);
}

void GitHubUpdater::generate_cfg(JsonVariant cfg) const {
  cfg[T_repo] = _cfg.repo;
  cfg[T_asset] = _cfg.asset;
  cfg[T_interval] = _cfg.interval;
  cfg[T_autoupd] = _cfg.autoupd;
}

#include "update_worker.ipp"

void GitHubUpdater::_task(void* arg){
  auto w = static_cast<std::shared_ptr<Worker>*>(arg);
  (*w)->loop();
  (*w)->done = true;
  delete w;
  vTaskDelete(NULL);
}

void GitHubUpdater::Worker::loop(){
  // two OTA writers must not overlap, wait for the previous worker to finish
  if (prev){
    while (!prev->done)
      vTaskDelay(pdMS_TO_TICKS(100));
    prev.reset();
  }

  uint32_t started = millis();
  while (run){
    // short waits to quit soon after stop request
    vTaskDelay(pdMS_TO_TICKS(100));
    if (!run) break;

    cmd_t cmd = request.exchange(cmd_t::none);

    // periodic check
    if (cmd == cmd_t::none && cfg.interval && millis() - started > GH_FIRST_CHECK &&
        (!last_check || millis() - last_check > cfg.interval * 3600000U))
      cmd = cmd_t::check;

    if (cmd == cmd_t::none || !WiFi.isConnected()) continue;

    if (cmd == cmd_t::check){
      check();
      if (run && newer && cfg.autoupd && bin_url.length()){
#ifdef FIRELAMP_PRO
        if(gear::childLocked || !firelamp::rail.safe(millis())){
          set_status("Автообновление отложено. Проверьте блокировку и питание 5 В.");
          continue;
        }
#endif
        install();
      }
    } else if (cmd == cmd_t::install){
      if (bin_url.empty()) check();
      if (run) install();
    }
  }
}

void GitHubUpdater::Worker::check(){
  // A failed check must not leave a previously discovered binary eligible for installation.
  bin_url.clear();
  latest.clear();
  newer = false;
  last_check = millis();
  set_status("проверка...");
  std::string url("https://api.github.com/repos/");
  url += cfg.repo;
  url += "/releases/latest";

  std::string body;
  int code = https::get(url.c_str(), body, 32768, [this](){ return !run.load(); });
  if (code != 200){
#ifdef FIRELAMP_PRO
    if(code==-10)set_status("Нет подключения к сети");
    else if(code==-11)set_status("Проверьте часы перед проверкой сертификата");
    else if(code==-12)set_status("DNS не нашёл сервер GitHub");
    else if(code==-2)set_status("Ошибка подключения HTTPS или проверки сертификата");
    else
#endif
    set_status("ошибка запроса к GitHub, код: " + std::to_string(code));
    return;
  }

  JsonDocument filter;
  filter["tag_name"] = true;
  filter["assets"][0]["name"] = true;
  filter["assets"][0]["size"] = true;
  filter["assets"][0]["browser_download_url"] = true;
  JsonDocument doc;
  if (deserializeJson(doc, body, DeserializationOption::Filter(filter))){
    set_status("ошибка разбора ответа GitHub");
    return;
  }

  latest = doc["tag_name"] | "";
  bin_url.clear();
  const auto *slot=esp_ota_get_next_update_partition(nullptr);
  size_t bytes=0;
  for (JsonObject a : doc["assets"].as<JsonArray>()){
    std::string_view name(a["name"] | "");
    if (name == cfg.asset && name.size()>4 && name.substr(name.size()-4)==".bin"){
      bytes=a["size"] | 0U;
      if (!slot || !bytes || bytes>slot->size) {
        set_status("Недостаточно места OTA или неизвестный размер файла");
        return;
      }
      bin_url = a["browser_download_url"] | "";
      break;
    }
  }

  newer = parse_version(latest.c_str()) > parse_version(LAMPFW_VERSION_STRING);
  std::string s("текущая версия: " LAMPFW_VERSION_STRING ", последний выпуск: ");
  s += latest;
  if (!newer)
    s += " - обновление не требуется";
  else if (bin_url.length())
    s += " — " + std::to_string(bytes) + " Б, раздел OTA " + std::to_string(slot->size) + " Б";
  else
    s += " - доступно обновление, но в выпуске нет подходящего .bin файла, обновите прошивку вручную через страницу /update или ESPWebFlasher";
  set_status(s);
}

void GitHubUpdater::Worker::install(){
  if (bin_url.empty()){
    set_status("нет файла прошивки для установки");
    return;
  }
  set_status("загрузка и установка прошивки " + latest + "...");
  LOGI(T_ghupdate, println, "Starting GitHub OTA");

  std::string error;
  if (https::ota(bin_url.c_str(), error, [this](){
#ifdef FIRELAMP_PRO
    if(gear::childLocked || (cfg.autoupd && !firelamp::rail.safe(millis())))return true;
#endif
    return !run.load();
  }) != 200){
    set_status("ошибка обновления: " + error);
    return;
  }
  set_status("прошивка обновлена, перезагрузка...");
  vTaskDelay(pdMS_TO_TICKS(3000));
  ESP.restart();
}

void GitHubUpdater::Worker::set_status(const std::string &s){
  LOGI(T_ghupdate, println, s.c_str());
  {
    std::lock_guard<std::mutex> lock(_mtx);
    _status = s;
  }
  if (!embui.feeders.available()) return;
  Interface interf(&embui.feeders);
  interf.json_frame_value();
  interf.value(A_ghupd_status, s.c_str(), true);
  interf.json_frame_flush();
}

std::string GitHubUpdater::Worker::get_status(){
  std::lock_guard<std::mutex> lock(_mtx);
  return _status;
}

void GitHubUpdater::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_ghupdate", "⬆ Обновление прошивки с GitHub");
  interf->comment("Проверка новых выпусков прошивки в GitHub Releases и обновление по воздуху. Для установки выпуск должен содержать файл прошивки .bin, имя которого содержит шаблон.");
  interf->text(T_repo, _cfg.repo.c_str(), "Репозиторий (владелец/имя)");
  interf->text(T_asset, _cfg.asset.c_str(), "Точное имя файла прошивки (.bin)");
  interf->number_constrained(T_interval, static_cast<int>(_cfg.interval), "Период проверки, ч (0 - только вручную)", 1, 0, 720);
  interf->checkbox(T_autoupd, _cfg.autoupd, "Устанавливать обновление автоматически");
  String id("set_modcfg_");
  id += label;
  interf->button(button_t::submit, id.c_str(), "✅ Применить");
  interf->spacer("Состояние");
  interf->comment(A_ghupd_status, _worker ? _worker->get_status().c_str() : "модуль остановлен");
  interf->json_section_line("ghupd_btns");
    interf->button(button_t::generic, A_ghupd_check, "🔎 Проверить сейчас");
    interf->button(button_t::generic, A_ghupd_install, "⬆ Установить", P_RED);
  interf->json_section_end();
  interf->button(button_t::generic, A_ui_page_modules, "🔙 Выход", P_GREEN);
  interf->json_frame_flush();
}

#endif  // LAMP_FEATURE_GHUPDATE
