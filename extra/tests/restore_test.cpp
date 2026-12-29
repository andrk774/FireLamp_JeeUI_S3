#include "../../src/restore_plan.hpp"
#include <cassert>
#include <map>
#include <iostream>
using namespace restore_plan;

struct MemoryFS {
  std::map<std::string,std::string> files;
  std::string failWrite, failRename;
  bool exists(const char* path){ return files.count(path); }
  bool remove(const char* path){return files.erase(path);}
  bool rename(const char* a,const char* b){
    if (failRename==a || !exists(a) || exists(b)) return false;
    files[b]=files[a]; files.erase(a); return true;
  }
  struct File {
    std::string *out;
    explicit operator bool() const {return out;}
    size_t write(const uint8_t* data,size_t n){out->assign((const char*)data,n);return n;}
    size_t size(){return out->size();}
    void close(){}
  };
  File open(const char* path,const char* mode){
    if (failWrite==path || (*mode=='r' && !exists(path))) return {nullptr};
    return {&files[path]};
  }
};
int main(){
  assert(!allowed("/eff/controls.json",false));
  assert(!allowed("/eff/../net.json",true));
  assert(!allowed("/net.json",true));
  assert(!allowed("/eff/a/b.json",true));
  assert(allowed("/eff/fireveil.json",true));
  JsonDocument doc;
  doc["/a.json"]="{}"; doc["/b.json"]="[]";
  for(int n=0;n<4;n++){
    MemoryFS fs;
    fs.files["/a.json"]="original";
    auto before=fs.files;
    std::vector<Entry> jobs;
    assert(stagingBytes(jobs)==0);
    assert(parse(doc.as<JsonObjectConst>(),false,jobs));
    assert(stagingBytes(jobs)==12288);
    if(n==0) fs.failWrite="/b.json.stage";
    if(n==1) fs.failRename="/b.json.stage";
    bool called=false;
    auto result=restore_plan::apply(fs,jobs,[&](){called=true;return n!=2;});
    assert(called==(n>=2));
    if(n!=3) assert(result && fs.files==before);
    else assert(!result && fs.files.size()==2 && fs.files["/a.json"]=="{}");
  }
  doc["/a.json"]=std::string(4095,' ')+"{}";
  std::vector<Entry> large;
  assert(parse(doc.as<JsonObjectConst>(),false,large));
  assert(stagingBytes(large)==20480);
  doc["/a.json"]="not json";
  std::vector<Entry> invalid;
  assert(!parse(doc.as<JsonObjectConst>(),false,invalid));
  std::cout<<"Restore: invalid input, staging, rename, commit failure and success OK\n";
}
