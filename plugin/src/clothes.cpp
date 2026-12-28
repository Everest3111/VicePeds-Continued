#include "clothes.h"

#include <algorithm>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <iterator>
#include <string>
#include <unordered_map>
#include <vector>

#include "main.h"
#include "natives.h"

namespace clothes {
namespace {

std::wstring g_dir;  // mods\, empty until init
bool g_on = false;   // scripts and menu run on one thread
HANDLE g_file = INVALID_HANDLE_VALUE;  // stays open while the log is on; others can read, move or delete it meanwhile

// Asked for by name: with an older ViceHook the plugin must still load.
using Worn = int (*)(Ped, VhWornPiece*, int);
using Find = void* (*)(const char*, int*);
Worn g_worn = nullptr;

template <typename T> T hookCall(const char* name) {
    const HMODULE hook = GetModuleHandleW(L"ViceHook.dll");
    return hook ? reinterpret_cast<T>(GetProcAddress(hook, name)) : nullptr;
}

// Names of slots and pieces, when mods\VicePeds-clothes-names.tsv is there ("S<tab>slot<tab>name", "I<tab>item<tab>name<tab>state");
// without it the log has the game's numbers.
struct Name {
    std::string name, state;
};
std::unordered_map<uint32_t, Name> g_items;
std::unordered_map<uint32_t, std::string> g_slots;
constexpr char kShows[] = "draws the avatar";

std::string stamp() {
    SYSTEMTIME t;
    GetLocalTime(&t);
    char b[40];
    snprintf(b, sizeof b, "%04d-%02d-%02d %02d:%02d:%02d", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond);
    return b;
}

void put(const std::string& text) {
    if (g_file == INVALID_HANDLE_VALUE)
        g_file = CreateFileW((g_dir + L"VicePeds-clothes.txt").c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                             nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (g_file == INVALID_HANDLE_VALUE) return;
    DWORD n = 0;
    WriteFile(g_file, text.data(), static_cast<DWORD>(text.size()), &n, nullptr);
}

void line(const char* f, ...) {
    char b[700];
    va_list a;
    va_start(a, f);
    vsnprintf(b, sizeof b, f, a);
    va_end(a);
    put(stamp() + "  " + b + "\r\n");
}

void readNames() {
    FILE* f = nullptr;
    if (_wfopen_s(&f, (g_dir + L"VicePeds-clothes-names.tsv").c_str(), L"rb") || !f) return;
    char b[400];
    while (fgets(b, sizeof b, f)) {
        std::vector<std::string> p(1);
        for (char* c = b; *c; ++c) {
            if (*c == '\t') p.emplace_back();
            else if (*c != '\r' && *c != '\n') p.back() += *c;
        }
        if (p.size() < 3) continue;
        const uint32_t id = static_cast<uint32_t>(strtoul(p[1].c_str(), nullptr, 16));
        if (p[0] == "S") g_slots[id] = p[2];
        else if (p[0] == "I") g_items[id] = {p[2], p.size() > 3 ? p[3] : ""};
    }
    fclose(f);
}

std::string say(const VhWornPiece& w) {
    const auto s = g_slots.find(w.category);
    const auto i = g_items.find(w.item);
    const bool named = i != g_items.end(), state = named && !i->second.state.empty();
    char slot[24], b[320];
    snprintf(slot, sizeof slot, "slot %08X", w.category);
    snprintf(b, sizeof b, "%-13s %08X%s%s%s%s", s != g_slots.end() ? s->second.c_str() : slot, w.item, named ? "  " : g_items.empty() ? "" : "  (no name)",
             named ? i->second.name.c_str() : "", state ? "  - " : "", state ? i->second.state.c_str() : "");
    return b;
}

bool before(const VhWornPiece& a, const VhWornPiece& b) { return a.category != b.category ? a.category < b.category : a.item < b.item; }
bool same(const VhWornPiece& a, const VhWornPiece& b) { return a.category == b.category && a.item == b.item; }

constexpr uint32_t kJason = 0x1545B75Du, kLucia = 0x3F959856u;  // what GET_ENTITY_MODEL gives for the two leads
const char* leadName(uint32_t model) { return model == kJason ? "Jason" : model == kLucia ? "Lucia" : nullptr; }

struct PedHash {
    size_t operator()(const Entity& e) const { return static_cast<size_t>(e.a * 31 + e.b); }
};
struct Seen {
    std::vector<VhWornPiece> worn;
    bool first = true;
    int showing = -1;
    ULONGLONG last = 0;
};
std::unordered_map<Ped, Seen, PedHash> g_seen;

void look(Ped ped, bool player) {
    VhWornPiece now[256];
    const int n = g_worn(ped, now, 256);
    if (n <= 0) return;  // can't tell now: keep the last list
    std::vector<VhWornPiece> v(now, now + std::min(n, 256));
    std::sort(v.begin(), v.end(), before);
    v.erase(std::unique(v.begin(), v.end(), same), v.end());
    Seen& s = g_seen[ped];
    s.last = GetTickCount64();
    const uint32_t model = static_cast<uint32_t>(ENTITY::GET_ENTITY_MODEL(ped));
    char other[32];
    snprintf(other, sizeof other, "model %08X", model);
    const std::string who = std::string(leadName(model) ? leadName(model) : other) + (player ? " (you)" : " (in a scene)");
    std::string t;
    if (s.first) {
        t = "\r\n" + stamp() + "  " + who + " wears " + std::to_string(v.size()) + " pieces:\r\n";
        for (const auto& w : v) t += "      " + say(w) + "\r\n";
    } else {
        std::vector<VhWornPiece> off, on;
        std::set_difference(s.worn.begin(), s.worn.end(), v.begin(), v.end(), std::back_inserter(off), before);
        std::set_difference(v.begin(), v.end(), s.worn.begin(), s.worn.end(), std::back_inserter(on), before);
        if (!off.empty() || !on.empty()) {
            t = stamp() + "  " + who + " changed:\r\n";
            for (const auto& w : off) t += "      OFF  " + say(w) + "\r\n";
            for (const auto& w : on) t += "      ON   " + say(w) + "\r\n";
        }
    }
    // How many of the worn pieces show the avatar. None: the real one stands there. It is what they wear, not what is drawn.
    if (!t.empty() && !g_items.empty() && leadName(model)) {
        int shown = 0;
        std::string which;
        for (const auto& w : v)
            if (const auto i = g_items.find(w.item); i != g_items.end() && i->second.state == kShows) {
                char b[16];
                snprintf(b, sizeof b, " %08X", w.item);
                ++shown, which += b;
            }
        if (shown != s.showing)
            t += shown ? "      = the avatar is shown by " + std::to_string(shown) + (shown == 1 ? " piece:" : " pieces:") + which + "\r\n"
                       : std::string("      !!! NOTHING SHOWS THE AVATAR: the real one is visible\r\n");
        s.showing = shown;
    }
    s.worn = std::move(v);
    s.first = false;
    if (!t.empty()) put(t);
}

// The game's pool of people, laid out as ViceHook 0.29.2 reads it (spawn.cpp, patterns.cpp): slot flags at +0x28 of the header, a
// person's type (3) at +0x30, the handle from the game's own look-up in mode 0, which makes none. Asking ViceHook for everybody
// copies the whole pool each time (14 ms); this reads a few bytes a person, and the model only of somebody new.
struct Pool {
    uint64_t storage;
    uint32_t stride, capacity, used, reserved;
    uint64_t pages, freeHead, slots;
    uint32_t mask, pad;
};
using HandleOf = void (*)(uint64_t, uint64_t*, int);
uint8_t* g_poolAt = nullptr;
HandleOf g_handleOf = nullptr;

// A guarded copy. Not ViceHook's memRead: that asks Windows about the pages first, which can take milliseconds a call.
bool copy(void* to, uint64_t from, size_t n) {
    __try {
        memcpy(to, reinterpret_cast<const void*>(from), n);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}

bool findPool() {
    const Find find = hookCall<Find>("patternFind");
    if (!find) return false;
    int n = 0;
    auto* p = static_cast<uint8_t*>(find("48 83 EC 28 E8 ? ? ? ? 48 8B 0D ? ? ? ? 2B 41 10 89 C1 C1 F9 1F", &n));
    int32_t d = 0;
    if (!p || n != 1 || !copy(&d, reinterpret_cast<uint64_t>(p + 12), 4)) return false;
    uint8_t* const at = p + 16 + d;
    p = static_cast<uint8_t*>(
        find("41 56 56 57 53 48 83 EC 38 C5 F8 57 C0 48 89 D6 48 89 CF C5 F8 29 44 24 20 41 83 F8 02 74 20 41 83 F8 01 75 1E", &n));
    if (!p || n != 1) return false;
    g_poolAt = at;
    g_handleOf = reinterpret_cast<HandleOf>(p);
    return true;
}

// 1: a person with a handle, 0: none, -1: it couldn't be read.
int personAt(uint64_t at, Entity* out) {
    alignas(16) uint64_t h[2] = {};
    __try {
        if (*reinterpret_cast<const uint8_t*>(at + 0x30) != 3) return 0;
        g_handleOf(at, h, 0);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return -1;
    }
    for (uint64_t c : h)
        if (c == 0 || c == ~0ull || static_cast<uint32_t>(c) == 0xFFFFFFFFu || (c >> 32) == 0xFFFFFFFFu) return 0;
    out->a = h[0], out->b = h[1];
    return 1;
}

struct Slot {
    Entity who{};
    bool lead = false;
};
std::vector<Slot> g_slot;
std::vector<uint32_t> g_flags;

// Every Jason and Lucia there is, into OUT; false when the pool can't be read.
bool leads(std::vector<Ped>& out) {
    out.clear();
    uint64_t at = 0;
    Pool h{};
    if (!copy(&at, reinterpret_cast<uint64_t>(g_poolAt), 8) || !at || !copy(&h, at, sizeof h) || h.storage < 0x10000 || h.slots < 0x10000 ||
        h.stride < 0x40 || h.stride > 0x4000 || !h.capacity || h.capacity > 65536 || !h.mask || h.used > h.capacity)
        return false;
    if (g_slot.size() != h.capacity) g_slot.assign(h.capacity, {}), g_flags.resize(h.capacity);
    if (!copy(g_flags.data(), h.slots, static_cast<size_t>(h.capacity) * 4)) return false;
    for (uint32_t i = 0; i < h.capacity; ++i) {
        Slot& s = g_slot[i];
        Entity e{};
        if ((g_flags[i] & h.mask) != h.mask || personAt(h.storage + static_cast<uint64_t>(i) * h.stride, &e) != 1) {
            s = {};
            continue;
        }
        if (!(e == s.who)) s.who = e, s.lead = ENTITY::DOES_ENTITY_EXIST(e) && leadName(static_cast<uint32_t>(ENTITY::GET_ENTITY_MODEL(e)));
        if (s.lead) out.push_back(e);
    }
    return true;
}

double nowMs() {
    static LARGE_INTEGER f{};
    LARGE_INTEGER t;
    if (!f.QuadPart) QueryPerformanceFrequency(&f);
    QueryPerformanceCounter(&t);
    return static_cast<double>(t.QuadPart) * 1000 / static_cast<double>(f.QuadPart);
}

// The first time it is on: a big log makes room, the names are read.
void begin(bool* pool) {
    WIN32_FILE_ATTRIBUTE_DATA a{};
    const std::wstring path = g_dir + L"VicePeds-clothes.txt";
    if (GetFileAttributesExW(path.c_str(), GetFileExInfoStandard, &a) && a.nFileSizeLow > 4u << 20)
        MoveFileExW(path.c_str(), (g_dir + L"VicePeds-clothes-old.txt").c_str(), MOVEFILE_REPLACE_EXISTING);
    put("\r\n==================== " + stamp() + "  clothing log ====================\r\n");
    readNames();
    if (g_items.empty()) line("no names file: pieces are the game's numbers");
    *pool = findPool();
    if (!*pool) line("the game's list of people can't be found in this build: only the character you play is logged");
}

}  // namespace

void init(HMODULE plugin) {
    wchar_t path[MAX_PATH];
    const DWORD n = GetModuleFileNameW(plugin, path, MAX_PATH);
    g_dir.assign(path, n);
    g_dir.resize(g_dir.find_last_of(L"\\/") + 1);
    g_worn = hookCall<Worn>("pedWorn");
}

bool setOn(bool want) {
    g_on = want && g_worn && !g_dir.empty();
    return g_on == want;
}

bool on() { return g_on; }

void close() {
    if (g_file != INVALID_HANDLE_VALUE) CloseHandle(g_file);
    g_file = INVALID_HANDLE_VALUE;
}

void scriptMain() {
    std::vector<Ped> found;
    bool begun = false, was = false, pool = false, told = false;
    unsigned turn = 0, steps = 0;
    double sum[3]{}, most[3]{};
    ULONGLONG report = 0;
    for (;;) {
        WAIT(500);  // one half-second the search, the next what you wear yourself: never both in one frame
        if (g_on != was) {
            was = g_on;
            if (!was) {
                line("switched off in the menu");
                close();
            } else if (!begun) {
                begin(&pool);
                begun = true;
            } else {
                line("switched on in the menu");
            }
            g_seen.clear();  // on again: everything worn is listed anew
            steps = 0, report = GetTickCount64() + 60000;
            for (int i = 0; i < 3; ++i) sum[i] = most[i] = 0;
        }
        if (!was) continue;
        const Ped me = PLAYER::PLAYER_PED_ID();
        if (me == Entity{} || !ENTITY::DOES_ENTITY_EXIST(me)) continue;
        const double t0 = nowMs();
        double t1 = t0;
        if (turn++ & 1) {
            look(me, true);
        } else if (pool) {
            const bool ok = leads(found);
            t1 = nowMs();
            if (!ok && !told) line("the game's list of people can't be read just now"), told = true;
            for (const Ped& p : found)
                if (!(p == me)) look(p, false);
            for (auto it = g_seen.begin(); it != g_seen.end();) it = GetTickCount64() - it->second.last > 60000 ? g_seen.erase(it) : std::next(it);
        }
        const double part[3] = {t1 - t0, nowMs() - t1, nowMs() - t0};  // the search, what they wear with the writing, both
        for (int i = 0; i < 3; ++i) sum[i] += part[i], most[i] = std::max(most[i], part[i]);
        ++steps;
        if (GetTickCount64() >= report) {
            const double searches = std::max(1.0, steps / 2.0);
            line("this log's own cost, twice a second: %.3f ms on average, %.2f at most (search %.3f, most %.2f; clothes and writing %.3f, most %.2f)",
                 sum[2] / steps, most[2], sum[0] / searches, most[0], sum[1] / steps, most[1]);
            for (int i = 0; i < 3; ++i) sum[i] = most[i] = 0;
            steps = 0, report = GetTickCount64() + 300000;
        }
    }
}

}  // namespace clothes
