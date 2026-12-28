#pragma once

#if defined(FIRELAMP_PRO)
inline constexpr char lamp_profile[] = "FireLamp Pro";
#elif defined(FIRELAMP_LITE)
inline constexpr char lamp_profile[] = "FireLamp Lite";
#elif defined(CONFIG_IDF_TARGET_ESP32S3)
inline constexpr char lamp_profile[] = "FireLamp S3";
#else
inline constexpr char lamp_profile[] = "FireLamp ESP32";
#endif
