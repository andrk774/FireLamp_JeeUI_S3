#pragma once

#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
#include <cstddef>
#include <cstdint>
#include <memory>

namespace radio_net {

// Single owner on a dedicated task. Cancellation is checked cooperatively.
class Stream {
public:
    Stream();
    ~Stream();
    Stream(const Stream&) = delete;
    Stream& operator=(const Stream&) = delete;

    bool open(const char* url, bool (*cancelled)(), bool catalogOnly=false);
    // Compressed audio only. 0 means wait, -1 is EOF, cancellation or a failure.
    int read(uint8_t* data, size_t cap);
    const char* title() const;
    const char* station() const;
    const char* error() const;
    const char* mime() const;
    void close();

private:
    struct State;
    std::unique_ptr<State> state;
    const char* failure = "";
};

}
#endif
