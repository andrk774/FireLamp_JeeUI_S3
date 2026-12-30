"""Fix the return-length comparison only in the build copy of PubSubClient 2.8."""
from pathlib import Path

Import("env")


def unsigned_length(libenv, node):
    # publish_P accumulates an unsigned byte count and compares it to a signed int.
    src = Path(node.srcnode().get_abspath())
    original = src.read_text()
    fixed = original.replace("    int expectedLength;", "    unsigned int expectedLength;")
    if fixed == original:
        return node
    dest = Path(libenv.subst("$BUILD_DIR/compat/PubSubClient.cpp"))
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists() or dest.read_text() != fixed:
        dest.write_text(fixed)
    return libenv.File(str(dest))


env.AddBuildMiddleware(unsigned_length, "*/PubSubClient/src/PubSubClient.cpp")
