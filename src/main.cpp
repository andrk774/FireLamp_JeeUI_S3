/*
Copyright © 2023-2024 Emil Muratov (Vortigont)
Copyright © 2020 Dmytro Korniienko (kDn)

    This file is part of FireLamp_JeeUI.

    FireLamp_JeeUI is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    FireLamp_JeeUI is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with FireLamp_JeeUI.  If not, see <https://www.gnu.org/licenses/>.

  (Этот файл — часть FireLamp_JeeUI.

   FireLamp_JeeUI - свободная программа: вы можете перераспространять ее и/или
   изменять ее на условиях Стандартной общественной лицензии GNU в том виде,
   в каком она была опубликована Фондом свободного программного обеспечения;
   либо версии 3 лицензии, либо (по вашему выбору) любой более поздней
   версии.

   FireLamp_JeeUI распространяется в надежде, что она будет полезной,
   но БЕЗО ВСЯКИХ ГАРАНТИЙ; даже без неявной гарантии ТОВАРНОГО ВИДА
   или ПРИГОДНОСТИ ДЛЯ ОПРЕДЕЛЕННЫХ ЦЕЛЕЙ. Подробнее см. в Стандартной
   общественной лицензии GNU.

   Вы должны были получить копию Стандартной общественной лицензии GNU
   вместе с этой программой. Если это не так, см.
   <https://www.gnu.org/licenses/>.)
*/

#include "main.h"
#include "filehelpers.hpp"
#include "lamp.h"
#include "interface.h"
#include "display.hpp"
#include "evtloop.h"
#include "devices.h"
#include "components.hpp"
#include "http_api.hpp"
#include "health.hpp"
#include "mqtt_ha.hpp"
#include "log.h"
#include "profile.hpp"





// restores LED fb config from file
void led_fb_setup();




#ifdef FIRELAMP_PRO
#include "plus_boot.hpp"
#include "gear_api.hpp"
#include "ir_api.hpp"
#include "pro_access.hpp"
#include "pro_panel.hpp"
#if ARDUINO_USB_CDC_ON_BOOT
#include "pro_usb.hpp"
#endif
void labPoll();
#endif
// Arduino setup
void setup() {
#ifdef FIRELAMP_PRO
    health::begin();
    plus50::begin();
    health::recovery=plus50::recovering;
#endif
    // debug console
#if ARDUINO_USB_CDC_ON_BOOT == 1
    Serial.begin();
    // Needed in OTG Mode
#if ARDUINO_USB_MODE == 0
    Serial.setDebugOutput(true);
#endif
    // let USB-serial connect
    //#if EMBUI_DEBUG_LEVEL > 3 || LAMP_DEBUG_LEVEL > 3
    delay(2000);
    //#endif
#else
    Serial.begin(115200);
#endif

    Serial.printf("Profile %s, flash %u KiB, PSRAM %u KiB\n",lamp_profile,ESP.getFlashChipSize()/1024,ESP.getPsramSize()/1024);
#ifdef FIRELAMP_PRO
    if(ESP.getPsramSize()<8u*1024*1024 || ESP.getFlashChipSize()<16u*1024*1024){
      LOGE(T_Main, println, "Check board profile: Pro requires ESP32-S3 N16R8 and OPI PSRAM");
    }
#endif
    LOGI(T_Main, printf, "Setup: free heap: %luk, PSRAM:%luk\n\n", ESP.getFreeHeap()/1024, ESP.getFreePsram()/1024);

    // Start event loop task
#ifdef FIRELAMP_PRO
    health::mark(1);
#endif
    evt::start();
    // event bus sniffer
    //evt::debug();

#ifdef FIRELAMP_PRO
    owner::begin();
    panel::routes();
    // EmbUI.begin installs the prefix matcher /api. Bind the specific routes
    // first, after the owner guard and only during a normal boot.
    if(!plus50::recovering){
      gear::restore();
      gear::registerApi();
      handset::setupApi();
    }
#endif
    set_static_http_handlers();
    //  *** EmbUI ***
    // Инициализируем EmbUI фреймворк - загружаем конфиг, запускаем WiFi и все зависимые от него службы
#ifdef FIRELAMP_PRO
    health::mark(2);
#endif
    embui.begin();
    health::checkUi();
#ifdef FIRELAMP_PRO
    if(!plus50::recovering)panel::load();
    embui.server.on("/recovery",HTTP_GET,[](AsyncWebServerRequest* r){
      if(health::recovery)plus50::recoveryReport(r);
      else r->send(200,"text/plain","OK");
    });
    if(plus50::recovering)return;
#endif
    // change periodic WebUI publish interval
    embui.setPubInterval(30);

    // register EmbUI action callbacks
    embui_actions_register();
    // HTTP API (simple GET commands and WLED-compatible JSON API)
#ifdef FIRELAMP_PRO
    health::mark(3);
#endif
    http_api_register();
    // Home Assistant MQTT integration
#ifdef FIRELAMP_PRO
    health::mark(4);
#endif
    mqtt_ha_start();

    // Load display configuration from file and create a proper LED buffer
#ifdef FIRELAMP_PRO
    health::mark(5);
#endif
    display.start();
    // Load tm1637 if enabled
#ifdef FIRELAMP_PRO
    health::mark(6);
#endif
    tm1637_setup();
    // Load button support if enabled
    button_cfg_load();
    // Load DFPlayer support if enabled
    dfplayer_cfg_load();

    // Lamp object initialization must be done AFTER display.start(), so that display object could create pixel buffer first
#ifdef FIRELAMP_PRO
    health::mark(7);
#endif
    myLamp.lamp_init();

    // Hookup IPC event publisher callback
    ESP_ERROR_CHECK(esp_event_handler_instance_register_with(evt::get_hndlr(), LAMP_CHANGE_EVENTS, ESP_EVENT_ANY_ID, event_publisher, NULL, NULL));

    // GPIO controller
#ifdef FIRELAMP_PRO
    health::mark(8);
#endif
    gpio_ctl.start();
    // spawn Modules instances from saved configurations, this must be done AFTER display initialisation
    LOGI(T_Main, println, "Starting modules");
#ifdef FIRELAMP_PRO
    health::mark(9);
#endif
    zookeeper.start();
    zookeeper.setHandlers();


    // this does not work at all
    // https://forum.arduino.cc/t/locale-and-parsing-of-time/1216452
    // https://www.esp32.com/viewtopic.php?t=6335
    //setlocale(LC_TIME, "ru_RU.utf8");
    //setlocale(LC_ALL, "ru_RU.utf8");
    //std::locale::global(std::locale("C"));

#ifdef FIRELAMP_PRO
    health::mark(10);
#endif
    LOGI(T_Main, printf, "Setup complete: free heap: %uk, PSRAM:%uk\n\n", ESP.getFreeHeap()/1024, ESP.getFreePsram()/1024);
}   // End setup()


void loop() {
    embui.handle(); // цикл, необходимый фреймворку
    // do not have anything usefull there except mike and ftp
#ifdef FIRELAMP_PRO
    health::poll();
    owner::poll();
#if ARDUINO_USB_CDC_ON_BOOT
    panel::tick();
    if(!plus50::recovering)local_usb::poll();
#endif
    if(!plus50::recovering){plus50::confirm();labPoll();}
#endif
    vTaskDelay(1);
}
