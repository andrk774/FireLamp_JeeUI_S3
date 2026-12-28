#pragma once
#include <cstddef>
constexpr int MALLOC_CAP_8BIT=1;
inline size_t heap_caps_get_largest_free_block(int) {return 65536;}
inline size_t heap_caps_get_free_size(int) {return 131072;}
