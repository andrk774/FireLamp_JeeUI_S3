#include <ArduinoJson.h>
#include <algorithm>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <functional>
#include <iostream>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

#define LOGD(...)
#define LOGV(...)
#define LOGI(...)
#define LOGW(...)
#define LOGE(...)
#define pdMS_TO_TICKS(ms) (ms)
unsigned events = 0;
#define EVT_POST(...) (++events)
#define EVT_POST_DATA(base, id, ptr, size) do { (void)(ptr); ++events; } while (0)
static uint32_t tick=10000;
uint32_t millis() { return tick; }
constexpr unsigned PWR_REQ_INTERVAL = 5000;

enum class fade_t { off, on, preset };
class LEDFader {
public:
  static LEDFader* getInstance() { static LEDFader f; return &f; }
  void fadelight(int) {}
};
class Lamp {
public:
  uint8_t _brightnessScale{100}, globalBrightness{25};
  bool powered{false};
  unsigned displayWrites{0}, saves{0};
  struct { struct { bool fadeEffects{false}; } flag; } opts;
  bool getPwr() const { return powered; }
  void _brightness(int, bool = false) { ++displayWrites; }
  void _save_state_deferred() { ++saves; }
  bool _sleepTask=true;
  uint32_t _sleepDeadline=0;
  uint32_t getSleepTimer() const;
  void setBrightness(uint8_t, fade_t, bool);
} myLamp;

struct CRGB {
  uint8_t r{}, g{}, b{};
  CRGB() = default;
  CRGB(uint8_t r, uint8_t g, uint8_t b) : r(r), g(g), b(b) {}
};
class RealtimeReceiver {
public:
  std::mutex _bmtx;
  std::vector<CRGB> _buff = std::vector<CRGB>(2);
  uint32_t last_data{0}, _last_pkt{0}, _last_pwr_req{0};
  struct { bool autopwr{true}; } _cfg;
  void _put_pixels(size_t, const uint8_t*, size_t);
};

#define pdPASS 1
#define TG_TASK_STACK 1
#define TG_TASK_PRIO 1
#define GH_TASK_STACK 1
#define GH_TASK_PRIO 1
#define TG_API "https://telegram/"
unsigned tasks = 0;
bool task_create_ok = true;
int xTaskCreate(void (*)(void*), const char*, unsigned, void*, unsigned, void*) {
  if (task_create_ok) ++tasks;
  return task_create_ok ? pdPASS : 0;
}
// stop() must not wait for a task, any delay in it would be a blocked caller
unsigned waits = 0;
void vTaskDelay(unsigned) { ++waits; }

// canned getUpdates responses
std::vector<std::string> responses;
std::string last_url;
namespace https {
using cancel_cb_t = std::function<bool()>;
int get(const char* url, std::string &body, size_t, const cancel_cb_t &) {
  last_url = url;
  body = responses.empty() ? "{\"result\":[]}" : responses.front();
  if (!responses.empty()) responses.erase(responses.begin());
  return 200;
}
}

class TelegramBot {
public:
  struct TelegramCfg { std::string token; };
  struct Worker {
    TelegramCfg cfg;
    std::shared_ptr<Worker> prev;
    std::atomic<bool> run{true};
    std::atomic<bool> done{false};
    int64_t offset{0};
    unsigned processed{0};
    bool poll();
    void process(int64_t, const char*) { ++processed; }
  };
  TelegramCfg _cfg;
  std::shared_ptr<Worker> _worker, _last;
  static void _task(void*) {}
  void start();
  void stop();
};
constexpr const char *T_repo = "repo", *T_asset = "asset", *T_interval = "interval", *T_autoupd = "autoupd";
#define GH_DEFAULT_REPO "default/repo"
#define GH_DEFAULT_ASSET "firmware-esp32.bin"
class GitHubUpdater {
public:
  struct UpdaterCfg { std::string repo, asset; unsigned interval; bool autoupd; };
  struct Worker {
    UpdaterCfg cfg;
    std::shared_ptr<Worker> prev;
    std::atomic<bool> run{true};
    std::atomic<bool> done{false};
    std::string bin_url;
  };
  UpdaterCfg _cfg;
  std::shared_ptr<Worker> _worker, _last;
  static void _task(void*) {}
  void start();
  void stop();
  void load_cfg(JsonVariantConst);
};

