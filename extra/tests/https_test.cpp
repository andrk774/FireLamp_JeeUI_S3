#include <cassert>
#include <iostream>
#include "WiFi.h"
#include "Update.h"
#include "https_client.hpp"

static void response(std::string data, bool stall = false) {
  mock::response = std::move(data);
  mock::pos = mock::now = mock::connects = mock::written = 0;
  mock::stall = stall;
  mock::begun = mock::aborted = mock::committed = false;
}

int main() {
  std::string body = "old response", error;
  const char* url = "https://test.invalid/data";
  response("HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\ntest");
  assert(https::get(url, body, 4) == 200 && body == "test");

  response("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\n12345");
  assert(https::get(url, body, 4) == https::RESPONSE_TOO_LARGE && body.empty());
  assert(mock::pos < mock::response.size()); // reject before buffering the body

  response("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nab\r\n2\r\ncd\r\n0\r\n\r\n");
  assert(https::get(url, body, 4) == 200 && body == "abcd");
  response("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n");
  assert(https::get(url, body, 4) == https::RESPONSE_TOO_LARGE && body.empty());

  response("HTTP/1.1 200 OK\r\n\r\nabcde");
  assert(https::get(url, body, 4) == https::RESPONSE_TOO_LARGE && body.empty());
  response("HTTP/1.1 200 OK\r\n\r\nabc");
  assert(https::get(url, body, 4) == 200 && body == "abc");
  response("HTTP/1.1 200 OK\r\n\r\nabc", true);
  assert(https::get(url, body, 4) < 0 && body.empty()); // timeout is not EOF

  response("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nabc");
  assert(https::get(url, body, 5) < 0 && body.empty());
  response("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n");
  assert(https::get(url, body) < 0); // incomplete headers

  response("");
  assert(https::get(url, body, 4, [] { return true; }) == https::CANCELLED);
  assert(mock::connects == 0);
  response("HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\n", true);
  assert(https::get(url, body, 4, [] { return millis() >= 10; }) == https::CANCELLED);
  assert(body.empty() && mock::now < 15000);

  response("HTTP/1.1 200 OK\r\nContent-Length: 32\r\n\r\n", true);
  assert(https::ota(url, error, [] { return millis() >= 10; }) == https::CANCELLED);
  assert(!mock::begun && !mock::committed);
  std::string image(32,'\0');
  image[0]=char(0xe9);
  auto payload=[&](){return "HTTP/1.1 200 OK\r\nContent-Length: 32\r\n\r\n"+image;};
  response(payload());
  assert(https::ota(url,error)!=200 && !mock::begun); // ESP32 on S3
  image[12]=9;
  response("HTTP/1.1 200 OK\r\nContent-Length: 8192\r\n\r\n");
  assert(https::ota(url,error)!=200 && !mock::begun);
  response(payload().substr(0,payload().size()-1));
  assert(https::ota(url,error)!=200 && mock::aborted && !mock::committed);
  response(payload());
  error.clear();
  assert(https::ota(url, error) == 200 && mock::committed && mock::written == image.size());
  std::cout << "HTTPS: 16 scenarios passed\n";
}
