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

/**
 * @brief Telegram bot to control the lamp
 * polls Telegram Bot API for updates in a background task, only chats from a whitelist are allowed to control the lamp
 */
class TelegramBot : public GenericModule {

  struct TelegramCfg {
    std::string token;
    std::vector<int64_t> chats;     // allowed chat ids
    std::vector<int64_t> read, members;
#ifdef FIRELAMP_PRO
    std::vector<int64_t> english;
#endif
    bool quiet{false};
    uint32_t interval{5};           // poll interval, seconds
    bool notify{false};             // send message on boot
  };

  /**
   * @brief polling task's state, it is shared with the task and could outlive the module,
   * so stop() never has to wait for a network request to finish
   */
  struct Worker {
    TelegramCfg cfg;
    std::shared_ptr<Worker> prev;   // previous worker, could still be finishing it's last request
    std::atomic<bool> run{true};
    std::atomic<bool> done{false};
    int64_t offset{0};              // last processed update_id + 1
    bool notified{false};

    int64_t sender{0}, pendingChat{0};
    uint32_t pendingAt{0};
    std::string pending;
#ifdef FIRELAMP_PRO
    std::string markup;
#endif
    void flush();
    void loop();
    // fetch one update, returns true if there could be more of them waiting
    bool poll();
    void process(int64_t chat, const char* text);
    void send(int64_t chat, const std::string &text);
    std::string status() const;
  };

  TelegramCfg _cfg;
  std::shared_ptr<Worker> _worker;  // running worker
  std::shared_ptr<Worker> _last;    // stopped worker, next one continues from it's state

  static void _task(void* arg);

  // pack class configuration into JsonObject
  void generate_cfg(JsonVariant cfg) const override;

  // load class configuration from a JsonObject
  void load_cfg(JsonVariantConst cfg) override;

public:
  TelegramBot() : GenericModule(T_telegram) {}
  ~TelegramBot(){ stop(); }

  void start() override;
  void stop() override;

  // build module's setup page
  void mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action) override;
};
