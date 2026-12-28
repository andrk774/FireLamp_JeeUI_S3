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

#if defined(LAMP_FEATURE_TELEGRAM) || defined(LAMP_FEATURE_GHUPDATE)

#include "https_client.hpp"
#include "WiFi.h"
#include <functional>
#include "Update.h"
#include "esp_ota_ops.h"
#ifdef FIRELAMP_PRO
#include "pro_progress.hpp"
#endif
#include <algorithm>
#include <cstring>
#include "ESP_SSLClient.h"
#include "log.h"

static constexpr const char* T_https = "https";

// Root CA certificates for the services used by the firmware,
// Tasmota's Arduino framework has no mbedTLS TLS layer, so BearSSL client with own trust anchors is used
static const char root_ca[] =
// Go Daddy Root Certificate Authority - G2 (api.telegram.org), valid till 2037
"-----BEGIN CERTIFICATE-----\n"
"MIIDxTCCAq2gAwIBAgIBADANBgkqhkiG9w0BAQsFADCBgzELMAkGA1UEBhMCVVMx\n"
"EDAOBgNVBAgTB0FyaXpvbmExEzARBgNVBAcTClNjb3R0c2RhbGUxGjAYBgNVBAoT\n"
"EUdvRGFkZHkuY29tLCBJbmMuMTEwLwYDVQQDEyhHbyBEYWRkeSBSb290IENlcnRp\n"
"ZmljYXRlIEF1dGhvcml0eSAtIEcyMB4XDTA5MDkwMTAwMDAwMFoXDTM3MTIzMTIz\n"
"NTk1OVowgYMxCzAJBgNVBAYTAlVTMRAwDgYDVQQIEwdBcml6b25hMRMwEQYDVQQH\n"
"EwpTY290dHNkYWxlMRowGAYDVQQKExFHb0RhZGR5LmNvbSwgSW5jLjExMC8GA1UE\n"
"AxMoR28gRGFkZHkgUm9vdCBDZXJ0aWZpY2F0ZSBBdXRob3JpdHkgLSBHMjCCASIw\n"
"DQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAL9xYgjx+lk09xvJGKP3gElY6SKD\n"
"E6bFIEMBO4Tx5oVJnyfq9oQbTqC023CYxzIBsQU+B07u9PpPL1kwIuerGVZr4oAH\n"
"/PMWdYA5UXvl+TW2dE6pjYIT5LY/qQOD+qK+ihVqf94Lw7YZFAXK6sOoBJQ7Rnwy\n"
"DfMAZiLIjWltNowRGLfTshxgtDj6AozO091GB94KPutdfMh8+7ArU6SSYmlRJQVh\n"
"GkSBjCypQ5Yj36w6gZoOKcUcqeldHraenjAKOc7xiID7S13MMuyFYkMlNAJWJwGR\n"
"tDtwKj9useiciAF9n9T521NtYJ2/LOdYq7hfRvzOxBsDPAnrSTFcaUaz4EcCAwEA\n"
"AaNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8EBAMCAQYwHQYDVR0OBBYE\n"
"FDqahQcQZyi27/a9BUFuIMGU2g/eMA0GCSqGSIb3DQEBCwUAA4IBAQCZ21151fmX\n"
"WWcDYfF+OwYxdS2hII5PZYe096acvNjpL9DbWu7PdIxztDhC2gV7+AJ1uP2lsdeu\n"
"9tfeE8tTEH6KRtGX+rcuKxGrkLAngPnon1rpN5+r5N9ss4UXnT3ZJE95kTXWXwTr\n"
"gIOrmgIttRD02JDHBHNA7XIloKmf7J6raBKZV8aPEjoJpL1E/QYVN8Gb5DKj7Tjo\n"
"2GTzLH4U/ALqn83/B2gX2yKQOC16jdFU8WnjXzPKej17CuPKf1855eJ1usV2GDPO\n"
"LPAvTK33sefOT6jEm0pUBsV/fdUID+Ic/n4XuKxe9tQWskMJDE32p2u0mYRlynqI\n"
"4uJEvlz36hz1\n"
"-----END CERTIFICATE-----\n"
// USERTrust ECC Certification Authority (api.github.com, github.com), valid till 2038
"-----BEGIN CERTIFICATE-----\n"
"MIICjzCCAhWgAwIBAgIQXIuZxVqUxdJxVt7NiYDMJjAKBggqhkjOPQQDAzCBiDEL\n"
"MAkGA1UEBhMCVVMxEzARBgNVBAgTCk5ldyBKZXJzZXkxFDASBgNVBAcTC0plcnNl\n"
"eSBDaXR5MR4wHAYDVQQKExVUaGUgVVNFUlRSVVNUIE5ldHdvcmsxLjAsBgNVBAMT\n"
"JVVTRVJUcnVzdCBFQ0MgQ2VydGlmaWNhdGlvbiBBdXRob3JpdHkwHhcNMTAwMjAx\n"
"MDAwMDAwWhcNMzgwMTE4MjM1OTU5WjCBiDELMAkGA1UEBhMCVVMxEzARBgNVBAgT\n"
"Ck5ldyBKZXJzZXkxFDASBgNVBAcTC0plcnNleSBDaXR5MR4wHAYDVQQKExVUaGUg\n"
"VVNFUlRSVVNUIE5ldHdvcmsxLjAsBgNVBAMTJVVTRVJUcnVzdCBFQ0MgQ2VydGlm\n"
"aWNhdGlvbiBBdXRob3JpdHkwdjAQBgcqhkjOPQIBBgUrgQQAIgNiAAQarFRaqflo\n"
"I+d61SRvU8Za2EurxtW20eZzca7dnNYMYf3boIkDuAUU7FfO7l0/4iGzzvfUinng\n"
"o4N+LZfQYcTxmdwlkWOrfzCjtHDix6EznPO/LlxTsV+zfTJ/ijTjeXmjQjBAMB0G\n"
"A1UdDgQWBBQ64QmG1M8ZwpZ2dEl23OA1xmNjmjAOBgNVHQ8BAf8EBAMCAQYwDwYD\n"
"VR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAwNoADBlAjA2Z6EWCNzklwBBHU6+4WMB\n"
"zzuqQhFkoJ2UOQIReVx7Hfpkue4WQrO/isIJxOzksU0CMQDpKmFHjFJKS04YcPbW\n"
"RNZu9YO6bVi9JNlWSOrvxKJGgYhqOkbRqZtNyWHa0V1Xahg=\n"
"-----END CERTIFICATE-----\n"
// ISRG Root X1 (release assets on *.githubusercontent.com), valid till 2035
"-----BEGIN CERTIFICATE-----\n"
"MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw\n"
"TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh\n"
"cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4\n"
"WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu\n"
"ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY\n"
"MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc\n"
"h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+\n"
"0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U\n"
"A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW\n"
"T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH\n"
"B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC\n"
"B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv\n"
"KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn\n"
"OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn\n"
"jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw\n"
"qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI\n"
"rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV\n"
"HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq\n"
"hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL\n"
"ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ\n"
"3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK\n"
"NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5\n"
"ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur\n"
"TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC\n"
"jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc\n"
"oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq\n"
"4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA\n"
"mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d\n"
"emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=\n"
"-----END CERTIFICATE-----\n"
;

