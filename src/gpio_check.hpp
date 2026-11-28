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
#include "soc/soc_caps.h"
#include "esp_private/esp_gpio_reserve.h"

/**
 * @brief check if gpio from user config could be used for peripherals
 * pin must exist on this chip and must not be taken by SPI flash/PSRAM (i.e. GPIO35-37 on S3 with octal PSRAM),
 * reconfiguring such a pin hangs the chip, and since config is persistent it would end up in a boot loop
 */
inline bool gpio_usable(int gpio){
  if (gpio < 0 || gpio >= SOC_GPIO_PIN_COUNT || !(SOC_GPIO_VALID_GPIO_MASK & (1ULL << gpio)))
    return false;
  return !esp_gpio_is_reserved(1ULL << gpio);
}
