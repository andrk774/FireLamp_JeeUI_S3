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

#define AUDIO_DATA_TIMEOUT  500     // data older than this is considered stale, ms

namespace audio {

static AudioData _data;

AudioData get(){ return _data; }

bool active(){ return _data.timestamp && millis() - _data.timestamp < AUDIO_DATA_TIMEOUT; }

void set(const AudioData &d){ _data = d; }

}   // namespace audio
