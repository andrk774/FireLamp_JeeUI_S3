// FireLamp_JeeUI, GPL-3.0-or-later. See telegram.cpp for authors and license.
#pragma once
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
  filter["result"][0]["message"]["from"]["id"] = true;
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
#ifdef LAMP_FEATURE_TELEGRAM
    sender=u["message"]["from"]["id"]|int64_t(0);
#endif
    if (chat && text) process(chat, text);
  }
  // no updates at all - start from the beginning next time
  if (skip_backlog && !offset) offset = 1;
  return got;
}
