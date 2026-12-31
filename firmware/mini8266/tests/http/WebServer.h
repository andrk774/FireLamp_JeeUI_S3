#pragma once
// Minimal Arduino-ESP32 adapter for exercising the firmware's raw body callback.
#include <string>

struct String : std::string {
    using std::string::operator=;
    void concat(const char* bytes, size_t size) { append(bytes, size); }
};

enum RawStatus { RAW_START, RAW_WRITE, RAW_END, RAW_ABORTED };
struct Chunk {
    RawStatus status;
    const char* buf;
    size_t currentSize, totalSize;
};

class WebServer {
public:
    Chunk chunk{};
    bool active = true;
    int expected = 0;
    std::string parsed;
    bool hasRaw() const { return active; }
    Chunk& raw() { return chunk; }
    int clientContentLength() const { return expected; }
protected:
    void _parseArguments(const String& data) { parsed = data; }
};
