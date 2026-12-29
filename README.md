<p align="center"><img src="docs/images/logo.png" width="150" alt="VicePeds logo"></p>
<h1 align="center">VicePeds Continued</h1>
<p align="center">Play GTA VI as anyone, including characters you bring yourself.</p>
<p align="center">
  <a href="../../releases"><b>Download</b></a> ·
  <a href="#installation">Installation</a> ·
  <a href="#your-model-in-the-game-start-to-finish">Model to game</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#supported-files">Supported files</a> ·
  <a href="#important-info">Important info</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

<p align="center">
  <a href="../../releases/latest"><img src="docs/images/badge-release.svg" alt="Release: v1.1.0"></a>
</p>

![The menu in the game: Custom Characters, with the blue dummy in the preview](docs/images/menu-blue-dummy.jpg)
![The blue dummy from the importer, standing on a jetty in the game](docs/images/blue-dummy-in-the-world.jpg)

<p align="center"><sub>The blue dummy comes with the importer, to try it out and to build your own character on.</sub></p>

> **This is a fork.** VicePeds is made by [FrosttysBots](https://github.com/FrosttysBots/VicePeds), who has no time for it any more and
> asked for somebody to go on with it. This one starts from version 1.0.6. What is different is under [New in this fork](#new-in-this-fork).
>
> **1.1.0 is the first full release.** Get it under [Releases](../../releases/latest). If something is wrong,
> [open an issue](../../issues). The original's last version is [1.0.6](https://github.com/FrosttysBots/VicePeds/releases/latest).
>
> The files keep their names (`VicePeds.asi` and so on), so it goes over the original and you never have both.

VicePeds is two things that work together, and a plugin that goes with them:

| Part | What it does |
| --- | --- |
| **The mod** | A menu in the game (**F3**). Turn into any of about 1,400 of the game's own characters, or into your custom ones, with a live preview before you pick. |
| **The importer** | The VicePeds Continued Importer, a Windows app ([guide](docs/IMPORTER.md)). Drop in a 3D character, check how it moves, and put it into the game as a new person or in Jason's or Lucia's place. No modelling skills needed. |
| **ViceDynamics** | The [plugin](https://github.com/Everest3111/ViceDynamics) for moving tails, ears, hair and eyes, and a clear first-person view. Part of the normal install, with its own download. You can skip it: then those parts stay stiff. |

The mod works on its own if you only want the game's own characters.

**Tails, ears and hair** move on a character in Jason's or Lucia's place. The importer finds them and prepares them for ViceDynamics by itself. One saved as a new character
stays stiff.

> **Story mode only.** VicePeds is for offline play with your own copy of the game. It contains no game files.

---

## New in this fork

The numbers are reports on the [original's issues page](https://github.com/FrosttysBots/VicePeds/issues).

| Report | What was wrong | In this fork |
| --- | --- | --- |
| #4 | Eyebrows of the real Jason or Lucia showed through a character in their place | Hidden |
| #4 | The real Jason or Lucia came back asleep, in the shower or in sportswear | The character stays in every outfit the leads have |
| none | Clothes shops and wardrobes were locked with a character in Jason's or Lucia's place | You can use them again. What you buy doesn't show on the character |
| none | People in the street who wear the same clothes as the leads turned into the character | They keep clothes of their own |
| none | Shop dummies showed the character | Most wear clothes again. In the gun shop a dummy can still show the character |
| none | Missions, random events, yard sales and loot with clothes lying about could get stuck, because those clothes were hidden with the leads' own | The clothes are there again |
| none | With a helmet or clear glasses the police saw more of your face than in the original game | They see the same as in the original game |
| none | Watches, a chain and flip-flops from the shops showed on the character | Hidden |
| none | Depending on how the game was started, you saw the real Jason or Lucia instead of your character | Your character is there |
| #7 | The importer stopped with `KeyError: 'source'` | A texture without an image gets a plain color, and the importer says which. WebP textures work |
| #8 | After an autosave you were your own character | You are changed back to your pick by itself |
| #12 | Low-poly characters with blurry textures | Up to 44,000 triangles in Lucia's place and 40,000 in Jason's instead of 24,000, and full 2048 x 2048 images for each of them |
| none | Wide or heavy characters got stuck in doors, cars and on steps | Their body is never wider or heavier than the game's own |
| new | The menu had no page in [Kerosene](https://github.com/ACDevkit/Kerosene) | If you have Kerosene, VicePeds is also under its **Addons**. You don't need it |
| new | The importer | Finds a tail, ears and hair, brings two dummies to build on, saves projects, renames characters and moves Lucia's ankle tracker |
| new | You couldn't see how far an install was | Each step shows its own percentage, with a bar for all of them. The numbers are measured, not guessed |
| new | No way to see what the game dresses the leads in | **Settings › Clothing log** writes it to a file. Off from the start |
| new | Characters got dirty and bloody | **Settings › Custom characters › Keep my character clean**, on from the start |

Characters saved with an older version have to be opened in the importer and saved once more to get their own images.

To get the fixes for a character in Jason's or Lucia's place, **install it once more** with the new importer.

**Not solved:** #5 (changing back after an OStimGTA animation), #9 (Microsoft Defender removes the original's download; build it
[from source](docs/BUILDING.md) if you want to be sure), #11 (the game refuses some characters).

---

## Installation

### What you need

| You need | For | Good to know |
| --- | --- | --- |
| Windows 10 or 11, 64-bit | both | |
| Your own copy of GTA VI for Xbox Series, version **1.0.2.1** | both | Other versions won't work |
| The game running on your PC, with a `mods` folder | both | Start the game once before adding mods |
| [ViceHook](https://github.com/0x000NULL/vicehook/releases) 0.9.0 or newer | the mod | Loads mods like this one |
| [ViceDynamics](https://github.com/Everest3111/ViceDynamics/releases) | moving tails, ears, hair and eyes | Recommended. Without it everything else works, but those parts don't move |
| [Python](https://www.python.org/downloads/) 3.10 or newer, with Pillow | the importer | Builds the game files |
| About 7 GB of free space | the importer | Only for putting a character in Jason's or Lucia's place |
| [Blender](https://www.blender.org/download/) (free) | optional | Only for `.blend` files |

### 1. The mod

1. **Close the game.**
2. Install **ViceHook** by following [its own steps](https://github.com/0x000NULL/vicehook#install).
3. Download **`VicePeds-Mod-….zip`** from [Releases](../../releases) and unzip it.
4. Open the `mods` folder your game uses. It is the folder `ViceHook.dll` is in.
5. Copy **everything inside the zip's `mods` folder** into it. If Windows says `vicerpf_mods.dll` is there already, replace it:
   VicePeds' copy does the same job for other mods too, and it also works when the `mods` folder and the game are on the same drive.

It should look like this:

```
mods\
├── ViceHook.dll               from ViceHook
├── VicePeds.asi               the menu
├── CustomCharacters.dll       loads your characters when the game starts
├── vicerpf_mods.dll           lets the game open changed files
├── ViceDynamics.asi           moving tails, ears and hair (if you want them)
└── Custom Characters\         your .character files go here
    └── loader\
```

6. Get **ViceDynamics** from [its releases](https://github.com/Everest3111/ViceDynamics/releases) and copy `ViceDynamics.asi` into the same folder. Take the newest **pre-release (rc)**. The older normal version, 0.14.0, is there too if you prefer it, but without moving eyes, and its file is still called `VicePhysics.asi`. If an old `VicePhysics.asi`
   is there, delete it. **You can skip this step**, but then tails, ears, hair and eyes don't move.
7. Start the game. This shows up when you load in:

<p align="center"><img src="docs/images/menu-welcome.jpg" width="520" alt="A notice in the game: VicePeds, press F3 to open the menu"></p>

### 2. The importer

1. Install **Python** from [python.org](https://www.python.org/downloads/). On the first page of its setup, tick
   **Add python.exe to PATH**.
2. Open **Command Prompt** (press Start and type `cmd`) and run:
   ```
   python -m pip install pillow
   ```
3. Download **`VicePeds-Importer-….zip`** from [Releases](../../releases) and unzip it anywhere. Keep the whole folder together, because the `.exe`
   needs the files beside it.
4. Open **VicePeds Continued Importer.exe**. Windows may say it doesn't know the app, because it isn't signed. If you trust it, choose
   **More info**, then **Run anyway**.
5. Click the **cog** at the top right. Under **Where things are**, both folders should say *Found*: the game's, and the one that has `mods` in it. If one doesn't, click
   **Choose…** and show it where.

It takes the place of the original VicePeds Importer and of the VicePhysics Importer, and keeps the second one's settings and projects. You can delete both.
The [guide](docs/IMPORTER.md) has the rest, also how to make a character with the two dummies that come along.

### Updating and removing

- **Update:** close the game, then copy the new files over the old ones. Your settings and characters stay.
- **Remove a custom character:** take its file out of `Custom Characters`.
- **Remove everything:** if you put a character in Jason's or Lucia's place, first use **Install… → Back to normal Jason** (and **Lucia**) in the importer.
  Take your files out of `Custom Characters` and start the game once, so the loader can clean up. Then close the game and delete
  `VicePeds.asi`, `VicePeds.ini`, `CustomCharacters.dll`, `ViceDynamics.asi` and the `VicePeds` and `Custom Characters` folders. Leave
  `vicerpf_mods.dll` if another mod uses it.

## Your model in the game, start to finish

The short version of everything below. Do the [installation](#installation) once first.

1. **Open the importer** and click the **cog** at the top right. Check that both folders under **Where things are**
   say *Found*. If one doesn't, click **Choose…** and pick it. Your characters are saved into the `mods` folder there.
2. **Drop your model into the importer** (`.glb`, `.fbx`, `.obj`, `.blend` and [more](#3d-models)). Drop its textures in with it
   if they aren't in the same folder.
3. **Wait for the bar on the right to fill up.** That means the bones are matched. If your model has no skeleton, click
   **Rig it** first ([how](#if-your-model-has-no-skeleton)).
4. **Click Install…**, type a name and click **Save as new character**. Wait until it says the character is saved.
5. **Check the file is there.** Open your `mods` folder, then `Custom Characters`. You should see
   **`Your Name.character`**. That file is your character.
6. **Start the game** (or restart it, if it was open). Characters are only loaded when the game starts.
7. In the game, press **F3** and open **Custom Characters**. Pick yours to play as them, or to put them in front of you.

```
mods\
├── VicePeds.asi
├── CustomCharacters.dll
├── vicerpf_mods.dll
└── Custom Characters\
    ├── Your Name.character     ← made by "Save as new character"
    └── loader\
        └── log.txt             ← what the last start of the game loaded
```

---

## Usage

### Make a character

**1. Drop your model into the importer.** Textures beside it are found by themselves.

**2. Check the fit.** The importer matches your model's bones to the game's. When the bar at the right is full, you're good. Your
original is on the left, the version for the game on the right.

![The importer with a dummy loaded: the model as it came at the left, fitted to the game's skeleton at the right](docs/images/importer.png)

**3. Watch it move.** **Test motion** bends everything once. **Game animations** plays the game's own walks, fights and dances on
your character, read from your copy of the game.

**4. Click Install…** and choose how it goes into the game.

| Button | What happens |
| --- | --- |
| **Save as new character** (recommended) | Makes a new person in `Custom Characters`. Nobody is replaced, and you can have up to 500. The game loads them the next time it starts |
| **Install** | Replaces Jason or Lucia with your character everywhere: pick **Jason** or **Lucia** at the top. Each keeps their own, so Jason can be one character and Lucia another. **Back to normal** undoes it for the one picked. The game has to be closed |

You can share `.character` files: anyone with the mod can drop one into their own `Custom Characters` folder. Only share models you
have the right to share.

### If your model has no skeleton

The importer makes one. It puts dots on the joints; drag any that are off, then click **Rig it**. Tick **Stiff parts** for robots and
armor.

### If the colors are missing

Click **Fix textures**. Drop the model's images on it and they go on the parts they're named after, or click a part and pick its
image yourself. If you have the model's `.blend` file, **From .blend file** can get the colors back from there.

### In the game

Press **F3**.

| Key | Controller | Does |
| --- | --- | --- |
| F3 | none | open or close the menu |
| Up / Down | d-pad | move |
| Enter | A | pick |
| Backspace | B | back |
| Left / Right | d-pad | turn the character in the preview |
| Page Up / Page Down | none | jump a page |

**The mouse works too.** Point at a row to pick it, click to select, right click to go back. The wheel scrolls long lists, and
you can drag the scroll bar at the side of the list. While the menu is open, the game doesn't get your clicks or the wheel, so
you won't shoot or switch weapons. Turn it off in **Settings › Use the mouse**.

![Searching for "jeson": did you mean Jason](docs/images/menu-search.jpg)

![Pointing at a row in a long list, with the scroll bar beside it](docs/images/menu-mouse.jpg)

- **Search characters** is at the top. Just start typing a name on any page: the list under the search bar updates as
  you type and covers every list, custom characters too. Misspellings are fine: "jeson" or "jasn" still finds Jason.
  Backspace takes a letter off, Esc clears the search, then goes back.
- Picking a character closes the menu so you're straight back in the game (turn it off in **Settings › Close after picking**).
- **Custom Characters** has your own. Pick one, then **Play as** to become them or **Put in front of me** to have them stand there.
- **Jason and Lucia** lets you choose who each of them is, from your custom characters: men for Jason, women for Lucia.
  You become your pick right away. VicePeds also builds it into the game while you keep playing (a bar at the bottom of
  the screen shows how far it is), and puts it in when you close the game. From the next start the game draws them
  itself: when you switch, as your partner on missions, and in cutscenes. Characters saved before 1.0.4 show
  **Save again**: open them in the importer and **Save as new character** once more. Open the importer once after
  installing, so VicePeds knows where Python is.
- **Leads, Story characters, Gangs, Service** and **Ambient** have everyone in the game.
- **Surprise me** picks someone at random. **Recent** and **My list** keep the ones you like.
- **Back to my own character** undoes it all.
- **Movement** changes your walking speed and jump height.
- **Settings** has the look of the menu, 13 colors, the keys, the preview, and the camera for very tall or small characters.

| Fullscreen style, choosing a color | Window style |
| --- | --- |
| ![The color page](docs/images/menu-colors.jpg) | ![The smaller window style](docs/images/menu-window.jpg) |

Every item is explained in [docs/MOD.md](docs/MOD.md), and the importer in [its guide](docs/IMPORTER.md).

---

## Supported files

### 3D models

| File | Textures | Skeleton | Notes |
| --- | --- | --- | --- |
| `.fbx` | ✅ | ✅ | Mixamo, Unreal, Character Creator and most downloads |
| `.glb` `.gltf` | ✅ | ✅ | The safest choice: everything is in one file |
| `.vrm` | ✅ | ✅ | VRoid and VTuber models |
| `.blend` | ✅ | ✅ | Needs Blender on your PC. Scripts inside the file stay off |
| `.obj` | ✅ | ❌ | Drop only the `.obj`. Its `.mtl` and images are found in the same folder |
| `.dae` | ✅ | ✅ | Collada |
| `.usdz` | ✅ | ✅ | |
| `.3ds` | ✅ | ❌ | |
| `.ply` | painted colors or one texture | ❌ | 3D scans |
| `.stl` | ❌ | ❌ | Shape only |

✅ means it's used when the file has it. Models without a skeleton go to the rigging screen.

### Images

`.png` `.jpg` `.jpeg` `.tga` `.tif` `.tiff` `.webp` `.bmp` `.gif`. Save `.dds` files as `.png` first.

### Skeletons matched by themselves

Mixamo, Unreal, Unity / VRM / VRoid, Character Creator, Daz, Blender Rigify, 3ds Max Biped, Source, MMD (Japanese names), GTA V and
GTA VI. For anything else, pick the bones from the lists on the right, or let the importer make a new skeleton.

### What it makes

- **`.character`**: a finished character for `Custom Characters`.
- **`.glb`** (from **Export…**): your model on the game's skeleton, to open in Blender or keep.

---

## Important info

- **Save your game before you change character.** Missions expect Jason or Lucia. Changing is only tested on foot, outside missions.
- **Story mode only.** Don't use it online.
- **Your game files are never changed.** Everything goes into the `mods` folder and can be taken out again.
- **Some of the game's story characters don't work.** The game refuses them or shows them with parts missing. The preview tells you
  before you pick.
- **After a game update**, install the characters in Jason's and Lucia's places again. The importer tells you when that's needed. The mod itself may need
  a new version.

### What doesn't work yet

| What | How it is now |
| --- | --- |
| Faces | They don't move, and the eyes are still. [ViceDynamics](https://github.com/Everest3111/ViceDynamics) can move the eyes |
| See-through parts | Hair and glass are solid |
| Shiny, metal and glowing materials | Only the color and the surface detail reach the game |
| Very tall characters | Over about 5 m they can look choppy when they move. New ones still fit through normal doors, since they keep a normal-sized body |
| Characters that aren't shaped like a person | The importer needs two arms, two legs and a head |

### Works with

Made for game version 1.0.2.1.
Another mod that changes `packs.rpf` or `ttdb_peds_3_3.ttpf` can't be used together with a character in Jason's or Lucia's place. New characters
don't have that problem.

---

## Troubleshooting

| Problem | Try this |
| --- | --- |
| **F3 does nothing** | Check that `ViceHook.dll` and `VicePeds.asi` are both in the `mods` folder, then look at `ViceHook.log` there |
| **My character isn't in the menu** | Restart the game: new ones load when it starts. **Custom Characters** in the menu says why a file was left out, and so does `Custom Characters\loader\log.txt` |
| **"The character loader isn't installed"** | `Custom Characters\loader\CustomCharacters.exe` is missing from the `mods` folder. Copy everything from the zip's `mods` folder again. If the file disappears, look at what your antivirus has removed |
| **"Installing needs Python 3.10 or newer"** | Install Python with **Add python.exe to PATH** ticked, then open the importer again |
| **"Python needs its picture library, Pillow"** | Run `python -m pip install pillow` in Command Prompt |
| **"Your Python is the Microsoft Store version"**, or **"The archive tool stopped (carve ...): The system cannot find the path specified"** | Windows keeps what the Store's Python writes under AppData in a private copy, so the files never reach the `mods` folder. Install Python from [python.org](https://www.python.org/downloads/) with **Add python.exe to PATH** ticked, run `py -3 -m pip install pillow`, then open the importer again. The Store one can stay |
| **The importer can't find the game or the `mods` folder** | Click the cog, then **Choose…** beside the folder |
| **My model is white** | It has no colors in the file. Use **Fix textures** |
| **Arms or legs bend wrong** | Check the bone list at the right, or click **Make a new rig** |
| **Something else** | [Open an issue](../../issues). Say what you did, and add `ViceHook.log` or `%LOCALAPPDATA%\VicePeds\installer\last_error.txt`. They can have your Windows user name in them, so check first |

---

## For developers

[docs/BUILDING.md](docs/BUILDING.md) has how to build it all with one command, and what is in each folder.

## Credits

- **[VicePeds](https://github.com/FrosttysBots/VicePeds)** by FrosttysBots: the mod, the importer and the idea. This fork only builds on it.
- **[ViceHook and vicerpf](https://github.com/0x000NULL)** by Ethan Aldrich. The mod runs on the first, and the importer packs
  files with a changed copy of the second.
- [three.js](https://threejs.org), [Electron](https://www.electronjs.org), MinHook, bcpack-rs, forge9, ViceViewerVI and ScriptHook VI's
  NativeDB, and [Kerosene](https://github.com/ACDevkit/Kerosene)'s addon header. All licences are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- Inspired by the Addon Peds mods for GTA V.

VicePeds' own code is under the [MIT licence](LICENSE).

Not made by, connected to or endorsed by Rockstar Games or Take-Two Interactive. GTA VI and Grand Theft Auto are their trademarks. The
characters you import belong to whoever made them.

<sub>The other menu pictures here are drawn by the mod's own menu code outside the game, so the box that shows a live character in the game
is empty in them.</sub>
