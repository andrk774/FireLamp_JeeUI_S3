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
#include "EmbUI.h"

/**
 * @brief register EmbUI actions and http handlers for additional pages:
 * diagnostics, effects list editor, backup/restore
 */
void extra_ui_register();

/**
 * @brief add buttons leading to additional pages to the settings page
 */
void extra_ui_settings_buttons(Interface *interf);
