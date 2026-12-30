// The game's own saves wait while the player is a character a swap made: such a save has no lead in it, and loads as
// the other lead (ViceHook's tests in game,; docs/research/player-model.md "Saves while changed" there).
// When one waits, the player goes back to their own character and it is made. ViceHook does the holding (holdGameSaves,
// since ViceHook 0.9.1), the way its own ViceMenu does for its Change model; under an older ViceHook nothing is held.
// A save from the pause menu is never held. Script fiber only.
#pragma once

namespace saves {

// What happens when the free-roam autosave comes while you are another character ([menu] on_autosave):
// Return: your own character for the save, then the other one again. Skip: you stay, and that save is not made (the game
// asks again after 5 minutes or 500 m).
// The story's own saves always take you back: Skip doesn't touch them.
enum class OnAutosave { Return, Skip };
void setOnAutosave(OnAutosave what);
OnAutosave onAutosave();
// With Return: the game asks as often as once a minute on the road. After a switch for an autosave the next ones within this many minutes
// are skipped, and you stay who you are ([menu] autosave_minutes, 0: none is).
void setMinutesBetween(int minutes);
// LAST: when the last switch was, 0 none yet.
constexpr bool tooSoon(unsigned long long now, unsigned long long last, int minutes) { return last && minutes > 0 && now - last < minutes * 60000ull; }
static_assert(!tooSoon(1000, 0, 5) && tooSoon(300999, 1000, 5) && !tooSoon(301000, 1000, 5) && !tooSoon(1001, 1000, 0) && tooSoon(900999, 1000, 15));
// drops the plan to become the character again.
void cancelReturn();

// Every frame, after places::tick.
void tick();
// Before a swap starts: from now on the game's saves wait (one queued during the swap's frames would read the model).
// tick lets them go again if the swap doesn't happen.
void holdNow();
// True while one of the game's saves is queued or being written (they read the player some frames after they are
// queued): no swap now.
bool busy();

}  // namespace saves
