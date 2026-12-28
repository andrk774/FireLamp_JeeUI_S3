"""Keep LedFB_GFX's std::variant ABI identical in LedFB and the firmware."""
Import("env")


def use_framework_dialect(libenv, node):
    # PlatformIO applies the library manifest after the framework flags.
    # LedFB 1.2.0 adds -std=gnu++17 even on newer Arduino-ESP32 cores.
    # Remove only that override in LedFB's own environment. Keep C++17
    # when it is the sole dialect provided by the toolchain.
    flags = libenv.subst_list("$CXXFLAGS $CCFLAGS")[0]
    modes = {str(flag) for flag in flags if str(flag).startswith("-std=")}
    if "-std=gnu++17" in modes and len(modes) > 1:
        libenv.ProcessUnFlags("-std=gnu++17")
    return node


env.AddBuildMiddleware(use_framework_dialect, "*/LedFB/ledfb/*.cpp")
