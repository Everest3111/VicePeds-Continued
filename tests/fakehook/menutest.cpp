// Drives the built VicePeds.asi through its menu in a pretend game: playing as the new characters, the camera
// and movement that go with them, and the way back. menutest <VicePeds.asi>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <string>
#include "fakehook.h"

namespace {
constexpr uint64_t jason = 0xFBF1DAE41545B75Dull, optimus = 0x41938395c43c4a52ull, spider = 0x98abec4b79092d2full;
int bad;
std::wstring mods;  // a throwaway mods folder
void check(bool ok, const char* what) { printf("%s %s\n", ok ? "ok  " : "BAD ", what); if (!ok) ++bad, fake::print(); }
void write(const std::wstring& path, const std::string& text) {
    FILE* f = nullptr;
    if (_wfopen_s(&f, path.c_str(), L"wb") == 0) fwrite(text.data(), 1, text.size(), f), fclose(f);
}
void keys(std::initializer_list<DWORD> list) { for (DWORD k : list) fake::press(k); }
// Where the preview's frame has him: the heights on screen (0 top, 1 bottom) of his head and his feet, straight up from AT.
bool framed(uint64_t model, float height, float* head, float* feet, float* across) {
    Vector3 at, cam, to;
    if (!fake::find(model, &at, &cam, &to)) return false;
    at.z -= 1;  // his feet: the game tells where the hips are
    const float tanV = std::tan(20 * 3.14159265f / 180), aspect = 16.f / 9;  // 40 degrees
    Vector3 f{to.x - cam.x, to.y - cam.y, to.z - cam.z};
    const float l = std::sqrt(f.x * f.x + f.y * f.y + f.z * f.z);
    f = {f.x / l, f.y / l, f.z / l};
    const float rl = std::sqrt(f.x * f.x + f.y * f.y);
    const Vector3 r{f.y / rl, -f.x / rl, 0}, u{r.y * f.z, -r.x * f.z, r.x * f.y - r.y * f.x};
    for (int i = 0; i < 2; i++) {
        const Vector3 d{at.x - cam.x, at.y - cam.y, at.z + (i ? height : 0) - cam.z};
        const float depth = d.x * f.x + d.y * f.y + d.z * f.z;
        *(i ? head : feet) = .5f - (d.x * u.x + d.y * u.y + d.z * u.z) / depth / tanV / 2;
        *across = .5f + (d.x * r.x + d.y * r.y) / depth / tanV / aspect / 2;
    }
    return true;
}
// Both stand whole in the frame, the giant as tall on screen as the person.
int seePreview(const wchar_t* asi) {
    if (!LoadLibraryW(asi)) return 4;
    fake::frames(20);
    keys({VK_F3, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_RETURN});
    const struct { uint64_t model; float height; const char* name; } who[] = {{optimus, 9.15f, "Optimus Prime"}, {spider, 1.92f, "Spider-Man"}};
    for (const auto& w : who) {
        fake::frames(300);
        float head = 0, feet = 0, across = 0;
        check(framed(w.model, w.height, &head, &feet, &across), w.name);
        printf("    head %.2f, feet %.2f of the screen's height, %.2f across\n", head, feet, across);
        check(head > .128f && feet < .825f && head < feet, "whole, inside the frame");
        check(feet - head > .45f, "and big in it");
        check(std::fabs(across - .67f) < .02f, "in the middle of it");
        check(fake::now().model == jason && fake::now().bodies == 2, "nobody else is there");
        fake::press(VK_DOWN);
    }
    printf(bad ? "BAD\n" : "all good\n");
    return bad ? 1 : 0;
}
void waitMs(int ms) { for (const ULONGLONG end = GetTickCount64() + ms; GetTickCount64() < end; Sleep(15)) fake::frames(1); }
// Optimus, from the search: it opens his page, where Play as is first (the menu closes on a pick by now).
void becomeOptimus() {
    keys({VK_F3, 'O', 'P', 'T', 'I', 'M', 'U', 'S'});
    fake::frames(30);
    keys({VK_RETURN});
    fake::frames(10);
    keys({VK_RETURN});
    fake::frames(20);
    if (fake::shows("Play as Optimus Prime") || fake::shows("Back to my own character")) keys({VK_F3});  // still open: closed
    fake::frames(5);
}
// The character switch from a custom character (GitHub issue 6), and the game's saves while you are one.
void switchAndSaves() {
    constexpr uint32_t wheelControl = 0x972F8D1E, switchControl = 0x970EED9E;  // INPUT_CHARACTER_WHEEL, INPUT_SWITCH_CHARACTER
    constexpr uint64_t lucia = 0x6B13B6B43F959856ull;
    fake::said("");
    fake::autosaving(true);
    becomeOptimus();
    check(fake::now().model == jason && fake::said("Game is saving. Try again in a moment."), "while the game is saving there is no swap");
    fake::autosaving(false);
    becomeOptimus();
    check(fake::now().model == optimus && fake::said("You are now Optimus Prime."), "Optimus again, from the search");
    fake::disabled(0);
    fake::frames(10);
    const int wheelOff = fake::disabled(wheelControl);
    fake::frames(10);
    check(wheelOff == 0 && fake::disabled(switchControl) >= 10, "as another character the wheel opens, only the switch in it is off");
    fake::wheel(true, false);
    fake::frames(3);
    fake::wheel(false, false);
    fake::frames(10);
    check(fake::now().model == optimus, "a tap of the wheel changes nothing");
    fake::said("");
    fake::wheel(true, false);
    waitMs(700);
    check(fake::now().model == optimus && !fake::said("Character switched to Jason or Lucia."), "holding it changes nobody");
    fake::pick(true);
    waitMs(400);
    fake::pick(false);
    check(fake::now().model == jason && fake::said("Character switched to Jason or Lucia."), "picking somebody in it: back to your own character first");
    fake::disabled(0);
    fake::frames(10);
    check(fake::disabled(wheelControl) == 0, "and the wheel is the game's again, to switch from there");
    fake::wheel(false, false);
    fake::frames(5);

    becomeOptimus();
    check(fake::now().model == optimus, "Optimus again");
    fake::padBlocks();
    fake::wheel(false, true);
    fake::frames(3);
    check(fake::padBlocks() == 0 && fake::now().model == optimus, "the pad's wheel button: the game gets the d-pad");
    waitMs(400);
    check(fake::now().model == optimus, "holding it changes nobody either");
    fake::pick(true);
    waitMs(400);
    fake::pick(false);
    check(fake::now().model == jason, "picking brings you back too");
    fake::wheel(false, false);
    fake::frames(5);
    fake::padBlocks();
    fake::frames(5);
    check(fake::padBlocks() == 0, "then the d-pad is the game's again");

    becomeOptimus();
    fake::said("");
    fake::vehicle(true);
    fake::wheel(true, false);
    fake::pick(true);
    waitMs(400);
    check(fake::now().model == optimus && fake::said("To switch characters, please exit the vehicle first."), "in a vehicle: no going back, and it says why");
    waitMs(300);
    check(!fake::said("To switch characters, please exit the vehicle first."), "once, not every frame");
    fake::vehicle(false);
    waitMs(300);
    check(fake::now().model == optimus, "not again in the same press");
    fake::pick(false);
    fake::frames(5);
    fake::pick(true);
    waitMs(400);
    fake::pick(false);
    check(fake::now().model == jason, "out of it, picking again brings you back");
    fake::wheel(false, false);
    fake::frames(5);

    becomeOptimus();
    fake::switchUnderWay(true);
    fake::frames(5);
    check(fake::now().model == jason, "a switch the game starts itself: back to your own character first");
    fake::switchUnderWay(false);
    fake::frames(5);

    const int before = fake::saves();
    becomeOptimus();
    fake::frames(3);
    check(fake::holding(), "the game's saves wait while you are another character");
    check(!fake::said("To save, switch back to Jason or Lucia first."), "the word about pause menu saves isn't said again");
    fake::wantSave();
    fake::frames(3);
    check(fake::now().model == jason && fake::said("Game is saving. Switching back to Jason or Lucia momentarily."), "a save waits: you go back to your own character for it");
    fake::frames(3);
    check(fake::saves() == before + 1 && !fake::holding(), "and it is made, as you");
    becomeOptimus();
    fake::vehicle(true);
    fake::said("");
    fake::wantSave();
    fake::frames(5);
    check(fake::now().model == optimus && fake::said("Game wants to save. Please exit the vehicle first.") &&
          fake::saves() == before + 1, "in a vehicle the save waits");
    fake::vehicle(false);
    fake::frames(5);
    check(fake::now().model == jason && fake::saves() == before + 2 && !fake::showsPart("Game wants to save"), "and is made once you are out, the message goes");

    // Settings -> When the game autosaves (GitHub issue 3): there and back, or stay and skip it.
    const auto next = [](const char* now) {
        float x = 0, y = 0;
        keys({VK_F3, VK_END, VK_RETURN});
        check(fake::where("When the game autosaves", &x, &y), "Settings has When the game autosaves");
        fake::mouse(x + .02f, y, 0, 1);
        fake::mouse(x + .02f, y, 0, 0);
        fake::frames(5);
        check(fake::shows(now), now);
        keys({VK_F3});
    };
    waitMs(5500);
    check(fake::now().model == optimus && fake::saves() == before + 2, "nothing set: after the autosave you are the character again");
    next("Stay, skip the save");
    fake::said("");
    fake::wantSave();
    fake::frames(5);
    const ULONGLONG cardAt = GetTickCount64();
    check(fake::now().model == optimus && fake::holding() && fake::said("Autosave skipped. (F3 > Settings to turn back on)"), "skipped: you stay who you are and are told");
    fake::said("");
    fake::vehicle(true);
    fake::wantSave();
    fake::frames(5);
    check(fake::now().model == optimus && !fake::said("Autosave skipped. (F3 > Settings to turn back on)"), "in a vehicle too, and told only once");
    fake::vehicle(false);
    fake::frames(5);
    check(fake::now().model == optimus && fake::saves() == before + 2, "no save was made, and none is left waiting");
    waitMs(static_cast<int>(cardAt + 9200 - GetTickCount64()));
    check(fake::showsPart("Autosave skipped"), "the message is still there after 9 seconds");
    waitMs(1500);
    check(!fake::showsPart("Autosave skipped"), "and gone after 10");
    fake::wantSave();
    fake::wantStorySave();
    fake::frames(6);
    check(fake::now().model == jason && fake::saves() == before + 3 && !fake::holding(), "a story save still takes you back to your own character");
    becomeOptimus();
    next("Switch and come back");
    fake::frames(3);
    fake::wantSave();
    fake::frames(6);
    check(fake::now().model == jason, "two choices: the next one is there and back again");
    waitMs(5500);
    check(fake::now().model == optimus, "and you are the character again after it");
    fake::frames(3);

    becomeOptimus();
    check(fake::now().model == optimus && !fake::standsFree(jason), "your own Jason waits hidden while you are Optimus");
    fake::gameMoves(lucia);
    waitMs(2600);
    check(fake::standsFree(jason), "the game put you in Lucia itself: your own Jason is shown and free to move again");

    // The game takes your own character in hand: it hides her far away, as it keeps the lead who is off duty.
    becomeOptimus();
    check(fake::now().model == optimus, "Optimus once more, from Lucia");
    fake::vehicle(true);
    fake::wantSave();
    fake::frames(3);
    const int made = fake::saves();
    check(fake::holding() && fake::now().model == optimus, "a save waits while you drive");
    fake::gameMoves(jason);
    fake::hideAway(lucia);
    fake::frames(3);
    check(fake::saves() == made && !fake::holding(), "the game moved you while its autosave waited: that one is dropped, nothing is held");
    fake::vehicle(false);
    waitMs(2600);
    bool visible = true, frozen = false;
    Vector3 at{};
    check(fake::parked(lucia, &visible, &frozen, &at) && !visible && frozen && at.z > 2000,
          "the game hid your own Lucia far away: she is left to the game, not dropped from the sky");
    becomeOptimus();
    check(fake::now().model == optimus, "and you can be someone else again from there");
}
}  // namespace

