#include "mini_server.hpp"
#include <cassert>
#include <cstdio>

int main() {
    MiniServer server;
    auto send = [&](RawStatus status, const std::string& data = "") {
        server.chunk = {status, data.data(), data.size(),
                        status == RAW_START ? 0 : server.chunk.totalSize + data.size()};
        server.capture();
    };
    const std::string head = "ssid=My+Net&pass=123", tail = "%2645678";
    server.expected = head.size() + tail.size();
    send(RAW_START);
    send(RAW_WRITE, head);
    send(RAW_WRITE, tail);
    send(RAW_END);
    assert(server.parsed == head + tail);

    send(RAW_START);
    send(RAW_WRITE, head);
    send(RAW_END);
    assert(server.parsed.empty()); // truncated

    send(RAW_START);
    send(RAW_WRITE, head);
    send(RAW_ABORTED);
    server.expected = 8;
    send(RAW_START);
    send(RAW_WRITE, "count=12");
    send(RAW_END);
    assert(server.parsed == "count=12"); // no field from the previous request

    server.expected = 1025;
    send(RAW_START);
    send(RAW_WRITE, std::string(1024, 'a'));
    send(RAW_WRITE, "x");
    send(RAW_END);
    assert(server.parsed.empty());

    server.expected = 0;
    send(RAW_START);
    send(RAW_END);
    assert(server.parsed.empty());
    std::puts("Mini HTTP form body, fragments, truncation, cancellation and size limit OK");
}
