// FireLamp_JeeUI, GPL-3.0-or-later. See ghupdate.cpp for authors and license.
#pragma once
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

void GitHubUpdater::load_cfg(JsonVariantConst cfg){
  bool running = _worker != nullptr;
  stop();
  _cfg.repo = cfg[T_repo] | GH_DEFAULT_REPO;
  _cfg.asset = cfg[T_asset] | GH_DEFAULT_ASSET;
  _cfg.interval = cfg[T_interval] | 24;
  _cfg.autoupd = cfg[T_autoupd];
  if (running) start();
}