// The game removes your own character while you are another one (seen in the game, 2026-12-30).
void ownGone() {
    bool visible = false, frozen = false;
    Vector3 at{};
    fake::leads(true);
    keys({VK_F3, VK_HOME, VK_DOWN, VK_RETURN});  // Back to my own character, whoever that is by now
    fake::frames(20);
    const uint64_t own = fake::now().model;
    check(own != optimus, "yourself, to start with");
    const std::string noWayText = std::string("Unable to switch back to ") + (own == 0x6B13B6B43F959856ull ? "Lucia" : "Jason") + ". Autosave is off until you load another save.";
    const char* const noWay = noWayText.c_str();
    becomeOptimus();
    check(fake::now().model == optimus, "Optimus");
    fake::clearsAway(own, false);
    check(fake::parked(own, &visible, &frozen, &at), "the game clears away who nobody keeps: your own character stays");
    int made = fake::saves();
    fake::wantSave();
    fake::frames(6);
    check(fake::now().model == own && fake::saves() == made + 1, "and an autosave is made as you");
    waitMs(5500);
    check(fake::now().model == optimus, "then Optimus again");

    const int others = fake::howMany(optimus) - 1;  // left over from before
    fake::clearsAway(own, true);
    fake::lookalike(own);
    fake::ownBody(own);
    made = fake::saves();
    fake::said("");
    fake::wantSave();
    fake::frames(30);
    check(fake::now().model == own && fake::now().visible && !fake::now().frozen && fake::now().at.z < 1000 && fake::saves() == made + 1,
          "gone all the same, but the game has you elsewhere: you are that one, here, and the save is made");
    check(fake::howMany(optimus) == others, "and Optimus is not left standing");
    waitMs(5500);
    check(fake::now().model == optimus, "then Optimus again, as always");

    fake::clearsAway(own, true);
    fake::lookalike(own);
    made = fake::saves();
    fake::said("");
    fake::wantSave();
    fake::frames(30);
    check(fake::now().model == optimus && fake::saves() == made && fake::said(noWay), "gone everywhere: no save is made as Optimus, and you are told");
    check(fake::parked(own, &visible, &frozen, &at) && visible && !frozen && at.x == 130, "somebody who only looks like you stays where they were");
    fake::wantSave();
    waitMs(2500);
    check(fake::saves() == made && !fake::said(noWay), "the next autosave isn't made either, without another word");
    keys({VK_F3, VK_HOME, VK_DOWN, VK_RETURN});
    fake::frames(20);
    check(fake::now().model == optimus && fake::said(noWay), "Back to my own character says so too");
    keys({VK_F3});
    if (fake::shows("Search characters")) keys({VK_F3});
    fake::gameMoves(own);  // you load a save
    waitMs(2600);
    fake::wantSave();
    fake::frames(6);
    check(!fake::holding() && fake::saves() == made + 1 && fake::now().model == own, "after a load all is as before: saves are made");
    fake::leads(false);
    becomeOptimus();
}
// Off a motorbike the game takes the helmet off with a whole other outfit, and that shows the wrong body (seen in the game, 2026-12-30).
void redressed() {
    fake::frames(5);
    check(fake::now().model == optimus, "Optimus, dressed as made");
    check(fake::style() == 0xB0B0, "he fights like your own character");
    check(!fake::helmetAllowed(), "and gets no helmet on a motorbike");
    waitMs(1500);
    const uint64_t first = fake::handle();
    const int bodies = fake::now().bodies;
    fake::vehicle(true);
    fake::redress(false);
    waitMs(700);
    check(fake::handle() == first, "a helmet on the bike changes nothing");
    fake::redress(true);
    waitMs(700);
    check(fake::handle() == first && !fake::now().visible, "still in the seat, and the look can't be put back: nobody sees the wrong body");
    fake::said("");
    fake::vehicle(false);
    waitMs(400);
    const uint64_t second = fake::handle();
    check(!fake::helmetAllowed(), "nor does the new body");
    check(second != first && fake::now().model == optimus && fake::now().visible && !fake::now().frozen && fake::now().bodies == bodies,
          "off it, in other clothes: a new Optimus, dressed as made, and only the one");
    check(!fake::said("You are now Optimus Prime."), "without a word");
    waitMs(2500);
    check(fake::handle() == second, "and that is it");
    fake::outfits(true);
    fake::vehicle(true);
    fake::redress(true);
    fake::frames(4);
    check(!fake::now().visible, "in the seat: out of sight while the look is put back");
    fake::frames(12);
    check(fake::handle() == second && fake::now().visible && fake::dress() == 0, "and dressed again some frames later, the same body");
    waitMs(600);
    fake::vehicle(false);
    waitMs(600);
    check(fake::handle() == second && fake::now().visible, "and nothing more off it");
    fake::outfits(false);
    fake::helmetOff(true);
    fake::vehicle(true);
    fake::redress(false);
    fake::frames(6);
    check(fake::dress() == 0 && fake::now().visible && fake::handle() == second, "a helmet that comes off is taken off on the bike");
    fake::helmetOff(false);
    fake::vehicle(false);
    // From one straight to another (seen in the game, 2026-12-30: the new one was held against the last one's clothes, hidden and made again).
    waitMs(1300);
    keys({VK_F3, 'S', 'P', 'I', 'D', 'E', 'R'});
    fake::frames(30);
    keys({VK_RETURN});
    fake::frames(10);
    keys({VK_RETURN});
    fake::frames(20);
    if (fake::shows("Play as Spider-Man") || fake::shows("Back to my own character")) keys({VK_F3});
    const uint64_t other = fake::handle();
    check(fake::now().model == spider && other != second, "straight to Spider-Man");
    bool seen = true;
    for (int i = 0; i < 15; i++) waitMs(100), seen = seen && fake::now().visible;
    check(seen && fake::handle() == other && fake::now().model == spider, "he stays, in sight all along and in the same body");
    becomeOptimus();
    const uint64_t again = fake::handle();
    for (int i = 0; i < 15; i++) waitMs(100), seen = seen && fake::now().visible;
    check(seen && fake::handle() == again && again != other && fake::now().model == optimus, "and so does Optimus, straight back");
    fake::redress(false);
    waitMs(700);
    check(fake::handle() == again, "a hat alone changes nothing on foot either");
    keys({VK_F3, VK_HOME, VK_DOWN, VK_RETURN});
    fake::frames(20);
    const uint64_t own = fake::handle();
    check(fake::now().model != optimus, "back to your own character still works");
    check(fake::helmetAllowed(), "who may wear a helmet as always");
    waitMs(1500);
    fake::redress(true);
    waitMs(1500);
    check(fake::handle() == own, "whose clothes are your own business");
    becomeOptimus();
}
// The menu's sounds, and the one switch it shares with ViceDynamics.
void soundsAndClean() {
    const std::wstring ini = mods + L"VicePeds.ini", folder = mods + L"VicePeds\\sounds\\", other = mods + L"ViceDynamics.asi";
    float x = 0, y = 0;
    const auto heard = [](const char* want, const char* what) {
        const std::string got = fake::heard();
        if (got != want) printf("    heard \"%s\"\n", got.c_str());
        check(got == want, what);
    };
    const auto click = [&](const char* row) {
        if (!fake::where(row, &x, &y)) return false;
        fake::mouse(x + .02f, y, 0, 1);
        fake::mouse(x + .02f, y, 0, 0);
        fake::frames(20);
        return true;
    };
    fake::heard();
    keys({VK_F3, VK_END, VK_RETURN});
    fake::frames(20);
    heard("", "no sound files: a quiet menu");
    check(!fake::shows("Menu sounds"), "and no switch for them");
    keys({VK_F3});
    CreateDirectoryW(folder.c_str(), nullptr);
    for (const wchar_t* n : {L"nav", L"page", L"play", L"open", L"close"}) write(folder + n + L".wav", "x");
    keys({VK_F3});
    heard("open ", "opening");
    keys({VK_HOME});
    fake::heard();
    keys({VK_DOWN});
    heard("nav ", "a row down");
    keys({VK_HOME, VK_HOME});
    heard("nav ", "back up; at the end of the list nothing more");
    keys({VK_UP, VK_RETURN});
    fake::frames(20);
    check(fake::shows("Close after picking"), "up from the first row: the last one, Settings");
    keys({VK_HOME, VK_UP});
    fake::heard();
    keys({VK_END});
    heard("", "and on its pages too");
    keys({VK_DOWN});
    fake::heard();
    keys({VK_HOME});
    heard("", "down from their last row: the first");
    keys({VK_F3, VK_F3, VK_HOME, VK_UP, VK_DOWN});
    fake::frames(5);
    fake::heard();
    keys({VK_HOME});
    heard("", "down from the last row: the first");
    // The pad's d-pad held: it goes on by itself, and stops at the end.
    const auto steps = [](int ms) {
        waitMs(ms);
        const std::string s = fake::heard();
        return static_cast<int>(std::count(s.begin(), s.end(), ' '));
    };
    fake::hold(VK_GAMEPAD_DPAD_DOWN, true);
    const int soon = steps(200), then = steps(500);
    printf("    held down: %d steps in 0.2 s, %d in the next 0.5 s\n", soon, then);
    check(soon == 1 && then >= 2 && then <= 6, "d-pad down held: one step, and after a moment one after the other");
    steps(3000);
    check(steps(400) >= 5, "past the last row it goes on at the first, round and round");
    fake::hold(VK_GAMEPAD_DPAD_DOWN, false);
    keys({VK_END, VK_RETURN});
    fake::frames(20);
    check(fake::shows("Close after picking"), "let go, the end is Settings");
    keys({VK_BACK});
    fake::heard();
    fake::hold(VK_GAMEPAD_DPAD_UP, true);
    check(steps(700) >= 3, "d-pad up too");
    fake::hold(VK_GAMEPAD_DPAD_UP, false);
    waitMs(100);
    fake::heard();
    check(steps(600) == 0, "let go: it stops");
    keys({VK_HOME});
    keys({VK_END});
    fake::heard();
    keys({VK_RETURN});
    heard("page ", "into a page");
    keys({VK_BACK});
    heard("page ", "and out of it");
    keys({VK_RETURN});
    fake::frames(20);
    fake::heard();
    keys({VK_F3});
    heard("close ", "closing");
    keys({VK_F3, VK_END, VK_RETURN});
    fake::frames(20);
    check(click("Menu sounds") && GetPrivateProfileIntW(L"menu", L"sounds", 1, ini.c_str()) == 0, "Menu sounds: off, and kept");
    fake::heard();
    keys({VK_DOWN, VK_UP, VK_F3, VK_F3, VK_END, VK_RETURN});
    fake::frames(20);
    heard("", "then it is quiet");
    click("Menu sounds");
    fake::heard();
    keys({VK_F3});
    heard("close ", "and on again");

    // ViceDynamics comes: its Stay Clean and Keep my character clean are one switch.
    wchar_t self[MAX_PATH];
    GetModuleFileNameW(GetModuleHandleW(L"ViceHook.dll"), self, MAX_PATH);
    CopyFileW(self, other.c_str(), FALSE);
    const HMODULE vd = LoadLibraryW(other.c_str());
    const auto vdClean = vd ? reinterpret_cast<int (*)(int)>(GetProcAddress(vd, "viceDynamicsStayClean")) : nullptr;
    check(vdClean != nullptr, "a stand-in for ViceDynamics");
    if (!vdClean) return;
    const auto cleansIn = [](int ms) { fake::cleans(); for (const ULONGLONG end = GetTickCount64() + ms; GetTickCount64() < end; Sleep(15)) fake::frames(1); return fake::cleans(); };
    const auto kept = [&] { return GetPrivateProfileIntW(L"menu", L"keep_clean", 1, ini.c_str()); };
    vdClean(0);
    cleansIn(1300);
    check(cleansIn(2300) == 0, "off in ViceDynamics: off here too");
    cleansIn(4500);
    check(kept() == 0, "and kept");
    vdClean(1);
    cleansIn(1300);
    check(cleansIn(2300) >= 2, "on in ViceDynamics: on here too");
    keys({VK_F3, VK_END, VK_RETURN});
    fake::frames(20);
    const bool there = click("Keep my character clean");
    check(there && (vdClean(-1) & 1) == 0 && kept() == 0, "switched off here: off in ViceDynamics");
    click("Keep my character clean");
    check((vdClean(-1) & 1) == 1 && kept() == 1, "and on again in both");
    click("Keep my character clean");
    keys({VK_F3});
    vdClean(10);
    vdClean(1);
    cleansIn(1300);
    check((vdClean(-1) & 1) == 0 && kept() == 0, "ViceDynamics without its page: ours counts");
    FreeLibrary(vd);
    DeleteFileW(other.c_str());
    for (const wchar_t* n : {L"nav", L"page", L"play", L"open", L"close"}) DeleteFileW((folder + n + L".wav").c_str());
    RemoveDirectoryW(folder.c_str());
}
// The game asks for an autosave as often as once a minute: after a switch for one the next are skipped for 5 minutes.
int seeLimit(const wchar_t* asi) {
    if (!LoadLibraryW(asi)) return 4;
    fake::frames(20);
    becomeOptimus();
    waitMs(500);
    const ULONGLONG at = GetTickCount64();
    check(fake::showsPart("To save, switch back"), "the word about pause menu saves is up");
    fake::vehicle(true);
    fake::wantSave();
    waitMs(1000);
    check(fake::showsPart("To save, switch back") && !fake::showsPart("Game wants to save"), "a second message waits, the first stays up");
    waitMs(static_cast<int>(at + 8500 - GetTickCount64()));
    check(fake::showsPart("To save, switch back"), "for its whole time");
    waitMs(3000);
    check(!fake::showsPart("To save, switch back") && fake::showsPart("Game wants to save"), "then it is the second one's turn");
    const int before = fake::saves();
    fake::vehicle(false);
    fake::frames(6);
    check(fake::now().model == jason && fake::saves() == before + 1, "the first autosave: your own character, and it is made");
    waitMs(5500);
    check(fake::now().model == optimus, "then Optimus again");
    // Two messages at once take turns: the pause menu's word, still up from the first Play as, then the vehicle's.
    fake::vehicle(true);
    fake::wantStorySave();
    waitMs(300);
    const bool first = fake::showsPart("To save, switch back"), second = fake::showsPart("Game wants to save");
    check(!first && second, "going back took the first message off: the vehicle's is up");
    fake::vehicle(false);
    fake::frames(6);
    check(!fake::showsPart("Game wants to save"), "and goes when it is done");
    becomeOptimus();
    fake::said("");
    for (int i = 0; i < 3; i++) fake::wantSave(), fake::frames(6), waitMs(600);
    check(fake::now().model == optimus && fake::saves() == before + 2 && !fake::said("Game is saving. Switching back to Jason or Lucia momentarily."),
          "the next ones soon after: skipped, you stay who you are");
    const float height = fake::now().at.z;
    fake::wantStorySave();
    fake::frames(6);
    check(fake::now().model == jason && fake::saves() == before + 3, "a story save still switches you");
    const float back = fake::now().at.z;
    becomeOptimus();
    printf("    height %.2f, back %.2f, changed again %.2f\n", height, back, fake::now().at.z);
    check(height == 31 && back == 31 && fake::now().at.z == 31, "after four changes you stand as high as at the start");
    waitMs(2300);
    fake::shift(0, -3);
    fake::frames(5);
    check(fake::now().at.z == 28, "long after a change a drop is your own");
    fake::shift(0, 3);
    fake::wantStorySave();
    fake::frames(6);
    fake::shift(0, -3);
    fake::frames(5);
    check(fake::now().at.z == 32, "through the ground right after a change: put back, a metre higher");
    fake::shift(0, -1);
    becomeOptimus();
    fake::shift(0, -4);
    fake::frames(5);
    check(fake::now().at.z == 32, "a character of your own too");
    fake::shift(5, -3);
    fake::frames(5);
    check(fake::now().at.z == 29, "down a slope while you walk: left alone");
    fake::shift(-5, 2);
    fake::wantStorySave();
    fake::frames(6);
    const auto click = [](const char* row) {
        float x = 0, y = 0;
        keys({VK_F3, VK_END, VK_RETURN});
        const bool there = fake::where(row, &x, &y);
        if (there) fake::mouse(x + .02f, y, 0, 1), fake::mouse(x + .02f, y, 0, 0);
        fake::frames(5);
        keys({VK_F3});
        return there;
    };
    const auto remindedOf = [] {  // someone else, with Stay, skip the save: is the skipped autosave told on the card?
        becomeOptimus();
        fake::wantSave();
        waitMs(400);
        const bool told = fake::showsPart("Autosave skipped");
        keys({VK_F3, VK_HOME, VK_DOWN, VK_RETURN});
        fake::frames(20);
        if (fake::shows("Search characters")) keys({VK_F3});
        return told;
    };
    check(click("When the game autosaves") && remindedOf(), "Notifications on: a skipped autosave is told");
    check(click("Notifications (Save warnings etc)") && !remindedOf(), "off: it isn't");
    check(click("When the game autosaves"), "Switch and come back");
    becomeOptimus();
    fake::toasted();
    becomeOptimus();
    fake::wantStorySave();
    fake::frames(6);
    check(fake::now().model == jason && !fake::showsPart("saving") && !fake::toasted(), "nor that the game is saving: a clean recording");
    check(click("When the game autosaves"), "Stay, skip the save again");
    becomeOptimus();
    fake::vehicle(true);
    fake::wantStorySave();
    waitMs(400);
    check(!fake::showsPart("Game wants to save") && !fake::toasted(), "off is off: not a single message");
    fake::vehicle(false);
    fake::frames(6);
    check(click("Notifications (Save warnings etc)") && remindedOf(), "on again");
    // Turning off the loading at the start asks first.
    const auto off = [] { return GetFileAttributesW((mods + L"Custom Characters\\loader\\off.txt").c_str()) != INVALID_FILE_ATTRIBUTES; };
    keys({VK_F3, VK_HOME, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_RETURN, VK_END});
    check(fake::shows("Load characters when the game starts"), "the switch for loading characters");
    keys({VK_RETURN});
    check(!off() && fake::shows("No, keep it on") && fake::shows("Yes, turn it off"), "pressed: it asks, nothing is off yet");
    keys({VK_RETURN});
    check(!off() && fake::shows("Load characters when the game starts"), "pressed again by accident: it stays on, and you are back");
    keys({VK_END, VK_RETURN, VK_DOWN, VK_BACK});
    check(!off() && fake::shows("Load characters when the game starts"), "going back leaves it on too");
    keys({VK_END, VK_RETURN, VK_DOWN, VK_RETURN});
    check(off() && fake::shows("Load characters when the game starts") && fake::said("The next start leaves your characters out"), "Yes turns it off");
    keys({VK_END, VK_RETURN});
    check(!off() && fake::said("The next start loads your characters") && !fake::shows("No, keep it on"), "and on again without a question");
    keys({VK_F3});
    printf(bad ? "BAD\n" : "all good\n");
    return bad ? 1 : 0;
}
int wmain(int argc, wchar_t** argv) {
    if (argc < 2 || argc > 4) return 2;
    const bool limit = argc == 4;    // any third and fourth: how often an autosave switches you, with the settings as they come
    const bool preview = argc == 3;  // any third word: the preview instead of the menu
    wchar_t temp[MAX_PATH];
    GetTempPathW(MAX_PATH, temp);
    mods = std::wstring(temp) + L"characterswap-menutest-" + std::to_wstring(GetCurrentProcessId()) + L"\\";
    for (const wchar_t* d : {L"", L"rpf", L"Custom Characters", L"Custom Characters\\loader"}) CreateDirectoryW((mods + d).c_str(), nullptr);
    const std::wstring asi = mods + L"VicePeds.asi", folder = mods + L"Custom Characters\\";
    if (!CopyFileW(argv[1], asi.c_str(), FALSE)) return 3;
    write(mods + L"VicePeds.ini", std::string("[menu]\r\nclose_on_pick=0\r\n") + (limit ? "" : "autosave_minutes=0\r\n") + "custom_camera=1\r\npreview=" + (preview ? "1" : "0") + "\r\n[movement]\r\nspeed=0\r\njump=0\r\n");
    write(folder + L"loader\\CustomCharacters.exe", "x");
    write(folder + L"loader\\list.txt", "41938395c43c4a52\t9.15\tOptimus Prime\tOptimus Prime.character\n98abec4b79092d2f\t1.92\tSpider-Man\tSpider-Man.character\n"
                                        "0000000000000bad\t1.80\tNobody\tNobody.character\n");
    // A model installed in Jason's place, 1.916 m, as the importer's installer writes it down.
    write(mods + L"rpf\\packs.rpf", "12345");
    WIN32_FILE_ATTRIBUTE_DATA a{};
    GetFileAttributesExW((mods + L"rpf\\packs.rpf").c_str(), GetFileExInfoStandard, &a);
    write(mods + L"VicePeds.camera", "1916 5 " + std::to_string(uint64_t(a.ftLastWriteTime.dwHighDateTime) << 32 | a.ftLastWriteTime.dwLowDateTime));

    fake::start(jason);
    if (preview) return seePreview(asi.c_str());
    if (limit) return seeLimit(asi.c_str());
    if (!LoadLibraryW(asi.c_str())) return printf("the plugin didn't load: error %lu\n", GetLastError()), 4;
    // The notice on loading in: not during the loading screen or in the dark, once, and again after the next load.
    const auto wait = [](int ms) { for (const ULONGLONG end = GetTickCount64() + ms; GetTickCount64() < end; Sleep(15)) fake::frames(1); };
    fake::screen(true, false);
    wait(1800);
    check(!fake::shows("VicePeds Continued"), "nothing while the game loads");
    fake::screen(false, true);
    wait(1800);
    check(!fake::shows("VicePeds Continued"), "nor while the screen is black");
    fake::screen(false, false);
    wait(2200);
    check(fake::shows("VicePeds Continued") && fake::shows("F3") && fake::shows("to open the menu"), "then the mod's name and the menu key");
    wait(9000);
    check(!fake::shows("VicePeds Continued"), "which goes away by itself");
    fake::screen(false, true);
    wait(300);
    fake::screen(false, false);
    wait(2200);
    check(!fake::shows("VicePeds Continued"), "and doesn't come back after a black screen");
    fake::screen(true, false);
    wait(300);
    fake::screen(false, false);
    wait(2200);
    check(fake::shows("to open the menu"), "but does after another load");
    keys({VK_F3});
    check(!fake::shows("to open the menu"), "opening the menu ends it");
    keys({VK_F3});
    check(!fake::shows("to open the menu"), "for good");
    fake::frames(20);
    fake::State s = fake::now();
    const float plain = std::sqrt(10.f);  // the pretend game's camera, from him
    check(s.camera && std::fabs(s.cameraOff / plain - 1.916f / 1.83f) < .02f, "camera fits the installed model in Jason's place");

    keys({VK_F3, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_RETURN});  // the seventh choice is Custom Characters, under the search
    check(!fake::now().camera, "the plugin's camera rests while the menu is open");
    check(fake::shows("Nobody") && fake::shows("9.15 m"), "the page lists them");
    keys({VK_RETURN});
    check(fake::shows("Play as Optimus Prime") && fake::shows("Put in front of me") && !fake::shows("Back to my own character"), "Optimus has his own page");
    keys({VK_DOWN, VK_RETURN});
    s = fake::now();
    check(s.model == jason && s.bodies == 2 && fake::said("Optimus Prime is here"), "put in front: he stands there, you are still you");
    check(fake::shows("Remove the ones I put here (1)"), "and can be removed here");
    keys({VK_UP, VK_RETURN});
    s = fake::now();
    check(s.model == optimus && s.visible && !s.frozen && s.bodies == 3 && fake::saidBoth("You are now Optimus Prime.", "To save, switch back to Jason or Lucia first."),
          "play as: you are Optimus, and are told about saving in the pause menu");
    check(fake::shows("You now") && fake::shows("Back to my own character"), "the page says so and offers the way back");
    keys({VK_RETURN});
    check(fake::now().bodies == 3 && fake::said("You are already Optimus Prime."), "picking him again changes nothing");
    keys({VK_F3});
    fake::frames(20);
    s = fake::now();
    check(s.camera && s.cameraOff > 14 && s.cameraOff < 18, "camera backs off for 9.15 m");
    check(std::fabs(s.moveRate - .45f) < .01f, "match my size: slow long steps");
    printf("    camera %.1f m away, step rate %.2f\n", s.cameraOff, s.moveRate);

    const float from = fake::now().at.y;
    check(fake::run(300) == 1, "running: how evenly he is pushed along is logged once in 130 times");
    check(fake::now().at.y - from > 300 * .008f * 4.5f, "and he runs faster than a person");
    keys({VK_F3});
    check(fake::shows("You are Optimus Prime"), "the main page knows his name");
    for (int i = 0; i < 3; i++) fake::press(VK_HOME);
    keys({VK_DOWN, VK_DOWN, VK_RETURN});
    check(fake::said("Optimus Prime is always on the Custom Characters page"), "My list sends you to his page");
    keys({VK_DOWN, VK_DOWN, VK_DOWN, VK_DOWN, VK_RETURN});
    keys({VK_DOWN, VK_RETURN});
    check(fake::shows("Play as Spider-Man"), "Spider-Man's page");
    keys({VK_RETURN});
    s = fake::now();
    check(s.model == spider && s.visible && s.bodies == 3, "from one to the other: Optimus's body is gone, yours is kept");
    keys({VK_F3});
    fake::frames(20);
    s = fake::now();
    check(s.camera && std::fabs(s.cameraOff / plain - 1.92f / 1.83f) < .02f, "camera is Spider-Man's, not Optimus's");
    check(s.moveRate > .9f, "and so are his steps");

    keys({VK_F3, VK_RETURN});  // the main page again, on Custom Characters
    keys({VK_DOWN, VK_RETURN, VK_RETURN});
    s = fake::now();
    check(s.model == spider && s.visible && !s.frozen && s.bodies == 3 && fake::said("The game refused Nobody (ViceHook.log says why)"), "a refused one leaves you as you were");
    keys({VK_DOWN, VK_DOWN});
    check(fake::shows("Back to my own character"), "back is on this page too");
    keys({VK_RETURN});
    s = fake::now();
    check(s.model == jason && s.visible && !s.frozen && s.bodies == 2, "back to your own character");
    keys({VK_F3});
    fake::frames(20);
    s = fake::now();
    check(s.camera && std::fabs(s.cameraOff / plain - 1.916f / 1.83f) < .02f, "with his own camera again");

    // The mouse: pointing picks, a click opens, a right click goes back, the wheel and the scroll bar scroll.
    keys({VK_F3, VK_END});
    float mx = 0, my = 0;
    check(fake::where("Movement", &mx, &my), "the main page shows Movement");
    fake::mouse(mx + .02f, my);
    keys({VK_RETURN});
    check(fake::shows("Walk and run speed"), "pointing at Movement picks it");
    keys({VK_BACK});
    check(fake::where("Settings", &mx, &my), "and Settings");
    fake::mouse(mx + .02f, my);
    fake::mouse(mx + .02f, my, 0, 1);
    fake::mouse(mx + .02f, my, 0, 0);
    fake::frames(20);
    check(fake::shows("Menu style") && fake::shows("Use the mouse"), "a click opens it, with the mouse's own switch");
    fake::mouse(mx + .02f, my, 0, 2);
    fake::mouse(mx + .02f, my, 0, 0);
    fake::frames(20);
    check(!fake::shows("Menu style") && fake::shows("Surprise me"), "a right click goes back");
    check(fake::where("Ambient men", &mx, &my), "the main page lists the groups of people");
    fake::mouse(mx + .02f, my, 0, 1);  // a long list
    fake::mouse(mx + .02f, my, 0, 0);
    fake::frames(60);
    float bar = 0;
    const float top = fake::listScroll(&bar);
    check(top >= 0 && top < .05f, "a long page starts at its top, with a scroll bar");
    fake::mouse(.3f, .5f, -4);
    fake::frames(60);
    const float wheeled = fake::listScroll();
    check(wheeled > top + .01f, "the wheel scrolls it down");
    printf("    scroll bar at %.3f, then %.3f\n", top, wheeled);
    fake::mouse(bar, .3f, 0, 1);
    fake::mouse(bar, .95f, 0, 1);
    fake::mouse(bar, .95f, 0, 0);
    fake::frames(30);
    check(fake::listScroll() > .98f, "dragging the bar takes it to the end");
    fake::mouse(.3f, .5f, 8);
    fake::frames(60);
    check(fake::listScroll() < .95f, "and the wheel scrolls back up");
    keys({VK_F3});

    // The search: typing opens it from any page, misspellings find who was meant, picking closes the menu.
    constexpr uint64_t lucia = 0x6B13B6B43F959856ull;
    keys({VK_F3, 'J', 'E', 'S', 'O', 'N'});
    check(fake::shows("jeson") && fake::shows("Did you mean") && fake::shows("Jason"), "typing \"jeson\" searches: did you mean Jason");
    keys({VK_BACK, VK_BACK, VK_BACK, VK_BACK, 'U', 'C', 'A', 'I'});
    check(fake::shows("jucai") || fake::shows("Lucia"), "Backspace takes letters off");
    keys({VK_ESCAPE});
    check(fake::shows("Type a name") && !fake::shows("Lucia's Dad"), "Esc empties it");
    keys({'L', 'U', 'S', 'I', 'A'});
    check(fake::shows("Lucia") && fake::shows("Leads"), "\"lusia\" finds Lucia, among the leads");
    fake::frames(30);
    check(fake::where("Close after picking", &mx, &my) == false, "(Settings isn't shown here)");
    keys({VK_ESCAPE, VK_ESCAPE});
    check(fake::shows("Search characters"), "Esc again goes back to the main page, the search at its top");
    keys({VK_END, VK_RETURN});  // Settings
    check(fake::where("Close after picking", &mx, &my), "Settings has Close after picking");
    {
        const std::wstring log = mods + L"VicePeds-clothes.txt", ini = mods + L"VicePeds.ini";
        const auto there = [&] { return GetFileAttributesW(log.c_str()) != INVALID_FILE_ATTRIBUTES; };
        keys({VK_END});
        check(fake::shows("Clothing log") && !there(), "the last setting is the clothing log, off: it wrote nothing so far");
        keys({VK_RETURN});
        fake::frames(20);
        check(there() && GetPrivateProfileIntW(L"menu", L"clothing_log", 0, ini.c_str()) == 1, "on: it writes, and the setting is saved");
        keys({VK_RETURN});
        fake::frames(20);
        check(GetPrivateProfileIntW(L"menu", L"clothing_log", 1, ini.c_str()) == 0 && DeleteFileW(log.c_str()), "off again: saved, and the file is let go");
        keys({VK_HOME});
        check(fake::where("Close after picking", &mx, &my), "back at the top");
    }
    fake::mouse(mx + .02f, my, 0, 1);
    fake::mouse(mx + .02f, my, 0, 0);
    fake::frames(20);
    keys({'L', 'U', 'S', 'I', 'A'});
    fake::frames(30);
    check(fake::shows("player_story000_00"), "the first result is highlighted: Lucia herself");
    keys({VK_RETURN});
    fake::frames(20);
    s = fake::now();
    check(s.model == lucia && fake::said("You are now Lucia."), "picking a result: you are Lucia");
    check(!fake::shows("Search characters") && !fake::shows("Type a name") && !fake::shows("lusia"), "and the menu closed by itself");
    keys({VK_F3, VK_HOME, VK_DOWN, VK_RETURN});  // the main page: Back to my own character
    check(fake::now().model == jason && !fake::shows("Search characters"), "Back to my own character closes it too");
    switchAndSaves();
    ownGone();
    redressed();
    soundsAndClean();
    for (const wchar_t* f : {L"VicePeds.ini", L"VicePeds.camera", L"rpf\\packs.rpf", L"Custom Characters\\loader\\list.txt",
                             L"Custom Characters\\loader\\CustomCharacters.exe"}) DeleteFileW((mods + f).c_str());
    int pictures = 0;
    WIN32_FIND_DATAW d;
    if (const HANDLE f = FindFirstFileW((mods + L"VicePeds\\*.*").c_str(), &d); f != INVALID_HANDLE_VALUE) {
        do pictures += DeleteFileW((mods + L"VicePeds\\" + d.cFileName).c_str()) ? 1 : 0;
        while (FindNextFileW(f, &d));
        FindClose(f);
    }
    check(pictures > 40, "the menu's pictures were put beside the plugin");
    FreeLibrary(GetModuleHandleW(asi.c_str()));
    DeleteFileW(asi.c_str());
    for (const wchar_t* d : {L"rpf", L"VicePeds", L"Custom Characters\\loader", L"Custom Characters", L""}) RemoveDirectoryW((mods + d).c_str());
    if (bad) printf("%d BAD\n", bad);
    else printf("all good\n");
    return bad ? 1 : 0;
}
