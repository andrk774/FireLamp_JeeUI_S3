"""Use compatibility copies only inside this profile's build directory."""
import sys
from pathlib import Path

Import("env")
sys.path.insert(0, env.subst("$PROJECT_DIR/extra"))
from compat_sources import json_header, library_source

deps = Path(env.subst("$PROJECT_LIBDEPS_DIR/$PIOENV"))
output = Path(env.subst("$BUILD_DIR/compat"))


def use_compat_headers(libenv, node):
    # Libraries prepend their own includes after the initial build flags.
    libenv.PrependUnique(CPPPATH=[str(output / "include")], delete_existing=True)
    return node


def use_compat_source(libenv, node):
    source = Path(node.srcnode().get_abspath())
    return libenv.File(str(library_source(source, output)))


if json_header(deps / "ArduinoJson/src", output / "include"):
    env.AddBuildMiddleware(use_compat_headers, "*.cpp")
for path in ("EmbUI/src/embui_units.cpp", "FTPClientServer/FTPServer.cpp",
             "AsyncMqttClient/src/AsyncMqttClient.cpp"):
    env.AddBuildMiddleware(use_compat_source, "*/" + path)