namespace https {

#define HTTPS_TIMEOUT       15000
#define HTTPS_MAX_REDIRECTS 5

// response body consumer, returns false to abort reading
using body_cb_t = std::function<bool(const uint8_t* data, size_t len)>;

// read a line terminated with CRLF from client
static bool _readline(Client &c, std::string &line, const cancel_cb_t &cancel){
  line.clear();
  uint32_t t = millis();
  while (millis() - t < HTTPS_TIMEOUT){
    if (cancel && cancel()) return false;
    if (!c.available()){
      if (!c.connected()) return false;
      delay(2);
      continue;
    }
    char ch = c.read();
    if (ch == '\n') return true;
    if (ch != '\r') line += ch;
  }
  return false;
}

// read exactly 'len' bytes and pass it to callback
static bool _readbody(Client &c, size_t len, const body_cb_t &cb, const cancel_cb_t &cancel){
  uint8_t buff[512];
  uint32_t t = millis();
  while (len && millis() - t < HTTPS_TIMEOUT){
    if (cancel && cancel()) return false;
    int avail = c.available();
    if (!avail){
      if (!c.connected()) return false;
      delay(2);
      continue;
    }
    int r = c.read(buff, std::min<size_t>({ sizeof(buff), len, static_cast<size_t>(avail) }));
    if (r <= 0) continue;
    if (!cb(buff, r)) return false;
    len -= r;
    t = millis();
  }
  return !len;
}

/**
 * @brief perform HTTPS GET request following redirects
 * 
 * @param url - request url
 * @param on_size - callback with content length before body is read (-1 if unknown), returns false to abort
 * @param on_data - body consumer
 * @return int - http code or negative value on error
 */
static int _request(std::string url, const std::function<bool(int)> &on_size, const body_cb_t &on_data, const cancel_cb_t &cancel){
  WiFiClient basic;
  ESP_SSLClient ssl;
  ssl.setClient(&basic);
  ssl.setCACert(root_ca);
  ssl.setBufferSizes(16384, 1024);
  ssl.setTimeout(HTTPS_TIMEOUT);

  for (int redirects = 0; redirects <= HTTPS_MAX_REDIRECTS; ++redirects){
    if (cancel && cancel()) return CANCELLED;
    // split url into host and path
    if (url.rfind("https://", 0) != 0) return -1;
    std::string host = url.substr(8);
    std::string path("/");
    auto slash = host.find('/');
    if (slash != host.npos){
      path = host.substr(slash);
      host.resize(slash);
    }

    ssl.stop();
#ifdef FIRELAMP_PRO
    if(!WiFi.isConnected())return -10;
    if(time(nullptr)<1704067200)return -11;
    IPAddress resolved;
    if(!WiFi.hostByName(host.c_str(),resolved))return -12;
#endif
    if (!ssl.connect(host.c_str(), 443)){
      LOGW(T_https, println, "HTTPS connection failed");
      return -2;
    }
    if (cancel && cancel()) return CANCELLED;

    std::string req("GET ");
    req += path;
    req += " HTTP/1.1\r\nHost: ";
    req += host;
    req += "\r\nUser-Agent: FireLamp\r\nAccept: */*\r\nConnection: close\r\n\r\n";
    ssl.write(reinterpret_cast<const uint8_t*>(req.data()), req.length());

    // status line
    std::string line;
    if (!_readline(ssl, line, cancel)) return -3;
    int code{-3};
    std::sscanf(line.c_str(), "HTTP/%*s %d", &code);

    // headers
    int len{-1};
    bool chunked{false};
    std::string location;
    for (;;){
      if (!_readline(ssl, line, cancel)) return -3;
      if (line.empty()) break;
      auto colon = line.find(':');
      if (colon == line.npos) continue;
      std::string name = line.substr(0, colon);
      std::transform(name.begin(), name.end(), name.begin(), ::tolower);
      std::string value = line.substr(colon + 1);
      value.erase(0, value.find_first_not_of(' '));
      if (name == "content-length") len = std::atoi(value.c_str());
      else if (name == "transfer-encoding" && value.find("chunked") != value.npos) chunked = true;
      else if (name == "location") location = value;
    }

    if ((code == 301 || code == 302 || code == 303 || code == 307 || code == 308) && location.length()){
      url = location;
      continue;
    }

    if (code != 200){
      ssl.stop();
      return code;
    }

    if (!on_size(chunked ? -1 : len)){
      ssl.stop();
      return -4;
    }

    bool ok{true};
    if (chunked){
      for (;;){
        if (!_readline(ssl, line, cancel)){ ok = false; break; }
        size_t chunk = std::strtoul(line.c_str(), nullptr, 16);
        if (!chunk) break;
        if (!_readbody(ssl, chunk, on_data, cancel)){ ok = false; break; }
        if (!_readline(ssl, line, cancel)){ ok = false; break; }   // CRLF after chunk
      }
    } else if (len >= 0)
      ok = _readbody(ssl, len, on_data, cancel);
    else {
      // no length, read till connection is closed
      uint8_t buff[512];
      uint32_t t = millis();
      while ((ssl.connected() || ssl.available()) && millis() - t < HTTPS_TIMEOUT){
        if (cancel && cancel()){ ok = false; break; }
        int r = ssl.read(buff, sizeof(buff));
        if (r > 0){ if (!on_data(buff, r)) { ok = false; break; } t = millis(); }
        else delay(2);
      }
      if (ssl.connected() || ssl.available()) ok = false;
    }
    ssl.stop();
    return ok ? code : -5;
  }
  return -6;    // too many redirects
}

int get(const char* url, std::string &body, size_t max_len, const cancel_cb_t &cancel){
  body.clear();
  bool too_large{false};
  int code = _request(url,
    [&](int len){
      too_large = len >= 0 && static_cast<size_t>(len) > max_len;
      return !too_large;
    },
    [&](const uint8_t* data, size_t len){
      if (len > max_len - body.size()){
        too_large = true;
        return false;
      }
      body.append(reinterpret_cast<const char*>(data), len);
      return true;
    }, cancel);
  if (cancel && cancel()) code = CANCELLED;
  else if (too_large) code = RESPONSE_TOO_LARGE;
  if (code != 200){
    body.clear();
    LOGW(T_https, printf, "request failed: %d\n", code);
  }
  return code;
}

int ota(const char* url, std::string &error, const cancel_cb_t &cancel){
  UpdateClass upd;
#ifdef FIRELAMP_PRO
  firelamp::DownloadIndicator indicator;
  size_t received=0;
#endif
  bool begun{false};
  const auto *slot = esp_ota_get_next_update_partition(nullptr);
  if (!slot){ error = "no inactive OTA partition"; return -1; }
  // ESP-IDF image header: magic at 0, little-endian chip ID at 12.
  uint8_t header[24]{};
  size_t have=0, expected=0;
  int code = _request(url,
    [&](int len){
      if (len < static_cast<int>(sizeof header)){ error = "invalid firmware size"; return false; }
      expected=static_cast<size_t>(len);
      if (expected > slot->size){ error="firmware exceeds OTA slot"; return false; }
      return true;
    },
    [&](const uint8_t* data, size_t len){
#ifdef FIRELAMP_PRO
      received+=len;
      indicator.show(received,expected);
#endif
      if (!begun){
        size_t count=std::min(len,sizeof(header)-have);
        memcpy(header+have,data,count);
        have+=count;
        data+=count;
        len-=count;
        if (have<sizeof header) return true;
        if (header[0]!=0xe9 || (header[12] | (header[13]<<8)) != CONFIG_IDF_FIRMWARE_CHIP_ID){
          error="wrong chip or bad image header";
          return false;
        }
        begun=upd.begin(expected,U_FLASH);
        if (!begun){error=upd.errorString();return false;}
        if (upd.write(header,have)!=have){error="header write failed";return false;}
      }
      if (!len || upd.write(const_cast<uint8_t*>(data), len) == len) return true;
      error = std::string("flash write failed: ") + upd.errorString();
      return false;
    }, cancel);
  if (cancel && cancel()) code = CANCELLED;

  if (code != 200){
    if (error.empty()) error = "download failed, code: " + std::to_string(code);
    if (begun) upd.abort();
    return code;
  }
#ifdef FIRELAMP_PRO
  firelamp::phase=firelamp::Phase::verify;
#endif
  if (!begun || !upd.end(false)){
    error = std::string("firmware validation failed: ") + upd.errorString();
    return -1;
  }
#ifdef FIRELAMP_PRO
  firelamp::phase=firelamp::Phase::reboot;
#endif
  return 200;
}

std::string urlencode(const char* s){
  static constexpr const char* hex = "0123456789ABCDEF";
  std::string out;
  for (; s && *s; ++s){
    unsigned char c = *s;
    if (isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~')
      out += c;
    else {
      out += '%';
      out += hex[c >> 4];
      out += hex[c & 0xf];
    }
  }
  return out;
}

}   // namespace https

#endif  // defined(LAMP_FEATURE_TELEGRAM) || defined(LAMP_FEATURE_GHUPDATE)
