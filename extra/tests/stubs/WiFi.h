#pragma once
#include <algorithm>
#include <cctype>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

namespace mock {
inline std::string response;
inline size_t pos = 0;
inline uint32_t now = 0;
inline bool stall = false;
inline unsigned connects = 0;
}
inline uint32_t millis() { return mock::now; }
inline void delay(unsigned ms) { mock::now += ms; }
class Client {
public:
  int available() { return mock::response.size() - mock::pos; }
  bool connected() { return available() || mock::stall; }
  int read() { return available() ? static_cast<unsigned char>(mock::response[mock::pos++]) : -1; }
  int read(uint8_t* out, size_t n) {
    n = std::min(n, mock::response.size() - mock::pos);
    std::memcpy(out, mock::response.data() + mock::pos, n);
    mock::pos += n;
    return n;
  }
};
class WiFiClient : public Client {};
