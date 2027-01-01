# VicePeds Continued Importer: how to use it

The importer puts your own character into the game and finds its tail, ears and hair for you. It is a desktop app for Windows, built on the
importer of the original [VicePeds](https://github.com/FrosttysBots/VicePeds). **Moving parts are experimental:** they have been played in the game with an avatar and a test dummy, not yet with other people's
models. Please open an issue and tell how yours goes.

<p align="center"><img src="images/importer.png" width="820" alt="The importer with the blue dummy loaded: the model as it came at the left, fitted to the game's skeleton at the right"></p>

## What you need

| Needed | Details |
| --- | --- |
| The importer | `VicePeds-Importer` from [Releases](https://github.com/Everest3111/VicePeds-Continued/releases). Unzip the whole folder, the program doesn't work alone |
| The mods | ViceHook and VicePeds Continued in the game's `mods` folder: see [Installation](../README.md#installation). For moving tails, ears and hair also [ViceDynamics](https://github.com/Everest3111/ViceDynamics#install) |
| Python | 3.10 or newer from [python.org](https://www.python.org/downloads/), not the one from the Microsoft Store. Tick **Add python.exe to PATH** |
| Pillow | Python's picture library. In a terminal: `py -3 -m pip install pillow` |
| Disk space | About 7 GB free, on the drive of the `mods` folder |
| Your own copy of the game | The importer builds the changed files on your PC, from your own game. It brings none |

Without Python you can still look at a model, test it and export it. Only **Install** needs it.

## The short way

1. **Start** `VicePeds Continued Importer.exe`. The first time, open **Settings** (the gear) and check both folders under **Where things are**: the game's, and the one that has `mods` in it.
2. **Drop your character in.** FBX, GLB, OBJ, Blender files and more. Textures beside the model are found by themselves.
3. **Check the bones** at the right. The bar should be full. Click a name to pick another bone.
4. **Pick the skeleton** at the top: male for Jason's place, female for Lucia's.
5. **Look under Fit** at the left. It says which tail, ears, hair and eyes it found: `Tail: 210 cm, moves with ViceDynamics`.
6. **Press Test motion** (Space) and watch shoulders, elbows, knees, the tail and the eyes.
7. **Close the game.** Then **Install…**, choose Jason or Lucia, leave **Keep the model's own proportions** on, and press **Install**. It takes some minutes.
8. **Start the game.**

**Back to normal** in the same window takes the character out again. Your save isn't touched.

> **Save as new character** adds somebody new instead of replacing a lead. Its tail, ears, hair and eyes move too, when ViceDynamics is in the `mods` folder. Without it they stay still.
> Added ViceDynamics later? Save the character once more.

## Making a character with the dummies

<p align="center"><img src="images/dummies.png" width="820" alt="The two dummies from the front and the back: blue for Jason's place, pink for Lucia's"></p>

Two dummies come along, blue for Jason's place and pink for Lucia's: a skeleton in the right pose, size and names, with a plain doll on it that shows
where everything goes. Get them with **Save templates…** in the app. **Look at it** loads one, a good way to try the importer first.

1. **Import the FBX** into Blender, Maya, 3ds Max or any program that reads FBX.
2. **Put your character over the doll.** Move and size your model until shoulders, elbows, knees and hands sit on the joints. If it is built
   differently, move the bones to its joints instead. Keep the bones' names.
3. **Bind your model** to `Template_Skeleton`. In Blender: pick the model, then the skeleton, Ctrl+P, **With Automatic Weights**. Turn an arm, a leg and the head to check.
4. **Delete the two objects** that end in `DELETE_ME`.
5. **Take away the bones you don't need:** Tail, Ear, Hair and FrontHair are only for characters that have those parts.
6. **Export** as FBX or GLB with the skeleton, and drop it into the importer.

### Names for the parts that move

| Bones | Part |
| --- | --- |
| `Tail1`, `Tail2`, … | Tail, from the root to the tip |
| `Ear1` and `Ear2`, with `.L` and `.R` | Ears |
| `Hair1`, `Hair2` | Back hair or a mane |
| `Hair.L`, `Hair.R` | Hair at the sides |
| `FrontHair1`, `FrontHair2` | Front hair |

- They need weights, or nothing moves.
- Any number of bones in a row works. A tail can be 20 cm to 3.5 m long, ears and hair 5 cm to 1.5 m.
- A character with its own rig works too, when its bones have names like these. If one isn't found, pick it by hand in the bone list.
- Up to 4 bones can hold one point. Bake shape keys in before you export, the game has none. Only the ones for the eyes, the mouth and the expressions are read (see below).
- `.L` is the character's own left.

## Eyes and blinking

The importer finds them by itself on most avatars. You don't have to set anything up.

| What | Where it comes from |
| --- | --- |
| Looking around | The eye bones, such as `LeftEye` or `Eye.L` |
| Blinking | The shape that shuts the eyes, such as `EyeClosedLeft`, `eyeBlinkLeft` or `vrc.blink` |

- **Test motion** shows both. If something looks wrong, choose the bones or the shape by hand at the right, under **Tail, ears, hair, eyes and face**, or turn it off there.
- What it can't find stays still. The character is saved all the same.

## Talking and expressions

New in 1.2.0-rc1.

| What | Where it comes from | Needs |
| --- | --- | --- |
| **Talking** | The shape that opens the mouth, such as `A`, `vrc.v_aa` or `jawOpen`. Or a jaw bone, if your model has one | Nothing else |
| **Expressions** (experimental, off at first) | Happy, angry, sad, surprised and content, from a VRM's own list or by name | ViceDynamics 0.16.0-rc1 or newer |

- Both are at the right, under **Tail, ears, hair, eyes and face**. Press **▶** to see one on your model.
- Tick **Expressions (Experimental)** to add them. The game can't use blend shapes, so they are rebuilt with bones: close, not exact. Pupils don't change their size.
- If one looks wrong, choose another shape for it, or **not used**.

## Moving any other bone

New in 1.2.0-rc1. Needs ViceDynamics 0.16.0-rc1 or newer. Without it these parts stay still, and the character works as before.

- **VRM:** nothing to do. Spring bones are read from the file, with their colliders, and listed under **Added parts**.
- **Other models:** under **Added parts**, add a part and pick its bone. The bones below it follow by themselves. Good for a cape, a skirt, straps or a second tail.
- Every part has five sliders: **Stiffness**, **Bounce**, **Follow the Body**, **Gravity** and **Maximum Bend**. **Test motion** shows them at work.
- Too stiff? Lower **Follow the Body** first.
- In the game they are in the ViceDynamics menu, under **Added Parts** with the character's name. Each can be switched off there.
- There is room for 16 parts, and for 48 moving joints in all. If a model has more, some joints are left out and the importer says so.

## What else it can do

| Feature | What it does |
| --- | --- |
| **Physics** | The sliders of the game's ViceDynamics page. Choose at the top whether they are for Jason's or Lucia's place, or for **Custom Characters**. The model moves at once, and **Save to game** keeps them, when Kerosene is installed |
| **Test motion** | Bend, stand, walk, run and sprint. With your game folder set, the last four are read from your own game while you look; without it there are simple ones |
| **Ankle tracker** | The one Lucia wears early in the story sits on your character's shin by itself. Move, turn or size it, or leave it out |
| **Projects** | **Save project** keeps the model with everything you set. It also saves by itself every five minutes |
| **Rename** | Gives a saved character another name in the game's list |
| **Rig model** | Gives bones to a model that has none |

**What it doesn't do yet:** wings, and clothes to switch. For a face with finer expressions than the importer makes, prepare the model by hand: here is the guide for [facial expressions](https://github.com/Everest3111/ViceDynamics/blob/main/docs/MODELS.md#facial-expressions-bones-for-brows-cheeks-and-mouth).

## When something goes wrong

| You see | What to do |
| --- | --- |
| `Installing needs Python 3.10 or newer` | Install it from python.org and tick **Add python.exe to PATH**, then open the importer again |
| `Python needs its picture library, Pillow` | Run the command it shows |
| A folder is marked as wrong in Settings | Choose the game's folder, and the one that has `mods` in it |
| It won't install while the game runs | Close the game first |
| Windows asks whether to run the program | It isn't signed. Its SHA-256 is on the release page |
| Bones at the right are missing | Pick them by hand, or start from a dummy |
| The tail is stiff in the game | Look for `tail found` in `ViceHook.log`. If you added or updated ViceDynamics later, install or save the character once more |

## What is in it, and what isn't

**No game files.** No models, textures, sounds, animations or code of the game. The dummies are plain shapes made for this. What the
app does bring, the same as the original VicePeds importer, are lists of names and the places of the game's joints as numbers, because a character has to fit them.

Its own code lies readable in `resources\app`. Built on the original VicePeds by FrosttysBots (MIT), with vicerpf, three.js, Electron and others: see
`THIRD-PARTY-NOTICES.md` in there.

Before you use somebody's avatar, check that its creator's terms allow it.
