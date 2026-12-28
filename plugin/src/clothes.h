// The clothing log (Settings -> Clothing log): what Jason and Lucia wear, and every piece that goes on or off (clothes, hats,
// glasses, hair, beard), written to mods\VicePeds-clothes.txt. For finding out which piece shows the wrong body.
//
// It only reads: no game value is set and nothing is hooked. Off, it looks at nothing and writes nothing. It runs as its own script,
// so a fault in the game stops only the log, not the menu. Needs ViceHook 0.28.1 or newer (pedWorn).
#pragma once
#include <windows.h>

namespace clothes {

// Where to write (the folder of the .asi). Call once, from the menu's script, before setOn.
void init(HMODULE plugin);
// FALSE when this ViceHook can't tell what a character wears: it stays off.
bool setOn(bool on);
bool on();

// The log's script.
void scriptMain();
// Closes the file, before the plugin goes.
void close();

}  // namespace clothes
