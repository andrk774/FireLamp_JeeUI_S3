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
#include <string>
#include <functional>

namespace https {

using cancel_cb_t = std::function<bool()>;
constexpr int RESPONSE_TOO_LARGE = -7;
constexpr int CANCELLED = -8;

/**
 * @brief blocking HTTPS GET request with server certificate validation against built-in root CAs
 * (api.telegram.org, api.github.com and GitHub release assets are supported)
 * @note must NOT be called from async_tcp/event loop/scheduler contexts, it could block for several seconds
 *
 * @param url - request url
 * @param body - response body
 * @param max_len - maximum response length to accept
 * @param cancel - optional cancellation check; cancellation is cooperative between network operations
 * @note on error body is cleared; exceeding max_len returns RESPONSE_TOO_LARGE
 * @return int - http status code or negative value on connection error
 */
int get(const char* url, std::string &body, size_t max_len = 16384, const cancel_cb_t &cancel = {});

/**
 * @brief download firmware via HTTPS and flash it into the next OTA partition
 * @note blocking call, could take minutes, must be called from a dedicated task
 * 
 * @param url - firmware binary url
 * @param error - error description on failure
 * @return int - 200 on success, http code or negative value on error
 */
int ota(const char* url, std::string &error, const cancel_cb_t &cancel = {});

// url-encode a string
std::string urlencode(const char* s);

}   // namespace https
