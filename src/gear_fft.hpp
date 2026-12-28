#pragma once
#include <algorithm>
#include <vector>
#include <complex>
#include <cmath>
namespace gear_fft {
constexpr float pi=3.14159265358979323846f;
inline float hann(size_t i,size_t size){
  return .5f-.5f*cosf(2*pi*i/(size-1));
}
inline unsigned samples(unsigned requested){return requested==256||requested==1024?requested:512;}
inline size_t edge(unsigned band,unsigned size){
  size_t first=size/256;
  return std::max<size_t>(band+first, first*powf(100.f,band/16.f));
}
inline uint8_t smooth(uint8_t prev,uint8_t target,unsigned up,unsigned down){
  int d=int(target)-prev;
  if(!d)return target;
  int step=(std::abs(d)*int(d>0?up:down)+99)/100;
  return d>0?prev+step:prev-step;
}
using cplx = std::complex<float>;

// in-place iterative radix-2 FFT
inline void fft(std::vector<cplx> &a){
  const size_t n = a.size();
  for (size_t i = 1, j = 0; i < n; ++i){
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) std::swap(a[i], a[j]);
  }
  for (size_t len = 2; len <= n; len <<= 1){
    float ang = -2 * pi / len;
    cplx wlen(cosf(ang), sinf(ang));
    for (size_t i = 0; i < n; i += len){
      cplx w(1);
      for (size_t j = 0; j < len / 2; ++j){
        cplx u = a[i+j], v = a[i+j+len/2] * w;
        a[i+j] = u + v;
        a[i+j+len/2] = u - v;
        w *= wlen;
      }
    }
  }
}

}
