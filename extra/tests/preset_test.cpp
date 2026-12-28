#include "../../src/preset_values.hpp"
#include <array>
#include <cassert>
#include <cstdio>
struct Key {
    const char* name;
    int v;
    const char* getName()const{return name;}
    void setVal(int x){v=x;}
};
int main(){
    JsonDocument doc;
    assert(!deserializeJson(doc,R"({"color":7,"wrong":30,"bad":"not a number","speed":10,"on":true})"));
    Key controls[]={{"speed",1},{"missing",5},{"bad",4},{"color",1},{"on",0}};
    applyPresetValues(controls,doc.as<JsonObjectConst>());
    assert(controls[0].v==10&&controls[1].v==5&&controls[2].v==4&&controls[3].v==7&&controls[4].v==1);
    puts("Named controls, unknown/missing values and order OK");
}
