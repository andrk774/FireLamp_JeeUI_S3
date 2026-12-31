#pragma once

#if defined(ESP8266)
#include <ESP8266WebServer.h>
using MiniServer = ESP8266WebServer;
#else
#include <WebServer.h>

// Arduino-ESP32 combines URL and form arguments and drops the original body.
// Use its raw handler for /config and parse only a complete, bounded POST body.
// Query parameters must never be accepted as network credentials.
class MiniServer : public WebServer {
    String body;
public:
    using WebServer::WebServer;
    void capture() {
        if (!hasRaw()) return;
        auto& chunk = raw();
        if (chunk.status == RAW_START || chunk.status == RAW_ABORTED) body = "";
        if (chunk.status == RAW_WRITE && chunk.totalSize <= 1024)
            body.concat(reinterpret_cast<const char*>(chunk.buf), chunk.currentSize);
        if (chunk.status == RAW_END) {
            if (chunk.totalSize != body.length() || int(chunk.totalSize) != clientContentLength()) body = "";
            _parseArguments(body);
            body = "";
        }
    }
};
#endif
