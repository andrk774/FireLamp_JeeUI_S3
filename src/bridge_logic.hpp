#pragma once
#include <cstdint>
#include <string_view>
#include <string>
#include <vector>

namespace bridge {
inline int rescale(int value, int from, int to) {
  if (value <= 0 || from <= 0 || to <= 0) return 0;
  return value >= from ? to : (value * to + from/2) / from;
}
inline bool number(std::string_view arg, int max, int &result){
  if (arg.empty() || arg.size()>9) return false;
  int value=0;
  for(char c:arg){
    if (c<'0'||c>'9') return false;
    value=value*10+(c-'0');
  }
  if(value>max) return false;
  result=value;
  return true;
}
// Ignore malformed entries entirely. Never turn a fragment of an ID into another grant.
inline std::vector<int64_t> ids(std::string_view list){
  std::vector<int64_t> out;
  while(!list.empty()){
    auto i=list.find(',');
    auto part=list.substr(0,i);
    list=i==list.npos ? std::string_view{} : list.substr(i+1);
    while(!part.empty()&&part.front()==' ') part.remove_prefix(1);
    while(!part.empty()&&part.back()==' ') part.remove_suffix(1);
    bool neg=!part.empty()&&part.front()=='-';
    if(neg) part.remove_prefix(1);
    if(part.empty()||part.size()>18) continue;
    int64_t id=0;
    for(char c:part) {
      if(c<'0'||c>'9'){id=0;break;}
      id=id*10+(c-'0');
    }
    if(id) out.push_back(neg?-id:id);
  }
  return out;
}
inline bool contains(const std::vector<int64_t>& ids, int64_t id){
  for(auto i:ids) if(i==id)return true;
  return false;
}
inline bool allowed(int64_t chat,int64_t from,const std::vector<int64_t>& control,
                    const std::vector<int64_t>& read,const std::vector<int64_t>& members,
                    std::string_view cmd,bool query){
  if(chat<0 && (from<=0 || !contains(members,from))) return false;
  if(contains(control,chat)) return true;
  return contains(read,chat) && (cmd=="/status"||cmd=="/effects"||cmd=="/sensors"||
      cmd=="/help"||(cmd=="/sleep"&&query));
}
inline uint32_t registerBoot(uint32_t previous){
  if((previous&0xffff0000u)!=0xb0010000u)return 0xb0010001u;
  return previous==0xb001ffffu?previous:previous+1;
}
inline uint32_t mix(uint32_t h, uint32_t n){return (h^n)*16777619u;}
}
