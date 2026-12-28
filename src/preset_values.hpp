#pragma once
#include <ArduinoJson.h>

// A reordered, incomplete or newer JSON object must not shift the next control.
template<class Controls> void applyPresetValues(Controls &controls, JsonObjectConst values) {
    for(auto &control:controls){
        JsonVariantConst v=values[control.getName()];
        if(v.is<int32_t>())control.setVal(v.as<int32_t>());
        else if(v.is<bool>())control.setVal(v.as<bool>() ? 1 : 0);
    }
}
