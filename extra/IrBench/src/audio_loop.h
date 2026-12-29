#pragma once
#include <stdint.h>
namespace local_audio {
bool start(bool audible);
bool stop();
bool healthy();
uint32_t bytes();
}
