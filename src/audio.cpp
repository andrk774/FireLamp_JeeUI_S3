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

#include "audio.hpp"
#include "Arduino.h"
#include <mutex>
#ifdef FIRELAMP_PRO
#include "gear_logic.hpp"
#endif

#define AUDIO_DATA_TIMEOUT  500     // data older than this is considered stale, ms

namespace audio {

static AudioData _data;
static std::mutex guard;

AudioData get(){
#ifdef FIRELAMP_PRO
  gear::audioAt=millis();
  if(gear::cfg[gear::micMute])return {};
#endif
  std::lock_guard<std::mutex> lock(guard);
  AudioData d=_data;
  uint32_t age=millis()-d.timestamp;
  if(age>100){
    unsigned gain=age>=AUDIO_DATA_TIMEOUT?0:AUDIO_DATA_TIMEOUT-age;
    d.beat=false;
    d.volume=d.volume*gain/(AUDIO_DATA_TIMEOUT-100);
    for(auto &band:d.bands)band=band*gain/(AUDIO_DATA_TIMEOUT-100);
  }
  return d;
}

bool active(){
#ifdef FIRELAMP_PRO
  gear::audioAt=millis();
  if(gear::cfg[gear::micMute])return false;
#endif
  std::lock_guard<std::mutex> lock(guard); return _data.timestamp && millis() - _data.timestamp < AUDIO_DATA_TIMEOUT; }

void set(const AudioData &d){ std::lock_guard<std::mutex> lock(guard); _data = d; }

}   // namespace audio
