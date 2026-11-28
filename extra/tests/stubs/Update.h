#pragma once
#include <cstddef>
#include <cstdint>
constexpr int U_FLASH = 0;
namespace mock {
inline bool begun = false, aborted = false, committed = false;
inline size_t written = 0;
}
class UpdateClass {
public:
  bool begin(size_t, int) { mock::begun = true; return true; }
  size_t write(uint8_t*, size_t n) { mock::written += n; return n; }
  void abort() { mock::aborted = true; }
  bool end(bool) { mock::committed = true; return true; }
  const char* errorString() { return "mock error"; }
};
