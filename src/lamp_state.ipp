// FireLamp_JeeUI, GPL-3.0-or-later. See lamp.cpp for authors and license.
#pragma once
void Lamp::setBrightness(uint8_t tgtbrt, fade_t fade, bool bypass){
    LOGD(T_lamp, printf, "setBrightness(%u,%u,%u)\n", tgtbrt, static_cast<uint8_t>(fade), bypass);
    // if bypass flag is given, than this is a low level request with unscaled brightness that should not be saved or published anywhere
    if (bypass)
      return _brightness(tgtbrt, true);

    // Keep the requested brightness for the next power-on without lighting the display.
    tgtbrt = std::min(tgtbrt, _brightnessScale);
    globalBrightness = tgtbrt;
    _save_state_deferred();
    if (!getPwr()){
      unsigned b = tgtbrt;
      EVT_POST_DATA(LAMP_CHANGE_EVENTS, e2int(evt::lamp_t::brightness), &b, sizeof(b));
      return;
    }

    if ( fade == fade_t::on || ( (fade == fade_t::preset) && opts.flag.fadeEffects) ) {
      // fader will publish event once it will finish brightness scaling
      LEDFader::getInstance()->fadelight(tgtbrt);
    } else {
      LOGV(T_lamp, println, "skip fade");
      _brightness(tgtbrt);
      unsigned b = tgtbrt;
      EVT_POST_DATA(LAMP_CHANGE_EVENTS, e2int(evt::lamp_t::brightness), &b, sizeof(unsigned));
    }

}

uint32_t Lamp::getSleepTimer() const {
  if (!_sleepTask || !_sleepDeadline) return 0;
  int32_t left = static_cast<int32_t>(_sleepDeadline - millis());
  return left > 0 ? (left + 59999) / 60000 : 0;
}
