#pragma once
#include "radio_fw.hpp"
#include "radio_logic.hpp"
namespace radio_fw {
inline std::atomic<uint32_t> generation{0}, mix{0};
inline std::atomic<bool> prebufferOnly{false};
void info(uint32_t ticket,const char* station,const char* title,bool ready);
void run(const char* url,uint32_t gpio,uint32_t ticket,char (&error)[192],bool catalogOnly);
}
