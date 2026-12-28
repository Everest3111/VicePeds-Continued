// A stand-in ViceHook.dll for clothestest: a small story of clothes and a pool of 600 people, one step per scriptWait.
#include <windows.h>
#include <cstdint>
#include <cstdio>
#include <cstring>
#define X extern "C" __declspec(dllexport)
struct Entity { uint64_t a, b; };
struct Pool { uint64_t storage; uint32_t stride, capacity, used, reserved; uint64_t pages, freeHead, slots; uint32_t mask, pad; };
constexpr uint32_t kMany = 600, kStride = 0x3000;
static void (*sm)(); static void *mainF, *plugF; static uint64_t nid, args[8], ret[4]; static int na, step, models, handles, waited; struct P { uint32_t item, cat; };
static uint32_t flags[kMany]; static uint64_t owner[kMany]; static uint8_t* store; static Pool pool;
static struct { uint8_t code[64]; Pool* at; } g;   // the pattern's code and the global it points at
static void CALLBACK fib(void*) { sm(); }
static void person(int slot, uint64_t id) { flags[slot] = id ? 0x80000001u : 0; owner[slot] = id; if (slot != 77) store[size_t(slot) * kStride + 0x30] = id ? 3 : 0; }
static void setup() {
    store = static_cast<uint8_t*>(VirtualAlloc(nullptr, size_t(kMany) * kStride, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE));
    for (int i = 0; i < 300; ++i) person(i, 100 + i);
    person(5, 1);
    flags[77] = 0x80000001u; DWORD o; VirtualProtect(store + 77 * size_t(kStride), 0x1000, PAGE_NOACCESS, &o);  // a slot that can't be read
    store[90 * size_t(kStride) + 0x30] = 9;                                                                    // not a person
    pool = {uint64_t(store), kStride, kMany, 301, 0, 0, 0, uint64_t(flags), 0x80000000u, 0}; g.at = &pool;
    const int32_t d = int32_t(reinterpret_cast<uint8_t*>(&g.at) - (g.code + 16)); memcpy(g.code + 12, &d, 4);
}
static void handleOf(uint64_t at, uint64_t* h, int mode) { ++handles; if (mode) printf("FAIL: handle mode %d\n", mode); const int i = int((at - uint64_t(store)) / kStride); h[0] = owner[i], h[1] = 7; if (owner[i] == 103) h[0] = ~0ull; }
X void scriptRegister(HMODULE, void (*m)()) { sm = m; }
X void scriptUnregister(HMODULE) {}
static void (*stepFn)(int);
X void onStep(void (*f)(int)) { stepFn = f; }
X void scriptWait(DWORD ms) {
    ++step, waited = int(ms);
    if (stepFn) stepFn(step);
    if (step == 6) person(450, 2);          // Lucia comes into a scene
    if (step == 13) person(450, 555);       // her place goes to a stranger
    if (step == 14) person(12, 3);          // a second Jason
    pool.stride = step == 17 ? 1 : kStride; // the pool can't be read for a moment
    SwitchToFiber(mainF);
}
X void run(int n) { setup(); mainF = ConvertThreadToFiber(nullptr); plugF = CreateFiber(1 << 20, fib, nullptr);
    while (n--) { const int m = models, h = handles; LARGE_INTEGER a, b, f; QueryPerformanceFrequency(&f); QueryPerformanceCounter(&a); SwitchToFiber(plugF); QueryPerformanceCounter(&b);
        printf("step %2d: %3d models, %3d handles, %.3f ms\n", step, models - m, handles - h, double(b.QuadPart - a.QuadPart) * 1000 / double(f.QuadPart)); } }
X void nativeInit(uint64_t i) { nid = i, na = 0; }
X void nativePush64(uint64_t c) { args[na++] = c; }
X uint64_t* nativeCall() {
    ret[0] = ret[1] = 0; const uint32_t e = uint32_t(args[0]);
    if (nid == 0x6471F11FF69D8A77ull) ret[0] = 1, ret[1] = 7;                                       // PLAYER_PED_ID
    else if (nid == 0xD1F0E9882BD42914ull) ret[0] = 1;                                              // exists
    else if (nid == 0x6DEF2C9A2589560Cull) ++models, ret[0] = e == 1 || e == 3 ? 0x1545B75Du : e == 2 ? 0x3F959856u : 0x1234u;  // model
    else printf("FAIL: unexpected native %016llX\n", static_cast<unsigned long long>(nid));
    return ret;
}
X int pedWorn(Entity pe, P* o, int cap) {
    if (step == 9) return -1;  // can't tell for a moment: nothing may be logged
    const int ped = int(pe.a); int n = 0; auto a = [&](uint32_t i, uint32_t c) { if (n < cap) o[n] = {i, c}; ++n; };
    if (ped == 2) { if (step >= 11) { a(0x3DFBAFE8, 0x3F50F104); return n; } a(0x375AF2F1, 0x1D4C528A); a(0x2E50B2E8, 0x7C50AD43); if (step >= 9) a(0xAA4393DC, 0xD49A5421); return n; }
    if (ped != 1 && ped != 3) printf("FAIL: asked what a stranger wears\n");
    a(0x683E9B0A, 0x1D4C528A); if (step < 11) a(0xC62B1D1B, 0x9925C067); if (step >= 7) a(0xAA4393DC, 0xD49A5421); if (step >= 13) a(0xDEADBEEF, 0x01020304); return n;
}
X BOOL memRead(const void* at, void* out, size_t n) { __try { memcpy(out, at, n); return TRUE; } __except (1) { return FALSE; } }
X void* patternFind(const char* p, int* n) { *n = 1; return p[0] == '4' && p[1] == '8' ? static_cast<void*>(g.code) : reinterpret_cast<void*>(&handleOf); }
X int worldGetAll(int, Entity*, int) { printf("FAIL: the slow list was asked for\n"); return 0; }
