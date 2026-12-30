#pragma once
#include <cstring>
#include <string>
#include <vector>
#include <map>
#include <algorithm>
struct File {
  std::vector<uint8_t>* data=nullptr;
  size_t position=0;
  explicit operator bool()const{return data!=nullptr;}
  bool seek(size_t n){position=n;return data&&position<=data->size();}
  size_t size()const{return data?data->size():0;}
  size_t read(uint8_t* out,size_t n){
    if(!data||position>=size())return 0;
    n=std::min(n,size()-position);
    std::memcpy(out,data->data()+position,n);
    position+=n;return n;
  }
  void close(){data=nullptr;}
};
struct {
  std::map<std::string,std::vector<uint8_t>> files;
  File open(const char* name,const char*){
    auto it=files.find(name);
    return File{it==files.end()?nullptr:&it->second};
  }
} LittleFS;
