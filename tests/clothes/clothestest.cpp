// Checks the clothing log (plugin/src/clothes.cpp) with a stand-in ViceHook: a story of clothes, one step per half-second.
// clothestest: all of it. clothestest story: only plays the story with the log on, for a look at the file.
#include <cstdio>
#include <cstring>
#include <string>

#include "../../plugin/src/clothes.h"
#include "main.h"

namespace {
int bad;
std::string dir;
void check(bool ok, const char* what) { printf("%s %s\n", ok ? "ok  " : "BAD ", what); if (!ok) ++bad; }
std::string text(const char* name) {
    std::string s;
    FILE* f = nullptr;
    if (fopen_s(&f, (dir + name).c_str(), "rb") || !f) return s;
    char b[4096];
    for (size_t n; (n = fread(b, 1, sizeof b, f)) > 0;) s.append(b, n);
    fclose(f);
    return s;
}
void write(const char* name, const std::string& s) {
    FILE* f = nullptr;
    if (fopen_s(&f, (dir + name).c_str(), "wb") || !f) return;
    fwrite(s.data(), 1, s.size(), f);
    fclose(f);
}
int count(const std::string& s, const char* what) {
    int n = 0;
    for (size_t p = 0; (p = s.find(what, p)) != std::string::npos; p += strlen(what)) ++n;
    return n;
}
bool story, offWasQuiet;
size_t offSize;
void step(int n) {
    if (story) return;
    if (n == 3) offWasQuiet = text("VicePeds-clothes.txt").size() == 5u << 20, clothes::setOn(true);  // off until here
    if (n == 22) clothes::setOn(false);
    if (n == 24) offSize = text("VicePeds-clothes.txt").size();
    if (n == 28) offWasQuiet = offWasQuiet && offSize && text("VicePeds-clothes.txt").size() == offSize, clothes::setOn(true);
}
}  // namespace

int main(int, char** v) {
    char path[MAX_PATH];
    dir.assign(path, GetModuleFileNameA(nullptr, path, MAX_PATH));
    dir.resize(dir.find_last_of('\\') + 1);
    const HMODULE hook = GetModuleHandleW(L"ViceHook.dll");
    const auto run = reinterpret_cast<void (*)(int)>(GetProcAddress(hook, "run"));
    const auto onStep = reinterpret_cast<void (*)(void (*)(int))>(GetProcAddress(hook, "onStep"));
    if (!run || !onStep) return printf("BAD no stand-in\n"), 2;
    story = v[1] != nullptr;
    DeleteFileA((dir + "VicePeds-clothes-old.txt").c_str());
    if (!story) {
        write("VicePeds-clothes.txt", std::string(5u << 20, 'x'));  // a big old log
        write("VicePeds-clothes-names.tsv", "S\t1D4C528A\ttop\nS\t9925C067\that\nI\t683E9B0A\tavatar_top\tdraws the avatar\nI\tC62B1D1B\tcap_a\thidden\nI\tAA4393DC\tring_a\n");
        check(!clothes::setOn(true) && !clothes::on(), "it stays off before init");
    }
    clothes::init(GetModuleHandleW(nullptr));
    if (story) clothes::setOn(true);
    scriptRegister(GetModuleHandleW(nullptr), clothes::scriptMain);
    onStep(step);
    run(story ? 20 : 34);
    clothes::close();
    if (story) return 0;
    const std::string log = text("VicePeds-clothes.txt");
    check(offWasQuiet, "off, before and after, nothing is written");
    check(text("VicePeds-clothes-old.txt").size() == 5u << 20 && log.size() < 100000, "a big old log makes room");
    check(count(log, "clothing log ====") == 1 && count(log, "switched off in the menu") == 1 && count(log, "switched on in the menu") == 1, "one start, off and on again are noted");
    check(count(log, "Jason (you) wears") == 2, "what you wear is listed at the start and when it is on again");
    check(log.find("Lucia (in a scene) wears") != std::string::npos, "the other lead in a scene is found");
    check(log.find("model 00001234") == std::string::npos, "strangers aren't logged");
    check(log.find("OFF  hat           C62B1D1B  cap_a  - hidden") != std::string::npos, "a hat that comes off, with its name");
    check(log.find("ON   slot D49A5421 AA4393DC  ring_a") != std::string::npos, "a piece that goes on, in a slot without a name");
    check(log.find("DEADBEEF  (no name)") != std::string::npos, "a piece the names don't have");
    check(log.find("= the avatar is shown by 1 piece: 683E9B0A") != std::string::npos, "which piece shows the avatar");
    check(log.find("NOTHING SHOWS THE AVATAR") != std::string::npos, "and that none does, on the other one");
    check(count(log, "can't be read just now") == 1, "a list of people that can't be read is said once, no crash");
    for (const char* f : {"VicePeds-clothes.txt", "VicePeds-clothes-old.txt", "VicePeds-clothes-names.tsv"}) DeleteFileA((dir + f).c_str());
    printf(bad ? "%d BAD\n" : "all good\n", bad);
    return bad ? 1 : 0;
}
