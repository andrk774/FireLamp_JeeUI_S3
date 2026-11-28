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

#pragma once
#include "modules/mod_manager.hpp"
#include <atomic>
#include <memory>
#include <mutex>

/**
 * @brief Firmware updater from GitHub Releases
 * checks latest release of the repository, notifies about new versions and
 * flashes firmware over-the-air if release contains a matching .bin asset
 */
class GitHubUpdater : public GenericModule {

  struct UpdaterCfg {
    std::string repo{"vortigont/FireLamp_JeeUI"};
    std::string asset{".bin"};      // substring to match firmware asset name
    uint32_t interval{24};          // check interval, hours, 0 - manual check only
    bool autoupd{false};            // install updates automatically
  };

  enum class cmd_t { none, check, install };

  /**
   * @brief update task's state, it is shared with the task and could outlive the module,
   * so stop() never has to wait for a network request or a firmware download to finish
   * search results are bound to worker's config, so new config can't use a stale firmware link
   */
  struct Worker {
    UpdaterCfg cfg;
    std::shared_ptr<Worker> prev;   // previous worker, could still be cancelling it's download
    std::atomic<bool> run{true};
    std::atomic<bool> done{false};
    std::atomic<cmd_t> request{cmd_t::none};
    std::string latest;             // latest release tag
    std::string bin_url;            // url of a matching firmware binary
    bool newer{false};
    uint32_t last_check{0};

    void loop();
    void check();
    void install();
    void set_status(const std::string &s);
    std::string get_status();

  private:
    std::mutex _mtx;                // status is read from UI
    std::string _status{"проверка не выполнялась"};
  };

  UpdaterCfg _cfg;
  std::shared_ptr<Worker> _worker;  // running worker
  std::shared_ptr<Worker> _last;    // stopped worker, next one starts when it's finished

  static void _task(void* arg);

  // pack class configuration into JsonObject
  void generate_cfg(JsonVariant cfg) const override;

  // load class configuration from a JsonObject
  void load_cfg(JsonVariantConst cfg) override;

public:
  GitHubUpdater();
  ~GitHubUpdater();

  void start() override;
  void stop() override;

  void mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action) override;
};
