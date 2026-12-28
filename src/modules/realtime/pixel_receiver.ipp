// FireLamp_JeeUI, GPL-3.0-or-later. See realtime.cpp for authors and license.
#pragma once
void RealtimeReceiver::_put_pixels(size_t pixel_offset, const uint8_t* data, size_t len){
  std::lock_guard<std::mutex> lock(_bmtx);
  // Unrelated universes and incomplete RGB values must not activate the overlay or power.
  if (pixel_offset >= _buff.size() || len < 3) return;
  for (size_t i = 0; i + 2 < len && pixel_offset < _buff.size(); i += 3, ++pixel_offset)
    _buff[pixel_offset] = CRGB(data[i], data[i+1], data[i+2]);

  _last_pkt = millis();
  last_data = _last_pkt;

  // wake up the lamp if stream arrives while it is off
  if (_cfg.autopwr && !myLamp.getPwr() && millis() - _last_pwr_req > PWR_REQ_INTERVAL){
    _last_pwr_req = millis();
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwron));
  }
}
