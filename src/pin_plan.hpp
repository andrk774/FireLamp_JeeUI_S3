#pragma once
#include "gpio_check.hpp"
#include "radio_fw.hpp"
#include "driver/gpio.h"
#include "components.hpp"
#ifdef FIRELAMP_PRO
#include "embuifs.hpp"
#include "gear_logic.hpp"
#endif

// Validate the proposed display, active IR receiver and I2S roles together.
// Never instantiate a disabled module just to inspect pins.
inline bool check_pins(Interface *ui, JsonVariantConst screen,
                       const char *changing=nullptr, JsonVariantConst proposed={}){
  JsonDocument mic,ir;
  const char *owners[SOC_GPIO_PIN_COUNT]{};
  String errors;
  auto check=[&](int pin, const char *role, bool output){
    if (pin==-1) return;
    const char *problem=nullptr;
    if (!gpio_usable(pin) || (output && !GPIO_IS_VALID_OUTPUT_GPIO(pin)))
      problem="недоступен";
    else if (owners[pin]) problem=owners[pin];
    else owners[pin]=role;
    if (problem){
      errors+="GPIO ";errors+=pin;errors+=" · ";errors+=role;errors+=" / ";errors+=problem;errors+="<br>";
    }
  };
  if (screen[T_display_type] == static_cast<int>(engine_t::hub75)){
    for (auto key:{T_R1,T_G1,T_B1,T_R2,T_G2,T_B2,T_A,T_B,T_C,T_D,T_E,T_LAT,T_OE,T_CLK})
      check(screen[T_hub75][key] | -1,key,true);
  } else check(screen[T_ws2812][T_mx_gpio] | -1,"WS2812",true);
  auto config=[&](const char *name,JsonDocument &doc)->JsonVariantConst {
    if (changing && !strcmp(name,changing)) return proposed;
    if (auto mod=zookeeper.getModulePtr(name)) mod->getConfig(doc.to<JsonObject>());
    return doc.as<JsonVariantConst>();
  };
#ifdef LAMP_FEATURE_MIC
  auto audioPins=config(T_mic,mic);
  check(audioPins["sck"] | -1,"I2S BCLK",true);
  check(audioPins["ws"] | -1,"I2S WS",true);
  check(audioPins["sd"] | -1,"I2S SD",false);
#endif
  check(config(T_irremote,ir)[T_gpio] | -1,"IR",false);
#ifdef FIRELAMP_PRO
  if(gear::childLocked)return false;
  if(screen[T_tm1637][T_enabled]){
    check(screen[T_tm1637][T_CLK] | -1,"TM1637 CLK",true);
    check(screen[T_tm1637]["data"] | -1,"TM1637 DIO",true);
  }
  JsonDocument peripherals;
  auto read=[&](const char *file){
    if(changing && !strcmp(file,changing))return peripherals.set(proposed);
    return !embuifs::deserializeFile(peripherals,file);
  };
  if(read(TCONST_fcfg_gpio)){
    check(peripherals[T_fet][T_gpio] | -1,"MOSFET",true);
    check(peripherals[T_i2c0][T_sda] | -1,"I2C SDA",true);
    check(peripherals[T_i2c0][T_scl] | -1,"I2C SCL",true);
  }
  peripherals.clear();
  if(read(T_benc_cfg)){
    if(peripherals[T_btn_cfg][T_enabled])check(peripherals[T_btn_cfg][T_gpio] | -1,"Button",false);
    if(peripherals[T_encoder][T_Active]){
      check(peripherals[T_encoder][T_A] | -1,"Encoder A",false);
      check(peripherals[T_encoder][T_B] | -1,"Encoder B",false);
    }
  }
  peripherals.clear();
  if(read(T_dfplayer_cfg) && peripherals[T_device][T_enabled]){
    check(peripherals[T_device][T_rx] | -1,"DFPlayer RX",false);
    check(peripherals[T_device][T_tx] | -1,"DFPlayer TX",true);
  }
#endif
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
  if(changing && !strcmp(changing,"radio.i2s")){
    check(proposed["bclk"] | -1,"Radio BCLK",true);
    check(proposed["lrck"] | -1,"Radio LRC",true);
    check(proposed["dout"] | -1,"Radio DIN",true);
  } else {
    auto packed=radio_fw::pins.load();
    check(radio_fw::pin(packed,0),"Radio BCLK",true);
    check(radio_fw::pin(packed,1),"Radio LRC",true);
    check(radio_fw::pin(packed,2),"Radio DIN",true);
  }
#endif
  if (!errors.length()) return true;
  if (ui){
    ui->json_frame_interface();
    ui->json_section_main("gpio_conflict","Настройки не сохранены");
    ui->comment(errors);
    ui->button(button_t::generic,A_sys_page_settings,"Настройки",P_GREEN);
    ui->json_frame_flush();
  }
  return false;
}

#ifdef FIRELAMP_PRO
inline bool check_peripheral(Interface *ui,const char *path,JsonVariantConst proposal){
  JsonDocument screen;
  if(embuifs::deserializeFile(screen,TCONST_fcfg_display))screen.clear();
  return check_pins(ui,screen.as<JsonVariantConst>(),path,proposal);
}
#endif
