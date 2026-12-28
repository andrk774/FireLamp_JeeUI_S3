#pragma once
#include <cstdlib>
constexpr int MALLOC_CAP_SPIRAM=1,MALLOC_CAP_8BIT=2;
inline void* heap_caps_calloc(size_t n,size_t s,int){return std::calloc(n,s);}
inline void heap_caps_free(void* p){std::free(p);}
