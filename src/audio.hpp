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
#include <array>
#include <cstdint>

namespace audio {

static constexpr size_t BANDS = 16;

/**
 * @brief sound analysis data shared between audio source (microphone) and sound reactive effects
 */
struct AudioData {
  uint32_t timestamp{0};                // millis() of the last update, 0 - no data was ever received
  uint32_t missed{0}, clipped{0};
  uint8_t peak{0};
  uint8_t volume{0};                    // smoothed volume level 0-255
  bool beat{false};                     // a beat (volume peak) has been detected in the last frame
  std::array<uint8_t, BANDS> bands{};   // spectrum bands levels 0-255, from low to high frequencies
};

/**
 * @brief get a copy of the latest audio data
 * @note data is updated from audio source task, a copy could be slightly inconsistent, it's fine for visual effects
 */
AudioData get();

/**
 * @brief check if audio data is fresh, i.e. microphone is active
 */
bool active();

/**
 * @brief update audio data, called by audio source
 */
void set(const AudioData &d);

}   // namespace audio
