#pragma once
#include "WiFi.h"
class ESP_SSLClient : public Client {
public:
  void setClient(Client*) {}
  void setCACert(const char*) {}
  void setBufferSizes(int, int) {}
  void setTimeout(int) {}
  void stop() {}
  bool connect(const char*, int) { ++mock::connects; return true; }
  size_t write(const uint8_t*, size_t n) { return n; }
};
