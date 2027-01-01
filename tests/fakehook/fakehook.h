// What menutest.cpp asks of the pretend game.
#pragma once
#include <windows.h>
#include <cstdint>
#include <string>
#include "types.h"
#ifdef VICEHOOK_BUILDING
#define FAKE __declspec(dllexport)
#else
#define FAKE __declspec(dllimport)
#endif
namespace fake {
constexpr uint64_t refused = 0xBAD;  // a model this game won't make
struct State {
    uint64_t model;       // the player's
    bool visible, frozen;
    int bodies;           // in the whole world, the player's included
    bool camera;          // the plugin's camera is on
    float cameraOff;      // and how far from him
    float moveRate;
    Vector3 at;
};
FAKE void start(uint64_t playerModel);
FAKE void frames(int n);
FAKE int run(int n);  // N frames of running, the plugin acting on 3 of 5; how many pace lines it logged
FAKE void press(DWORD key);
FAKE void hold(DWORD key, bool on);  // down, without the repeats a keyboard sends; and up again
FAKE void screen(bool loading, bool faded);  // a loading screen, a black screen
FAKE State now();
FAKE bool find(uint64_t model, Vector3* at, Vector3* camera, Vector3* towards);  // someone of this model beside the player
FAKE bool showsPart(const char* text);  // the same, for a piece of a line
FAKE bool shows(const char* text);  // in the last frame
FAKE bool where(const char* text, float* x, float* y);  // where in the last frame (0..1 of the window, its middle height)
FAKE void mouse(float x, float y, int wheel = 0, int buttons = 0);  // the pointer at X, Y; wheel notches; 1 left, 2 right held
FAKE float listScroll(float* x = nullptr);  // where the menu's scroll bar handle is: 0 top .. 1 bottom, -1 none; X its middle
FAKE bool saidBoth(const char* one, const char* two);  // the same for two at once
FAKE void outfits(bool on);             // a saved look can be put back on
FAKE void helmetOff(bool on);           // a helmet can be taken off again
FAKE bool helmetAllowed();             // the game may put a helmet on the player, or take one off
FAKE int dress();                      // 0 their own clothes, 1 with a helmet, 2 others
FAKE uint32_t style();                 // the player's brawling style
FAKE void shift(float x, float z);      // the player moves so far
FAKE bool toasted();                    // any notification was shown since the last question
FAKE bool saidPart(const char* text);  // the same for a piece of one, and it stays there to ask about
FAKE bool said(const char* text);   // in a notification since the last question
FAKE void dump(const wchar_t* path);  // the last frame's drawing, for tests/overlaypaint.cpp
FAKE void print();
// The character switch and the game's saves (GitHub issue 6, saves.cpp).
FAKE void pick(bool control);  // the game's switch control held: a lead picked in the wheel
FAKE void wheel(bool control, bool pad);  // the game's wheel control held (any key); the pad's d-pad right held
FAKE void switchUnderWay(bool on);        // the game's own character switch has started
FAKE void vehicle(bool on);               // the player sits in a vehicle
FAKE void sit(int seat, bool driver);     // the seat, and whether somebody else drives
FAKE int seat();
FAKE int cleans();
FAKE int frees();                         // CLEAR_PED_TASKS_IMMEDIATELY calls for the player
FAKE int disabled(uint32_t control);      // DISABLE_CONTROL_ACTION calls for CONTROL since the last question
FAKE int padBlocks();                     // frames the pad's d-pad was kept from the game since the last question
FAKE void wantSave();                     // the game asks for its free-roam autosave
FAKE void wantStorySave();                // a story script asks for its save
FAKE int saves();                         // saves made so far
FAKE bool holding();                      // the saves are held now
FAKE void gameMoves(uint64_t model);      // the game itself puts the player in a new ped of MODEL (a mission's switch)
FAKE bool standsFree(uint64_t model);     // someone of MODEL besides the player is shown and not frozen
FAKE void clearsAway(uint64_t model, bool byForce);  // the game deletes the one of MODEL besides the player: only if nobody keeps it, or by force
FAKE void ownBody(uint64_t model);        // the game makes a MODEL of its own, hidden far off; with leads(true) it is a real lead
FAKE void redress(bool all);               // the game puts others clothes on the player: all of them, or a helmet on top
FAKE uint64_t handle();                   // the player's body
FAKE int howMany(uint64_t model);         // bodies of MODEL in the world
FAKE void lookalike(uint64_t model);      // someone of MODEL who is no lead walks about
FAKE void leads(bool on);                 // the game says who the lead is: not for a body a plugin made
FAKE std::string heard();                 // the sounds played since the last question, by file name, a space after each
FAKE void autosaving(bool on);            // the game's autosave is being written
FAKE void hideAway(uint64_t model);       // the game hides the one of MODEL besides the player far away (an off-duty lead)
FAKE bool parked(uint64_t model, bool* visible, bool* frozen, Vector3* at);  // the one of MODEL besides the player
}  // namespace fake
