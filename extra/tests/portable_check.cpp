// Exercise the same parser and staging template as /restore with a memory filesystem.
#include "../../src/restore_plan.hpp"
#include <cassert>
#include <iostream>
#include <map>
#include <iterator>

struct MemoryFs {
    std::map<std::string, std::string> files;
    bool exists(const char *name) { return files.count(name); }
    bool remove(const char *name) { return files.erase(name); }
    bool rename(const char *a, const char *b) {
        if (!exists(a) || exists(b)) return false;
        files.emplace(b, files.at(a));
        return remove(a);
    }
    struct File {
        std::string *value;
        explicit operator bool() const { return value != nullptr; }
        size_t write(const uint8_t *source, size_t n) {
            value->assign(reinterpret_cast<const char*>(source), n);
            return n;
        }
        size_t size() const { return value->size(); }
        void close() {}
    };
    File open(const char *name, const char *mode) {
        if (*mode == 'r' && !exists(name)) return {nullptr};
        return {&files[name]};
    }
};

int main() {
    const std::string serialized{std::istreambuf_iterator<char>{std::cin}, {}};
    assert(serialized.size() <= restore_plan::limit);
    JsonDocument doc;
    assert(!deserializeJson(doc, serialized));
    assert(doc["format"] == 2 && doc["nvs"].isNull() && doc["host"].isNull());
    std::vector<restore_plan::Entry> entries;
    assert(restore_plan::parse(doc["files"].as<JsonObjectConst>(), doc["scope"] == "presets", entries));
    assert(!entries.empty());
    MemoryFs fs;
    fs.files["/network.json"] = "private";
    for (const auto &entry: entries) fs.files[entry.path] = "{}";
    auto result = restore_plan::apply(fs, entries, [] { return true; });
    assert(!result);
    assert(fs.files.size() == entries.size()+1 && fs.files["/network.json"] == "private");
    JsonDocument exported;
    auto files = exported["files"].to<JsonObject>();
    for (const auto &entry: entries) files[entry.path] = fs.files.at(entry.path);
    std::string out;
    serializeJson(exported, out);
    std::cout << out;
}
