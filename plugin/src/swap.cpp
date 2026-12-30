// Port of ViceMenu 0.9.0's Change model (ViceHook menu/menu.cpp, MIT; docs/research/player-model.md).
// SET_PLAYER_MODEL does nothing in 1.0.2.1, so the player moves into a new ped of the model:
// _0x0AB768C90340657C is CHANGE_PLAYER_PED, and the game calls it as (GET_PLAYER_INDEX(), ped, FALSE, TRUE, FALSE).
#include "swap.h"

#include <algorithm>
#include <cstdio>
#include <cwchar>
#include <string>

#include "lead.h"
#include "places.h"
#include "saves.h"
#include "util.h"

namespace swap {
namespace {

constexpr uint64_t kChangePlayerPed = 0x0AB768C90340657Cull;
constexpr uint64_t kGetEntityModel64 = 0x6DEF2C9A2589560Cull;  // natives.h types the result 32-bit; it is 64
constexpr const wchar_t* kEnvVar = L"CHARACTERSWAP_CHANGED_MODEL";
constexpr const wchar_t* kParkingVar = L"CHARACTERSWAP_PARKING";      // a swap is under way: the ped it parked
constexpr const wchar_t* kViceMenuVar = L"VICEMENU_CHANGED_MODEL";    // ViceMenu's own Change model is in use

Ped g_ownPed;    // the player's own character, parked while they are another model; none while they are themselves
Ped g_modelPed;  // the ped made for the model they are now: the only ped this plugin ever deletes
uint64_t g_ownKey, g_modelKey;  // their models: a handle reused for another entity after a save load won't match
ULONGLONG g_awaySince = 0;      // when the game was first seen to have the player in another ped (tidy)
Vector3 g_parkedAt{};           // where the own character was parked, so tidy can tell whether the game moved it since
bool g_parkedKnown = false;     // (not after a plugin reload until tidy sees the model again)
uint64_t g_lastKey = 0;  // (swap.h)
char g_lastName[80] = "";
Vehicle g_ownCar{};
bool g_kept = false;     // the own character was marked to be kept by us
bool g_noWay = false;    // (swap.h, noWayBack)
ULONGLONG g_parkedSince = 0;  // and since when, for the log; 0 once its loss was logged

bool same(Entity a, Entity b) { return a.a == b.a && a.b == b.b; }
Ped me() { return PLAYER::PLAYER_PED_ID(); }
Vehicle myVehicle() { return PED::GET_VEHICLE_PED_IS_USING(me(), FALSE); }
uint64_t modelOf(Entity e) { return vh::invoke<uint64_t>(kGetEntityModel64, e); }

// Exactly there. SET_ENTITY_COORDS puts a ped about a metre above the place it is given: a hop at every change, and while something holds
// the player still (Kerosene's freecam) nobody falls back, so each change left you higher in the air.
void place(Ped p, Vector3 at) { ENTITY::SET_ENTITY_COORDS_NO_OFFSET(p, at, FALSE, FALSE, FALSE, 0.f); }

Ped g_placed{};              // who a change has just put down (catchFall), where and when
Vector3 g_placedAt{};
ULONGLONG g_placedSince = 0;
int g_caught = 0;
int g_bodies = 0;  // (swap.h)
void placed(Ped p, Vector3 at, bool stood) { g_placed = stood ? p : Ped{}, g_placedAt = at, g_placedSince = GetTickCount64(), g_caught = 0; }

// What makes your own character a fighter is kept per ped, and a new body has its model's: often no punches at people, and little stamina for
// them. Carried over as Kerosene does it (asplayer.cpp, MIT): the brawling style, the ranks behind it (health, stamina, melee stamina, strength,
// grit and their like), the player's health settings, how people take you, and no flag that forbids it.
struct Fighter {
    bool known = false;
    Hash style = 0, personality = 0;
    int maxHealth = 0, health = 0, ranks[16] = {};
} g_fighter;
constexpr int kRanks[16] = {0, 1, 2, 3, 19, 20, 24, 25, 26, 27, 29, 30, 31, 32, 33, 35};
Fighter fighterOf(Ped p) {
    Fighter f;
    f.known = true;
    f.style = PED::_GET_PED_BRAWLING_STYLE(p), f.personality = PED::_GET_PED_INTERACTION_PERSONALITY(p);
    f.maxHealth = ENTITY::GET_ENTITY_MAX_HEALTH(p, FALSE), f.health = ENTITY::GET_ENTITY_HEALTH(p);
    for (int i = 0; i < 16; i++) f.ranks[i] = ATTRIBUTE::GET_ATTRIBUTE_RANK(p, kRanks[i]);
    return f;
}
void fightLike(Ped p, const Fighter& f) {
    if (!f.known) return;
    const Fighter was = fighterOf(p);
    if (f.style) PED::_SET_PED_BRAWLING_STYLE(p, f.style);
    if (f.personality) PED::_SET_PED_INTERACTION_PERSONALITY(p, f.personality);
    for (int i = 0; i < 16; i++) if (f.ranks[i] > 0 && f.ranks[i] != was.ranks[i]) ATTRIBUTE::SET_ATTRIBUTE_BASE_RANK(p, kRanks[i], f.ranks[i]);
    PED::_SET_PED_HEALTH_CONFIG(p, 0xBACA8EF9u);  // health_sp_player
    for (const int flag : {25, 131, 197, 724})    // DisableMelee, DisableGrappleByPlayer, BlockWeaponSwitching, DisablePlayerLockon
        if (PED::GET_PED_CONFIG_FLAG(p, flag)) PED::SET_PED_CONFIG_FLAG(p, flag, FALSE);
    const int most = std::max(was.maxHealth, f.maxHealth);
    if (most > was.maxHealth) ENTITY::SET_ENTITY_MAX_HEALTH(p, most);
    if (f.health > 0) ENTITY::SET_ENTITY_HEALTH(p, std::min(std::max(f.health, ENTITY::GET_ENTITY_HEALTH(p)), most), Entity{}, FALSE, FALSE);
    char l[200];
    snprintf(l, sizeof(l), "VicePeds: fights like your own character: style %08X -> %08X, melee stamina %d -> %d, most health %d -> %d", was.style, f.style,
             was.ranks[2], f.ranks[2], was.maxHealth, most);
    logLine(l);
}

// The ped is there and still the model it was when stored.
bool still(Ped p, uint64_t key) { return p.valid() && ENTITY::DOES_ENTITY_EXIST(p) && modelOf(p) == key; }

void clearState() {
    g_ownPed = g_modelPed = Ped{};
    g_ownKey = g_modelKey = 0;
    g_parkedKnown = g_kept = g_noWay = false;
    g_parkedSince = 0;
}

// Kept in the process environment, which outlives a plugin reload: the reloaded plugin reads it back so
// "Back to my own character" still works.
void remember() {
    wchar_t v[160] = L"";
    if (g_ownPed.valid())
        swprintf(v, 160, L"%llx %llx %llx %llx %llx %llx", static_cast<unsigned long long>(g_ownPed.a),
                 static_cast<unsigned long long>(g_ownPed.b), static_cast<unsigned long long>(g_modelPed.a),
                 static_cast<unsigned long long>(g_modelPed.b), static_cast<unsigned long long>(g_ownKey),
                 static_cast<unsigned long long>(g_modelKey));
    SetEnvironmentVariableW(kEnvVar, g_ownPed.valid() ? v : nullptr);
}

// Marks P as parked by a swap under way, so a plugin reload in the middle of it can unpark P (see recall).
void markParking(Ped p) {
    wchar_t v[80] = L"";
    if (p.valid())
        swprintf(v, 80, L"%llx %llx", static_cast<unsigned long long>(p.a), static_cast<unsigned long long>(p.b));
    SetEnvironmentVariableW(kParkingVar, p.valid() ? v : nullptr);
}

bool viceMenuChanged() {
    wchar_t v[8];
    return GetEnvironmentVariableW(kViceMenuVar, v, 8) > 0;
}

// Parked: hidden, not solid, held where it is, unhurt.
void park(Ped p, bool on) {
    ENTITY::SET_ENTITY_VISIBLE(p, !on);
    ENTITY::SET_ENTITY_COLLISION(p, !on, !on, FALSE);
    ENTITY::FREEZE_ENTITY_POSITION(p, on);
    ENTITY::SET_ENTITY_INVINCIBLE(p, on);
}

void deletePed(Ped p) {
    if (ENTITY::DOES_ENTITY_EXIST(p)) ENTITY::DELETE_ENTITY(reinterpret_cast<Any>(&p));
}

// The game clears away a ped nobody keeps, and the own character is nobody's once the player has left it. One that is
// kept already (by the game's scripts) is left as it is.
void keep(Ped p) {
    const bool theirs = ENTITY::IS_ENTITY_A_MISSION_ENTITY(p) != FALSE;
    if (!theirs) ENTITY::SET_ENTITY_AS_MISSION_ENTITY(p, TRUE, FALSE), g_kept = true;
    g_parkedSince = GetTickCount64();
    logLine(theirs ? "VicePeds: your own character waits: the game's scripts keep it" : "VicePeds: your own character waits: kept by VicePeds");
}

// Another body of the own character's model: when the game removed the parked one it may have made its own lead anew.
Ped ownElsewhere() {
    static Entity all[1024];
    const HMODULE hook = GetModuleHandleW(L"ViceHook.dll");  // looked up: an older ViceHook may not have it
    const auto list = hook ? reinterpret_cast<int (*)(int, Entity*, int)>(GetProcAddress(hook, "worldGetAll")) : nullptr;
    const int n = list ? std::min(list(VH_WORLD_PEDS, all, 1024), 1024) : 0;
    Ped found{};
    for (int i = 0; i < n; i++) {
        const Ped p{all[i].a, all[i].b};
        if (same(p, me()) || same(p, g_modelPed) || !still(p, g_ownKey) || ENTITY::IS_ENTITY_DEAD(p)) continue;
        if (ENTITY::IS_ENTITY_A_MISSION_ENTITY(p)) return p;  // the game's scripts keep it: the lead, not a passer-by
        if (!found.valid()) found = p;
    }
    return found;
}

// The game gave the player another ped since the change (a save load, a mission): nothing to undo, so the own
// character and the model's ped are let go and forgotten. The own character is unparked when it is still where it was
// parked, or when the game has shown it again. When the game has moved it and keeps it hidden, the game has taken it
// in hand (it keeps the lead who is off duty hidden far away, at (4000, 4000, 2500), docs/research/player-model.md in
// ViceHook): unfreezing it there would drop it from the sky, so only what the game may not undo is put back (solid,
// can be hurt), and the game shows and frees it when it brings it back. The model's ped is the game's to clear away.
bool forgetIfReplaced() {
    if (!g_ownPed.valid() || same(me(), g_modelPed)) return false;
    const Ped own = g_ownPed;
    Ped model = g_modelPed;
    const bool ownThere = still(own, g_ownKey), known = g_parkedKnown, kept = g_kept;
    const Vector3 parked = g_parkedAt;
    clearState();
    remember();
    if (ownThere) {
        const Vector3 at = ENTITY::GET_ENTITY_COORDS(own, FALSE);
        const float dx = at.x - parked.x, dy = at.y - parked.y, dz = at.z - parked.z;
        const bool moved = !known || dx * dx + dy * dy + dz * dz > 25.f;  // over 5 m from where it was parked
        if (!moved || ENTITY::IS_ENTITY_VISIBLE(own)) {
            park(own, false);
        } else {
            ENTITY::SET_ENTITY_COLLISION(own, TRUE, TRUE, FALSE);
            ENTITY::SET_ENTITY_INVINCIBLE(own, FALSE);
            logLine("VicePeds: the game moved your own character and keeps it hidden: it is the game's to show again");
        }
        Ped free = own;
        if (kept && !same(own, me())) ENTITY::SET_PED_AS_NO_LONGER_NEEDED(reinterpret_cast<Any>(&free));  // as it was before
    }
    if (model.valid() && ENTITY::DOES_ENTITY_EXIST(model)) ENTITY::SET_PED_AS_NO_LONGER_NEEDED(reinterpret_cast<Any>(&model));
    return true;
}

bool switchTo(Ped p) {
    BOOL said = vh::invoke<BOOL>(kChangePlayerPed, PLAYER::GET_PLAYER_INDEX(), p, FALSE, TRUE, FALSE);
    for (int i = 0; i < 10 && !same(me(), p); i++) WAIT(0);
    if (!same(me(), p)) {
        char l[112];
        snprintf(l, sizeof(l), "VicePeds: CHANGE_PLAYER_PED returned %d and the player ped did not change", said);
        logLine(l);
        return false;
    }
    return true;
}

// Reasons not to swap now, shared by changeTo and backToOwn. Notifies and returns true when one applies.
bool refuse() {
    if (!available()) return notifyf("This game build has no CHANGE_PLAYER_PED"), true;
    // Two plugins each keeping their own "own character" would lose it: one swap tool at a time.
    if (viceMenuChanged()) return notifyf("Go back to your own character in ViceMenu first"), true;
    // During a load or a transition there is no player ped: forgetIfReplaced would drop the own character.
    if (!me().valid()) return notifyf("Wait until you're in control."), true;
    // While dead the game's respawn works on this ped: deleting it is not safe.
    if (ENTITY::IS_ENTITY_DEAD(me())) return notifyf("Wait until you're back on your feet."), true;
    if (myVehicle().valid()) return notifyf("Please exit the vehicle first."), true;
    return false;
}

}  // namespace

bool available() { return nativeExists(kChangePlayerPed) != FALSE; }

void recall() {
    wchar_t v[160];
    unsigned long long n[6];
    if (GetEnvironmentVariableW(kEnvVar, v, 160) &&
        swscanf_s(v, L"%llx %llx %llx %llx %llx %llx", &n[0], &n[1], &n[2], &n[3], &n[4], &n[5]) == 6) {
        g_ownPed = {n[0], n[1]};
        g_modelPed = {n[2], n[3]};
        g_ownKey = n[4];
        g_modelKey = n[5];
    }
    // A reload during a swap ended it half way: the ped it parked may still be the player's, invisible and frozen.
    if (GetEnvironmentVariableW(kParkingVar, v, 80) && swscanf_s(v, L"%llx %llx", &n[0], &n[1]) == 2) {
        Ped parked{n[0], n[1]};
        if (same(me(), parked)) park(parked, false);
        markParking(Ped{});
    }
}

bool noWayBack() { return g_noWay && isChanged(); }

uint64_t currentModelKey() { return modelOf(me()); }

uint64_t lastKey() { return g_lastKey; }
const char* lastName() { return g_lastName; }

void driverSeat() {
    static Vehicle seen{};
    static ULONGLONG since = 0;
    static int tries = 0;
    const Vehicle v = isChanged() ? myVehicle() : Vehicle{};
    if (!v.valid()) {
        seen = Vehicle{}, tries = 0;
        return;
    }
    const ULONGLONG now = GetTickCount64();
    if (!same(v, seen)) seen = v, since = now, tries = 0;
    int seat = -2;  // where you sit: -1 behind the wheel, 0 and up the others, -2 not in yet
    for (int s = -1; s < 8 && seat == -2; s++)
        if (same(VEHICLE::GET_PED_IN_VEHICLE_SEAT(v, s), me())) seat = s;
    if (seat < 0 || !VEHICLE::IS_VEHICLE_SEAT_FREE(v, -1)) {  // driving, still getting in, or somebody drives (a taxi)
        since = now;
        return;
    }
    if (tries >= 3 || now - since < 800) return;  // a moment for a driver of the game's own to get in
    PED::SET_PED_INTO_VEHICLE(me(), v, -1);
    since = now, tries++;
    char l[120];
    snprintf(l, sizeof(l), "VicePeds: the game seated you in seat %d with the wheel free: behind the wheel now: %d", seat,
             same(VEHICLE::GET_PED_IN_VEHICLE_SEAT(v, -1), me()) ? 1 : 0);
    logLine(l);
}

void catchFall() {
    if (!g_placed.valid()) return;
    const ULONGLONG now = GetTickCount64();
    if (now - g_placedSince > 2000 || !same(me(), g_placed) || myVehicle().valid() || ENTITY::IS_ENTITY_DEAD(g_placed)) return void(g_placed = Ped{});
    const Vector3 at = ENTITY::GET_ENTITY_COORDS(g_placed, FALSE);
    const float dx = at.x - g_placedAt.x, dy = at.y - g_placedAt.y;
    if (g_placedAt.z - at.z < 1.5f || dx * dx + dy * dy > 1) return;  // standing, or gone down some step or slope on foot
    if (++g_caught > 3) return void(g_placed = Ped{});
    ENTITY::SET_ENTITY_COORDS(g_placed, {g_placedAt.x, g_placedAt.y, g_placedAt.z + static_cast<float>(g_caught - 1)}, FALSE, FALSE, FALSE, FALSE, -1.0f);
    g_placedSince = now;
    logLine("VicePeds: you dropped through the ground after the change: put back, a little higher");
}

void ownCar() {
    static ULONGLONG next = 0;
    const ULONGLONG now = GetTickCount64();
    if (now < next) return;
    next = now + 1000;
    if (!isChanged()) {  // yourself: note the car you use
        const Vehicle v = PLAYER::GET_PLAYERS_LAST_VEHICLE();
        if (v.valid()) g_ownCar = v;
        return;
    }
    if (!g_ownCar.valid() || !ENTITY::DOES_ENTITY_EXIST(g_ownCar)) return;
    const int was = VEHICLE::GET_VEHICLE_DOOR_LOCK_STATUS(g_ownCar);
    static int told = -1;
    if (was != told) {
        char l[96];
        snprintf(l, sizeof(l), "VicePeds: your own car: door lock state %d while you are another character", was);
        logLine(l);
        told = was;
    }
    if (was > 1) VEHICLE::SET_VEHICLE_DOORS_LOCKED(g_ownCar, 1);
}

bool isChanged() { return g_ownPed.valid() && same(me(), g_modelPed); }

bool hasOwn() { return g_ownPed.valid(); }

bool inVehicle() { return myVehicle().valid(); }

void tidy() {
    if (!g_ownPed.valid()) return;
    const Ped now = me();
    if (same(now, g_modelPed)) {  // still the model: where the own character is parked, once (after a reload too)
        if (!g_parkedKnown && still(g_ownPed, g_ownKey)) g_parkedAt = ENTITY::GET_ENTITY_COORDS(g_ownPed, FALSE), g_parkedKnown = true;
        g_awaySince = 0;
        if (g_parkedSince && !still(g_ownPed, g_ownKey)) {
            char l[200];
            snprintf(l, sizeof(l), "VicePeds: the game removed your own character %.1f s after you left it (kept by VicePeds: %d); another one of it in the world: %d",
                     static_cast<double>(GetTickCount64() - g_parkedSince) / 1000, g_kept ? 1 : 0, ownElsewhere().valid() ? 1 : 0);
            logLine(l);
            g_parkedSince = 0;
        }
        return;
    }
    if (!now.valid() || STREAMING::IS_PLAYER_SWITCH_IN_PROGRESS() || !CAM::IS_SCREEN_FADED_IN()) {
        g_awaySince = 0;
        return;
    }
    const ULONGLONG at = GetTickCount64();
    if (!g_awaySince) g_awaySince = at;
    if (at - g_awaySince < 2000) return;  // settled for 2 s
    g_awaySince = 0;
    if (forgetIfReplaced()) logLine("VicePeds: the game put you in another character (a mission's switch, a load): VicePeds let go of the one it parked");
}

static bool become(uint64_t modelKey, const char* name, bool again, bool quiet);
bool changeTo(uint64_t modelKey, const char* name, bool quiet) { return become(modelKey, name, false, quiet); }
int bodies() { return g_bodies; }
void noHelmet() {
    // PED::_OVERRIDE_PED_CAN_WEAR_HELMET and ..._CAN_REMOVE_HELMET (names from rage.tools; each sets or clears one mark on that ped, read in 1.0.2.1)
    static const bool can = nativeExists(0x4B847FD75D0C01AAull) && nativeExists(0x0F03683D848CC760ull);
    if (!can || !isChanged()) return;
    vh::invoke<void>(0x4B847FD75D0C01AAull, g_modelPed, FALSE);
    vh::invoke<void>(0x0F03683D848CC760ull, g_modelPed, FALSE);
}
bool renew() {
    if (!isChanged() || !g_lastKey || currentModelKey() != g_lastKey) return false;
    const std::string name = g_lastName;
    return become(g_lastKey, name.c_str(), true, true);
}

static bool become(uint64_t modelKey, const char* name, bool again, bool quiet) {
    if (refuse()) return false;
    // From now on the game's saves wait: one made as the model would have no lead in it (saves.h).
    saves::holdNow();
    // The game's saves read the player some frames after they are queued: one queued or running now would take the model.
    if (saves::busy()) return notifyf("Game is saving. Try again in a moment."), false;
    forgetIfReplaced();
    if (modelKey == currentModelKey() && !again) return notifyf("You are already %s.", name), false;
    // Picking the own character's model goes back to the own character instead of making a copy of it.
    if (g_ownPed.valid() && still(g_ownPed, g_ownKey) && g_ownKey == modelKey) return backToOwn();

    Ped cur = me();
    uint64_t curKey = currentModelKey();
    Vector3 at = ENTITY::GET_ENTITY_COORDS(cur, FALSE);
    float heading = ENTITY::GET_ENTITY_HEADING(cur);
    const bool ground = !ENTITY::IS_ENTITY_IN_AIR(cur);
    if (!g_ownPed.valid()) g_fighter = fighterOf(cur);
    markParking(cur);
    park(cur, true);  // out of the new ped's way
    if (!g_ownPed.valid()) g_parkedAt = at, g_parkedKnown = true;  // the own character is parked here (tidy)
    Ped e{};
    // A new ped comes about a metre above the place it is given (as with SET_ENTITY_COORDS), and dropping from there made the camera hop.
    if (!spawnPed(modelKey, {at.x, at.y, at.z - 1}, heading, &e)) {
        park(cur, false);
        markParking(Ped{});
        return notifyf("The game refused %s (ViceHook.log says why)", name), false;
    }
    const float cameAt = ENTITY::GET_ENTITY_COORDS(e, FALSE).z - at.z;
    place(e, at);
    // Again: a save a game script queued on another thread as the hold went on shows by now (spawnPed waits frames).
    if (saves::busy()) {
        deletePed(e);
        park(cur, false);
        if (!g_ownPed.valid()) g_parkedKnown = false;
        markParking(Ped{});
        return notifyf("Game is saving. Try again in a moment."), false;
    }
    // ViceHook 0.9.0's spawnPed leaves the new ped hidden: it exists but isn't drawn (IS_ENTITY_VISIBLE is false).
    // Shown here until ViceHook ships the fix (github.com/0x000NULL/vicehook/pull/28). Harmless once it does.
    ENTITY::SET_ENTITY_VISIBLE(e, TRUE);
    // your side, as Kerosene does it (asplayer.cpp): a new ped is made in its model's group, a stranger to your things.
    const Hash side = PED::GET_PED_RELATIONSHIP_GROUP_HASH(cur), home = PED::GET_PED_RELATIONSHIP_GROUP_DEFAULT_HASH(cur);
    if (side) PED::SET_PED_RELATIONSHIP_GROUP_HASH(e, side);
    if (home) PED::SET_PED_RELATIONSHIP_GROUP_DEFAULT_HASH(e, home);
    if (!switchTo(e)) {
        deletePed(e);
        park(cur, false);
        markParking(Ped{});
        return notifyf("The game would not let you be %s", name), false;
    }
    ENTITY::SET_ENTITY_VISIBLE(e, TRUE);  // again once it is the player's ped, in case the switch kept it hidden
    if (!g_ownPed.valid()) {  // first change: keep the own character, parked
        g_ownPed = cur;
        g_ownKey = curKey;
        keep(cur);
    } else {
        deletePed(cur);  // a later change: cur is the last model's ped
    }
    g_modelPed = e;
    g_bodies++;
    place(e, at);  // again: what it did before it was the player doesn't count
    placed(e, at, ground);
    fightLike(e, g_fighter);
    noHelmet();
    {
        char h[100];
        snprintf(h, sizeof(h), "VicePeds: the new body came %.2f m from its place, now %.2f m", cameAt, ENTITY::GET_ENTITY_COORDS(e, FALSE).z - at.z);
        logLine(h);
    }
    if (still(g_ownPed, g_ownKey)) {   // the flags your own character has otherwise, for finding what else the game goes by
        std::string flags;
        for (int f = 0; f < 1116; f++) {
            const bool a = PED::GET_PED_CONFIG_FLAG(g_ownPed, f) != FALSE, b = PED::GET_PED_CONFIG_FLAG(e, f) != FALSE;
            if (a != b) flags += " " + std::to_string(f) + (a ? "=1" : "=0");
        }
        logLine(("VicePeds: flags your own character has otherwise:" + flags).c_str());
    }
    g_lastKey = modelKey;
    snprintf(g_lastName, sizeof(g_lastName), "%.79s", name);
    g_modelKey = modelKey;
    remember();
    markParking(Ped{});
    char l[200];
    snprintf(l, sizeof(l), "VicePeds: you are now %.80s: asked for %016llx, the game says %016llx", name,
             static_cast<unsigned long long>(modelKey), static_cast<unsigned long long>(currentModelKey()));
    logLine(l);
    if (quiet) return true;
    notifyf("You are now %s.", name);
    // A save from the pause menu can't be held back, and made now it wouldn't know your lead (saves.h). Once a session.
    static bool told = false;
    if (!told) notice((std::string("To save, switch back to ") + places::own() + " first.").c_str());
    told = true;
    return true;
}

bool backToOwn(bool quiet) {
    if (!g_ownPed.valid()) return notifyf("You are already %s.", places::own()), false;
    if (refuse()) return false;
    if (forgetIfReplaced()) return notifyf("You are already %s.", places::own()), false;
    Ped own = g_ownPed, cur = me();
    const bool gone = !still(own, g_ownKey);
    if (gone) own = ownElsewhere();
    // Not a new ped of the model: the lead is a part of the game's own (lead.h), and a save without it loads as the wrong one.
    const auto noWay = [] {
        g_noWay = true;
        return notice((std::string("Unable to switch back to ") + places::own() + ". Autosave is off until you load another save.").c_str()), false;
    };
    if (!own.valid()) return noWay();
    const bool ground = !ENTITY::IS_ENTITY_IN_AIR(cur);
    const Vector3 stood = ENTITY::GET_ENTITY_COORDS(own, FALSE);
    const bool shown = ENTITY::IS_ENTITY_VISIBLE(own) != FALSE;
    place(own, ENTITY::GET_ENTITY_COORDS(cur, FALSE));
    ENTITY::SET_ENTITY_HEADING(own, ENTITY::GET_ENTITY_HEADING(cur));
    markParking(cur);
    park(cur, true);
    park(own, false);
    if (!switchTo(own)) {
        park(own, true);
        park(cur, false);
        markParking(Ped{});
        return notifyf("The game would not switch you back"), false;
    }
    if (gone && lead::noted()) {  // is it the lead, and not somebody who looks the same?
        for (int i = 0; i < 10 && !lead::real(); i++) WAIT(0);
        if (!lead::real() && switchTo(cur)) {
            park(cur, false);
            place(own, stood);  // back to where they were
            ENTITY::SET_ENTITY_VISIBLE(own, shown);
            markParking(Ped{});
            return noWay();
        }
    }
    if (gone) logLine("VicePeds: your own character was gone: you are the game's own one now");
    // while parked, your own character was nobody's and may have been given something to do; that would go on and
    // keep the controls from you (reported: no control until another mod cleared the tasks).
    TASK::CLEAR_PED_TASKS_IMMEDIATELY(own, FALSE, FALSE);
    placed(own, ENTITY::GET_ENTITY_COORDS(own, FALSE), ground);
    deletePed(cur);
    clearState();
    remember();
    markParking(Ped{});
    notice("");  // what it asked for is done
    if (!quiet) notifyf("Character switched to %s.", places::own());
    else logLine("VicePeds: back to your own character");
    return true;
}

}  // namespace swap
