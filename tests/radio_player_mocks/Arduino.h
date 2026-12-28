#pragma once
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <functional>

// Deterministic 1 ms ticks. No wall clock waits or threads in the host fixture.
namespace fake {
inline uint32_t now=0;
inline std::function<void()> onDelay;
}
inline uint32_t millis(){return fake::now;}
inline void vTaskDelay(uint32_t ticks){fake::now+=ticks;if(fake::onDelay)fake::onDelay();}
inline void vTaskDelete(void*){}
constexpr int pdPASS=1;
inline int xTaskCreatePinnedToCore(void(*)(void*),const char*,int,void*,int,void*,int){return 0;}
