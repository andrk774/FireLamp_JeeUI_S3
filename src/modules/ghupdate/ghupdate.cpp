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
#include "log.h"

#define GH_TASK_STACK     8192
#define GH_TASK_PRIO      tskIDLE_PRIORITY + 1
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

void GitHubUpdater::load_cfg(JsonVariantConst cfg){
  bool running = _worker != nullptr;
  stop();
  _cfg.repo = cfg[T_repo] | GH_DEFAULT_REPO;
  _cfg.asset = cfg[T_asset] | GH_DEFAULT_ASSET;
  _cfg.interval = cfg[T_interval] | 24;
  _cfg.autoupd = cfg[T_autoupd];
  if (running) start();
}

void GitHubUpdater::generate_cfg(JsonVariant cfg) const {
  cfg[T_repo] = _cfg.repo;
  cfg[T_asset] = _cfg.asset;
  cfg[T_interval] = _cfg.interval;
  cfg[T_autoupd] = _cfg.autoupd;
}

void GitHubUpdater::start(){
  if (_worker) return;
  auto w = std::make_shared<Worker>();
  w->cfg = _cfg;
  w->prev = std::move(_last);
  auto arg = new std::shared_ptr<Worker>(w);
  if (xTaskCreate(GitHubUpdater::_task, "ghupdate", GH_TASK_STACK, arg, GH_TASK_PRIO, NULL) != pdPASS){
    LOGE(T_ghupdate, println, "can't create task");
    _last = std::move(w->prev);
    delete arg;
    return;
  }
  _worker = std::move(w);
}

void GitHubUpdater::stop(){
  if (!_worker) return;
  // the task quits on it's own after current download is cancelled, it owns it's state
  _worker->run = false;
  _last = std::move(_worker);
}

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
      if (run && newer && cfg.autoupd && bin_url.length())
        install();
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
    set_status("ошибка запроса к GitHub, код: " + std::to_string(code));
    return;
  }

  JsonDocument filter;
  filter["tag_name"] = true;
  filter["assets"][0]["name"] = true;
  filter["assets"][0]["browser_download_url"] = true;
  JsonDocument doc;
  if (deserializeJson(doc, body, DeserializationOption::Filter(filter))){
    set_status("ошибка разбора ответа GitHub");
    return;
  }

  latest = doc["tag_name"] | "";
  bin_url.clear();
  for (JsonObject a : doc["assets"].as<JsonArray>()){
    std::string_view name(a["name"] | "");
    if (name.find(cfg.asset) != name.npos && name.find(".bin") != name.npos){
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
    s += " - доступно обновление!";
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
  LOGI(T_ghupdate, printf, "OTA from: %s\n", bin_url.c_str());

  std::string error;
  if (https::ota(bin_url.c_str(), error, [this](){ return !run.load(); }) != 200){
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
  interf->text(T_asset, _cfg.asset.c_str(), "Шаблон имени файла прошивки");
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