#include "../../src/lamp_state.ipp"
#include "../../src/modules/telegram/telegram_worker.ipp"
#include "../../src/modules/ghupdate/update_worker.ipp"
#include "../../src/modules/realtime/pixel_receiver.ipp"

int main() {
  {

  Lamp lamp;
  tick=UINT32_MAX-59999;
  lamp._sleepDeadline=tick+120000;
  assert(lamp.getSleepTimer()==2);
  tick=UINT32_MAX;
  assert(lamp.getSleepTimer()==2);
  tick=0;
  assert(lamp.getSleepTimer()==1);
  tick=59999;
  assert(lamp.getSleepTimer()==1);
  tick=60000;
  assert(lamp.getSleepTimer()==0);
  tick=60001;
  assert(lamp.getSleepTimer()==0);
    tick=10000;
  }
  myLamp.setBrightness(60, fade_t::off, false);
  assert(myLamp.globalBrightness == 60 && myLamp.saves == 1);
  assert(myLamp.displayWrites == 0 && events == 1); // no flash while powered off
  myLamp.setBrightness(255, fade_t::off, false);
  assert(myLamp.globalBrightness == 100);
  myLamp.powered = true;
  myLamp.setBrightness(30, fade_t::off, false);
  assert(myLamp.globalBrightness == 30 && myLamp.displayWrites == 1);
  myLamp.setBrightness(12, fade_t::off, true);
  assert(myLamp.globalBrightness == 30 && myLamp.saves == 3);

  RealtimeReceiver receiver;
  const uint8_t pixels[] = {1, 2, 3, 4, 5, 6};
  myLamp.powered = false;
  events = 0;
  receiver._put_pixels(2, pixels, 6);
  receiver._put_pixels(0, pixels, 2);
  assert(receiver._last_pkt == 0 && events == 0);
  receiver._put_pixels(1, pixels, 6);
  assert(receiver._buff[1].r == 1 && receiver._buff[1].b == 3);
  assert(receiver._last_pkt == 10000 && events == 1);
  receiver._put_pixels(200, pixels, 6);
  assert(events == 1);

  // stop() returns at once, the task keeps it's state until it finishes
  TelegramBot bot;
  bot._cfg.token = "t";
  bot.start();
  auto first = bot._worker;
  assert(first && tasks == 1 && first->cfg.token == "t");
  bot.stop();
  assert(!bot._worker && !first->run && waits == 0);
  // next worker is chained to the one that could still be running
  bot.start();
  assert(tasks == 2 && bot._worker->prev == first && !bot._last);
  // failed task creation keeps the chain
  auto second = bot._worker;
  bot.stop();
  task_create_ok = false;
  bot.start();
  assert(!bot._worker && bot._last == second);
  task_create_ok = true;

  // pending updates are drained, backlog is skipped on start
  TelegramBot::Worker w;
  responses = {"{\"result\":[{\"update_id\":10,\"message\":{\"chat\":{\"id\":1},\"text\":\"old\"}}]}"};
  assert(!w.poll() && w.offset == 11 && w.processed == 0);
  responses = {"{\"result\":[{\"update_id\":11,\"message\":{\"chat\":{\"id\":1},\"text\":\"a\"}}]}",
               "{\"result\":[{\"update_id\":12,\"message\":{\"chat\":{\"id\":1},\"text\":\"b\"}}]}"};
  while (w.poll()) {}
  assert(w.processed == 2 && w.offset == 13);
  assert(last_url.find("offset=13") != std::string::npos);
  // an update fetched during shutdown stays unconfirmed for the next worker
  responses = {"{\"result\":[{\"update_id\":13,\"message\":{\"chat\":{\"id\":1},\"text\":\"c\"}}]}"};
  w.run = false;
  assert(!w.poll() && w.offset == 13 && w.processed == 2);

  // new config gets a new worker without search results of the previous one
  GitHubUpdater updater;
  updater.start();
  auto old = updater._worker;
  old->bin_url = "old.bin";
  JsonDocument cfg;
  cfg["repo"] = "new/repo";
  cfg["asset"] = "new.bin";
  waits = 0;
  updater.load_cfg(cfg.as<JsonVariantConst>());
  assert(waits == 0 && !old->run && updater._worker != old && updater._worker->prev == old);
  assert(updater._cfg.repo == "new/repo" && updater._worker->cfg.asset == "new.bin");
  assert(updater._worker->bin_url.empty());
  std::cout << "State: brightness, pixel filtering, non-blocking stop, telegram drain and OTA invalidation passed\n";
}
