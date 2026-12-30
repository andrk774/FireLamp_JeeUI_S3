"""Build-only compatibility copies. Never edit the installed PlatformIO packages."""
from pathlib import Path

JSON_HEADER = "ArduinoJson/Collection/CollectionData.hpp"


def generate(source, target, edits=()):
    data = source.read_bytes()
    for old, new in edits:
        data = data.replace(old, new)
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists() or target.read_bytes() != data:
        target.write_bytes(data)
    return target


def json_header(include, output):
    # ArduinoJson 7.3.2 returns an empty iterator from findKey on a miss.
    # Initialize its next ID just like the constructor that takes a null slot.
    header = include / JSON_HEADER
    if not header.is_file() or b"SlotId currentId_, nextId_;" not in header.read_bytes():
        # ArduinoJson 7.4 moved the iterator and no longer needs this header.
        return None
    return generate(header, output / JSON_HEADER, [
        (b"CollectionIterator() : slot_(nullptr), currentId_(NULL_SLOT) {}",
         b"CollectionIterator() : slot_(nullptr), currentId_(NULL_SLOT), nextId_(NULL_SLOT) {}"),
    ])


def library_source(source, output):
    target = output / source.name
    if source.name == "embui_units.cpp":
        # A quoted include looks next to the .cpp first, so copy the pair.
        generate(source.with_suffix(".hpp"), target.with_suffix(".hpp"), [
            (b'operator"" _sh(', b'operator""_sh('),
        ])
        return generate(source, target)
    if source.name == "FTPServer.cpp":
        # NetworkServer::available() just delegates to accept() on Arduino-ESP32 3.
        return generate(source, target, [
            (b"controlServer.available()", b"controlServer.accept()"),
            (b"dataServer.available()", b"dataServer.accept()"),
        ])
    if source.name == "AsyncMqttClient.cpp":
        # ESP32Async/AsyncTCP forwards close(bool) to close() unconditionally.
        return generate(source, target, [(b"_client.close(true);", b"_client.close();")])
    raise ValueError(f"Unsupported source {source}")


if __name__ == "__main__":
    import sys
    json_header(Path(sys.argv[1]), Path(sys.argv[2]))
