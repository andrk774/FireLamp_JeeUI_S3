#pragma once
#define CONFIG_IDF_FIRMWARE_CHIP_ID 9
struct TestSlot { unsigned size; };
inline const TestSlot* esp_ota_get_next_update_partition(const void*) {
  static const TestSlot test{4096};
  return &test;
}
