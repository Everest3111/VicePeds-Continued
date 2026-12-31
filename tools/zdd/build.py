"""Build a VicePeds mod folder that replaces Jason or Lucia with a fitted character (the importer's .glb).

    python -I build.py <character.glb> --target jason --game "C:\\Games\\GTA6\\GTA6 Xbox" --mod <out folder>

What goes in (all in packs.rpf/packs/base/models/metapeds_player.rpf):
  - the carrier part, all three files of it (+hi, the base with two levels of detail, +lo): every level of
    detail gets the whole character, so it is the character at every distance. --into picks it:
      head   the head (and its four face-data files, .zfid, sized for the new vertex count). In game the
             face engine draws Jason's own face over it (tools/zdd/NOTES.md), so it doesn't show;
      eyes   the eyes: one mesh, always worn, drawn from the mod's file (seen in game), but with the eyes'
             shader and textures;
      jeans  Jason's own work trousers (pantswork_mr1_000), which no other character wears, written from his
             jeans' files (pantsjeans_mr1_002, 130 others wear those): a cloth shader; shows only while he wears them;
  - --test-shapes instead of a .glb: a box around the head and blocks on the shoulders and hands, each tied
    to its bone, to see a carrier work in game;
  - with --hide-face: the target's eyes, eyecap, lashes, brows, stubble, hair and piercings, each written
    as a part that draws nothing (they would float around the new body);
  - with --hide-clothes: every other piece of the target's own archive (clothes, shoes, accessories), the
    same way. The body skin and teeth are shared kits in other archives and stay (tools/zdd/NOTES.md);
  - with --into jeans (unless --no-all-pants): packs.rpf/packs/base/data/character_kits_streamed.zmt.xml, in
    which every men's trousers and shorts wardrobe item takes the carrier as its parent kit (wardrobe.py), so
    whatever pants he wears, he wears the character. Items that other characters wear too are left alone.

Then `vicerpf mod pack <game> <mod> -o <mods>\\rpf`, or `vicerpf mod init` and `mod install`, puts it in the
game (vicerpf with sized resource files: VicePeds's patched build).
"""
import argparse
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import reduce  # noqa: E402
import solid_body  # noqa: E402
import skeleton  # noqa: E402
import story  # noqa: E402
import wardrobe  # noqa: E402
import writer  # noqa: E402
from zdd import Res  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
ARCHIVE = "packs.rpf/packs/base/models/metapeds_player.rpf"
TARGETS = {
    "jason": {"prefix": "player_story000_01", "head": "player_story000_01_head_mr1_cau_000_m", "skeleton": "skeleton_male.json"},
    "lucia": {"prefix": "player_story000_00", "head": "player_story000_00_head_fr1_lat_000_m", "skeleton": "skeleton_female.json"},
}
KITS_ENTRY = "packs.rpf/packs/base/data/character_kits_streamed.zmt"
OUTFITS = "packs.rpf/packs/base/data/character_kits_streamed.rpf"  # one .zkit per character
CATALOG = "pack/story000/story000.rpf/data/itemdatabase/catalog_sp.rpf/catalog_sp.zmt"  # every item the story can give the leads
FACE = ("_eyes", "_eyecap", "lashes", "brows", "beard", "hair", "piercing")


SETTINGS = "packs.rpf/packs/base/data/kit_settings.zmt"


def kit_settings(v, mod):
    """vicerpf's reading of kit_settings.zmt: now (the other lead's build may have changed it) and as the game has it."""
    with tempfile.TemporaryDirectory() as tmp:
        v.run("convert", "-o", tmp, SETTINGS)
        game = open(next(os.path.join(at, f) for at, _, fs in os.walk(tmp) for f in fs), encoding="utf-8").read()
    done = os.path.join(mod, *SETTINGS.split("/")) + ".xml"
    return (open(done, encoding="utf-8").read() if os.path.isfile(done) else game), game


class Vicerpf:
    def __init__(self, exe, game):
        self.exe, self.game = exe, game

    def run(self, *args):
        p = subprocess.run([self.exe, *args], cwd=self.game, capture_output=True)
        if p.returncode:
            raise RuntimeError(f"vicerpf {' '.join(args)}: {p.stderr.decode(errors='replace').strip()}")
        return p.stdout

    def entries(self):
        out = self.run("--json", "ls", ARCHIVE)
        return [json.loads(line) for line in out.decode().splitlines() if line.strip()]

    def cat(self, entry):
        return self.run("cat", f"{ARCHIVE}/{entry}")


PLAIN_TEXTURE, PLAIN_TEXTURE_32 = 0x5D7A3A87CC19967D, 0x5C74C225  # the image the boots name in all four places


def plain_material(data, virt):
    """The jeans' file with the material values of a part that shows a plain image (Jason's boots, same shader): the
    parameter 0xDC50E20B is 1, 1 (the jeans have 0, 0) and no wrinkle or pattern images of the jeans' own."""
    r, out, shaders = Res(data, virt), bytearray(data), 0
    for m in re.finditer(b"atem", bytes(data[:virt])):
        shader = m.start() - 4
        if r.u32(shader) not in (0xD5ED50F4, 0xEA8D09D0):  # close up and middle distance, far away
            raise SystemExit(f"the template's shader is {r.u32(shader):08x}, not the jeans'")
        params, values, textures = r.v(shader + 32), r.v(shader + 8), r.v(shader + 16)
        for i in range(data[params + 1]):
            key = r.v(r.v(textures + 8 * i) + 0x30)
            struct.pack_into("<Q", out, key + 8, PLAIN_TEXTURE)
            struct.pack_into("<I", out, key - 8, PLAIN_TEXTURE_32)
        for i in range(data[params + 1], data[params + 4]):
            name, where = r.u32(params + 8 + 8 * i), r.u32(params + 12 + 8 * i)
            if name == 0xDC50E20B:
                struct.pack_into("<2f", out, values + (where >> 8 & 0x3FFF), 1.0, 1.0)
                shaders += 1
    if not shaders:
        raise SystemExit("the template has no parameter 0xDC50E20B")
    return bytes(out)


MOST_BONES = 210  # in any of the game's own character parts


def fewer_bones(ch, skeleton, most=MOST_BONES):
    """bone -> the bone that takes its weights, for a character that uses more than MOST bones (one exported from the
    game: face and cloth helpers). The bone that moves the least of it goes into the one it hangs from, until it fits."""
    with open(skeleton, encoding="utf-8") as f:
        bones = json.load(f)["bones"]
    above = {b["n"]: bones[b["p"]]["n"] if b["p"] >= 0 else None for b in bones}
    load = dict.fromkeys(ch.bones, 0.0)
    for inf in ch.influences:
        for b, w in inf:
            load[b] += w
    into = {}
    while len(load) > most:
        bone = min((b for b in load if above.get(b)), key=lambda b: (load[b], b))
        into[bone] = above[bone]
        load[above[bone]] = load.get(above[bone], 0.0) + load.pop(bone)
    for b in into:
        while into[b] in into:
            into[b] = into[into[b]]
    return into


def move_weights(ch, into):
    for i, inf in enumerate(ch.influences):
        if any(b in into for b, _ in inf):
            got = {}
            for b, w in inf:
                got[into.get(b, b)] = got.get(into.get(b, b), 0.0) + w
            ch.influences[i] = sorted(got.items(), key=lambda x: -x[1])


def box(ch, bone, centre, size, grid=1):
    """A box of SIZE (x, y, z, metres) at CENTRE (the game's axes), tied to BONE: 24 vertices, a face each 0..1.
    GRID cuts each face into grid x grid squares: the same box with more vertices."""
    hx, hy, hz = (c / 2 for c in size)
    faces = [((1, 0, 0), (0, 1, 0), (0, 0, 1)), ((-1, 0, 0), (0, -1, 0), (0, 0, 1)),
             ((0, 1, 0), (-1, 0, 0), (0, 0, 1)), ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
             ((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (1, 0, 0), (0, -1, 0))]
    for n, u, w in faces:
        base = len(ch.positions)
        corners = ((-1, -1), (1, -1), (1, 1), (-1, 1)) if grid == 1 else \
            [(2 * i / grid - 1, 2 * j / grid - 1) for j in range(grid + 1) for i in range(grid + 1)]
        for su, sw in corners:
            ch.positions.append(tuple(centre[k] + n[k] * (hx, hy, hz)[k] + su * u[k] * (hx, hy, hz)[k]
                                      + sw * w[k] * (hx, hy, hz)[k] for k in range(3)))
            ch.normals.append(n)
            ch.uvs.append(((su + 1) / 2, (1 - sw) / 2))
            ch.influences.append([(bone, 1.0)])
        if grid == 1:
            ch.triangles += [(base, base + 1, base + 2), (base, base + 2, base + 3)]
            continue
        for j in range(grid):
            for i in range(grid):
                k = base + j * (grid + 1) + i
                ch.triangles += [(k, k + 1, k + grid + 2), (k, k + grid + 2, k + grid + 1)]


def test_shapes(rest, marker=False, streamed=False, paired=False, combined=False, catalogue=False):
    """A test character: a box around the head (bigger than it, so it hides the face), blocks on the shoulders
    and the hands. Each moves with its bone, so in game it should turn and swing with Jason."""
    ch = writer.Character()

    def at(bone, lift=0.0):
        p = writer.to_game(writer.mat_point(rest[bone], (0.0, 0.0, 0.0)))
        return (p[0], p[1], p[2] + lift)
    box(ch, "SKEL_Head", at("SKEL_Head", 0.08), (0.38, 0.38, 0.38))
    if catalogue:
        x, y, z = at("SKEL_Head", 0.34)
        for dx in (-0.15, -0.05, 0.05, 0.15):
            box(ch, "SKEL_Head", (x + dx, y, z), (0.07, 0.14, 0.16))
    elif paired or combined:
        x, y, z = at("SKEL_Head", 0.34)
        for dx in ((-0.14, 0, 0.14) if combined else (-0.13, 0.13)):
            box(ch, "SKEL_Head", (x + dx, y, z), (0.10, 0.14, 0.16))
    elif streamed:
        box(ch, "SKEL_Head", at("SKEL_Head", 0.32), (0.54, 0.25, 0.11))
    elif marker:
        box(ch, "SKEL_Head", at("SKEL_Head", 0.34), (0.15, 0.15, 0.15))
    for side in ("L", "R"):
        box(ch, f"SKEL_{side}_UpperArm", at(f"SKEL_{side}_UpperArm", 0.06), (0.2, 0.2, 0.12))
        box(ch, f"SKEL_{side}_Hand", at(f"SKEL_{side}_Hand"), (0.13, 0.13, 0.13))
    return ch


PARTS = 30  # the pieces of the work main() calls progress() after; going through the outfit files is 16 of them


def progress(done):
    """For install.py's percentage: how many of the pieces are done."""
    print(f"PART {done} {PARTS}", flush=True)


def reader(start, pieces, files):
    """A function to call after each of FILES files, which are PIECES pieces from START on."""
    have = said = 0

    def one():
        nonlocal have, said
        have += 1
        now = min(pieces, pieces * have // files)
        if now > said:
            said = now
            progress(start + now)
    return one


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("glb", nargs="?", help="the character, as the importer exports it")
    ap.add_argument("--test-shapes", action="store_true", help="boxes on the head, shoulders and hands instead of a .glb")
    ap.add_argument("--into", choices=("head", "eyes", "jeans"), default="head", help="the part that carries the character")
    ap.add_argument("--target", choices=sorted(TARGETS), required=True)
    ap.add_argument("--game", required=True, help="the game folder (holds packs.rpf)")
    ap.add_argument("--mod", required=True, help="the mod folder to write (laid out like the package)")
    ap.add_argument("--vicerpf", default=os.path.join(ROOT, "external", "vicerpf", "target", "release", "vicerpf.exe"))
    ap.add_argument("--keep-shape", action="store_true", help="keep the character's own shape instead of fitting it to the game's joints")
    ap.add_argument("--own-skeleton", action="store_true", help="with --into jeans: keep the character's shape, and give the target a "
                    "skeleton with its bone lengths (skeleton.py)")
    ap.add_argument("--body", action="store_true", help="with --own-skeleton: also give the target hit shapes and a walking body "
                    "of the character's size (solid_body.py)")
    ap.add_argument("--hide-face", action="store_true", help="also hide the target's eyes, lashes, brows, stubble, hair and piercings")
    ap.add_argument("--hide-clothes", action="store_true", help="also hide every other piece of the target's own (his or her clothes, shoes, accessories); "
                    "the shared skin and teeth are not in this archive and stay")
    ap.add_argument("--hide-target", action=argparse.BooleanOptionalAction, default=None,
                    help="with --into jeans and a .glb (the default there): wearing the character hides the target's head, hair, "
                    "beard and skin, and his tops, shoes, hats, eyewear and jewellery draw nothing (wardrobe.py)")
    ap.add_argument("--only", help="only meshes whose node name holds this text")
    ap.add_argument("--skip", default="eyelash,teeth,tongue", help="leave out meshes whose node name holds one of these, "
                    "comma separated (default: %(default)s)")
    ap.add_argument("--triangles", type=int, nargs=3, metavar=("HI", "BASE", "LO"), default=None,  # see DETAIL
                    help="the most triangles close up, at middle distance and far away (default: 24000 14000 5000); "
                    "a lighter model is left as it is")
    ap.add_argument("--all-pants", action=argparse.BooleanOptionalAction, default=None,
                    help="with --into jeans (the default there): every men's trousers and shorts item draws the carrier jeans")
    ap.add_argument("--textures", metavar="FOLDER", help="with --into jeans: what atlas.py wrote for the character. Its "
                    "atlas.glb is the model and it shows colour.png and normal.png instead of denim")
    ap.add_argument("--images", nargs=2, metavar=("COLOUR", "SURFACE"), help="the character shows these two images (16 hex digits "
                    "each), which CustomCharacters.dll adds to the game at its start, instead of the two that are replaced")
    ap.add_argument("--kits", default=os.path.join(ROOT, "tools", "data", "kits.json"), help="each kit's pieces by name (for --all-pants)")
    ap.add_argument("--eye-probe", metavar="KITS_XML",
                    help="test Jason's eye texture source using stock blue cloth on the model and a gold watch in the kit")
    ap.add_argument("--streamed-eye-probe", action="store_true",
                    help="test only Jason's streamed eye colour with a gold watch and a wide top bar")
    ap.add_argument("--paired-eye-probe", action="store_true",
                    help="use both identifiers from the white watch dial in the eye shader, with two top blocks")
    ap.add_argument("--combined-eye-probe", metavar="KITS_XML",
                    help="use the same white watch dial in the model and both kits, with three top blocks")
    ap.add_argument("--catalogue-eye-probe", action="store_true",
                    help="redirect four shared eye catalogue values and mark the head with four blocks")
    ap.add_argument("--catalogue-control", action="store_true",
                    help="same four-block eye models as --catalogue-eye-probe, with the original catalogue")
    a = ap.parse_args()
    if a.textures:
        if a.glb or a.into != "jeans":
            ap.error("--textures needs --into jeans and takes the model from its folder")
        a.glb = os.path.join(a.textures, "atlas.glb")
    probes = sum((bool(a.eye_probe), a.streamed_eye_probe, a.paired_eye_probe, bool(a.combined_eye_probe), a.catalogue_eye_probe, a.catalogue_control))
    if probes:
        if probes > 1:
            ap.error("select only one eye probe")
        if a.hide_face or a.hide_clothes or a.all_pants:
            ap.error("eye probes must run without other outfit changes")
        if not (a.test_shapes and a.into == "eyes" and a.target == "jason") or a.glb:
            ap.error("an eye probe needs --test-shapes --into eyes --target jason and no GLB")
        if os.path.exists(a.mod) and os.listdir(a.mod):
            ap.error("use an empty mod folder for the eye probe")
        import eye_probe
        if a.eye_probe:
            kit_xml = eye_probe.patch_kit(a.eye_probe)
        elif a.combined_eye_probe:
            kit_xml = eye_probe.patch_kit(a.combined_eye_probe, eye_probe.DIAL)

    if a.body and not a.own_skeleton:
        ap.error("--body needs --own-skeleton")
    t = TARGETS[a.target]
    v = Vicerpf(a.vicerpf, a.game)
    bones_file = os.path.join(ROOT, "importer", "data", t["skeleton"])
    rest = writer.game_rest(bones_file)
    if a.own_skeleton:
        if a.into != "jeans" or not a.glb:
            ap.error("--own-skeleton needs a character and --into jeans")
        a.keep_shape = True
        with open(bones_file, encoding="utf-8") as f:
            bones = json.load(f)["bones"]
        own = skeleton.own_rest(a.glb, rest, bones)
        spare = skeleton.SKELETONS[a.target]["spare"]
        fragment = f"{skeleton.FRAGMENTS}/{spare}.zft"
        e = next(json.loads(x) for x in v.run("--json", "ls", skeleton.FRAGMENTS).decode().splitlines() if f'"{spare}"' in x)
        fragment_data, fragment_virt = v.run("cat", fragment), e["virtual"]
        lent = skeleton.missing(bones, skeleton.tables(fragment_data, fragment_virt)[4])
    if a.test_shapes:
        ch = test_shapes(rest, marker=bool(a.eye_probe), streamed=a.streamed_eye_probe, paired=a.paired_eye_probe,
                         combined=bool(a.combined_eye_probe), catalogue=a.catalogue_eye_probe or a.catalogue_control)
    elif a.glb:
        skip = tuple(x.strip() for x in a.skip.split(",") if x.strip())
        ch = reduce.weld(writer.load_character(a.glb, rest, a.keep_shape, a.only, skip, whole=False), writer.Character)
    else:
        ap.error("give a .glb or --test-shapes")
    what = "test shapes" if a.test_shapes else os.path.basename(a.glb)
    print(f"{what}: {len(ch.positions):,} vertices, {len(ch.triangles):,} triangles, {len(ch.bones)} bones")
    if a.own_skeleton:
        move_weights(ch, lent)
    into = fewer_bones(ch, os.path.join(ROOT, "importer", "data", t["skeleton"]))
    if into:
        move_weights(ch, into)
        print(f"  {len(into)} bones that move little were joined with the ones above them: {len(ch.bones)} left")
    progress(1)
    levels = {"+hi": ch, "": ch, "+lo": ch}
    if a.glb:
        # hair apart from the rest, so that it takes a set share of the triangles
        load = lambda **k: reduce.weld(writer.load_character(a.glb, rest, a.keep_shape, whole=False, **k), writer.Character)  # noqa: E731
        hair, body = writer.Character(), ch
        if not a.only:
            try:
                hair, body = load(only="hair", skip=skip), load(skip=skip + ("hair",))
            except ValueError:
                hair, body = writer.Character(), ch  # no mesh named hair, or nothing else
            else:
                for part in (hair, body):
                    if a.own_skeleton:
                        move_weights(part, lent)
                    move_weights(part, into)
        head = writer.to_game(writer.mat_point((own if a.own_skeleton else rest)["SKEL_Head"], (0.0, 0.0, 0.0)))
        # Jason has his rounder mane and tail (nova2/smooth.py); the game takes up to 65,025 triangles and 32,766 points
        for level, most in zip(levels, a.triangles or (44000 if a.target == "lucia" else 40000, 22000 if a.target == "lucia" else 20000, 6000)):
            levels[level] = reduce.fit(body, hair, most, writer.Character, head)
            if levels[level] is ch:  # never the source itself: the other levels are made from it
                levels[level] = reduce.weld(ch, writer.Character)
        import twosided
        for level in levels:
            print(f"  {level or 'base'}: insides of clothes, {twosided.twosided(levels[level], his=a.target == 'jason' or twosided.tail_there(levels[level])):,} triangles")
    if a.into == "head":  # its face data files are made for one vertex count
        ch = levels["+hi"]
        levels = dict.fromkeys(levels, ch)
    for level, c in levels.items():
        print(f"  {level or 'base'}: {len(c.positions):,} points, {len(c.triangles):,} triangles")
        for have, most, unit in ((len(c.positions), 32766, "points"), (len(c.triangles), 65025, "triangles"), (len(c.bones), MOST_BONES, "bones")):
            if have > most:  # the most in any of the game's own character parts (NOTES.md, size test)
                raise SystemExit(f"The character has {have:,} {unit}, and the game's own characters stop at {most:,}. Try a simpler version of the model.")
    tall = [p[2] for p in levels["+hi"].positions]
    # a giant fills the screen from further away, so it keeps its better levels for longer
    stretch = min(max((max(tall) - min(tall)) / solid_body.JASON, 1.0), 8.0) if a.glb else 1.0
    progress(2)
    entries = {(e["name"], e["type"]): e for e in v.entries() if e.get("name")}
    out_dir = os.path.join(a.mod, *ARCHIVE.split("/"))
    os.makedirs(out_dir, exist_ok=True)

    def put(name, ty, virtual, physical):
        path = os.path.join(out_dir, f"{name}.{ty}")
        open(path, "wb").write(writer.sized(virtual, physical))
        print(f"  {name}.{ty}: virtual {len(virtual):,}, physical {len(physical):,}")

    # the carrier: every file and level of detail gets the character
    if a.into == "jeans":
        if a.target == "jason":
            stems = [t["prefix"] + "_pantswork_mr1_000_regular_mw_long_full"]
            template = t["prefix"] + "_pantsjeans_mr1_002_regular_mw_long_full"
        else:  # Lucia's slim jeans: her carrier, written from their own files
            stems = [t["prefix"] + "_pantsjeans_fr1_001_slim_hw_long_full"]
            template = stems[0]
    else:
        stems = [t["head"] + ("_eyes" if a.into == "eyes" else "")]
    heads = [n for (n, ty) in entries if ty == "zdd" and any(n in (st, st + "+hi", st + "+lo") for st in stems)]
    if len(heads) != 3 * len(stems):
        raise SystemExit(f"the {a.into}' files are not all in the archive: found {heads}")
    for name in sorted(heads):
        source = name.replace(stems[0], template) if a.into == "jeans" else name
        e = entries[(source, "zdd")]
        data = v.cat(f"{source}.zdd")
        if source != name:  # the file holds its own name once, as a hash
            old, new = (struct.pack("<I", writer.joaat(x)) for x in (template, stems[0]))
            at = data.find(old, 0, e["virtual"])
            if data.count(old, 0, e["virtual"]) != 1:
                raise SystemExit(f"{source}.zdd does not hold its name once")
            data = data[:at] + new + data[at + 4:]
        if a.textures:
            data = plain_material(data, e["virtual"])
        print(f"{name}.zdd:")
        virtual, physical = writer.write_part(data, e["virtual"], levels[name[-3:] if name[-3:] in levels else ""],
                                              log=lambda s: print("  " + s.strip()), stretch=stretch)
        if a.eye_probe:
            virtual = eye_probe.patch_model(virtual)
        elif a.paired_eye_probe or a.combined_eye_probe:
            virtual = eye_probe.patch_pair(virtual)
        put(name, "zdd", virtual, physical)
    if a.catalogue_eye_probe:
        entry = eye_probe.CATALOGUE
        data = eye_probe.patch_catalogue(v.run("cat", entry))
        out = os.path.join(a.mod, *entry.split("/"))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "wb") as f:
            f.write(data)
    if a.eye_probe or a.combined_eye_probe:
        out = os.path.join(a.mod, *KITS_ENTRY.split("/")) + ".xml"
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "wb") as f:
            f.write(kit_xml)
    if a.streamed_eye_probe or a.combined_eye_probe:
        entry = eye_probe.JASON_KIT
        colour = eye_probe.DIAL if a.combined_eye_probe else eye_probe.WATCH
        data = eye_probe.patch_streamed(v.run("cat", entry), colour)
        out = os.path.join(a.mod, *entry.split("/"))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "wb") as f:
            f.write(data)
    progress(3)
    # the head's face data, one file per level of detail
    for suffix in (("", "_lod", "_lod2", "_lod3") if a.into == "head" else ()):
        name = t["head"] + suffix
        if (name, "zfid") not in entries:
            raise SystemExit(f"{name}.zfid is not in the archive")
        virtual, physical = writer.write_zfid(v.cat(f"{name}.zfid"), len(ch.positions))
        put(name, "zfid", virtual, physical)
    # the pieces that would float around the new body
    if a.all_pants is None:
        a.all_pants = a.into == "jeans"
    if a.hide_target is None:
        a.hide_target = a.all_pants and bool(a.glb)
    if a.hide_target and not a.all_pants:
        raise SystemExit("--hide-target needs --into jeans and --all-pants")
    if a.hide_face or a.hide_clothes or a.hide_target:
        blank = writer.blank_character(ch.bones[0])
        hidden = skipped = 0
        for (name, ty), e in sorted(entries.items()):
            if ty != "zdd" or not name.startswith(t["prefix"] + "_") or name in heads:
                continue
            face = any(k in name[len(t["prefix"]):] for k in FACE)
            # pieces without cull regions, which no hide list reaches
            # and the head itself, with its eyes and distance versions: its eyelids and mouth have no region either (seen
            # in game 2026-12-19). Only the target has these pieces.
            bare = a.hide_target and (any(k in name for k in ("_eyecap", "lashes", "brows")) or name.startswith(t["head"]))
            if not (bare or (face and a.hide_face) or (not face and a.hide_clothes)):
                continue
            try:
                virtual, physical = writer.write_part(v.cat(f"{name}.zdd"), e["virtual"], blank, log=lambda s: None, every_geometry=True)
            except ValueError as err:
                print(f"  {name}.zdd: left as it is ({err})")
                skipped += 1
                continue
            put(name, "zdd", virtual, physical)
            hidden += 1
        print(f"hidden pieces: {hidden}; left as they are: {skipped}")
    progress(4)
    lamp_moved = False
    if a.target == "lucia" and a.into == "jeans" and a.glb:  # the story's ankle tracker, on this character's shin
        import anklet

        def put_tracker(name, virtual, physical):
            out = os.path.join(a.mod, *anklet.FOLDER.split("/"))
            os.makedirs(out, exist_ok=True)
            open(os.path.join(out, f"{name}.zdd"), "wb").write(writer.sized(virtual, physical))
        try:
            print(anklet.write(v, put_tracker, levels["+hi"], own if a.own_skeleton else rest, rest, a.glb))
            if a.own_skeleton and (goal := anklet.lamp(fragment_data, fragment_virt, own)):
                print(f"  its red light goes with it, to {', '.join(f'{x:.3f}' for x in goal)}")
                lamp_moved = True
        except (ValueError, KeyError, StopIteration, struct.error) as err:  # a small thing: never a reason to stop
            print(f"  the ankle tracker stays as it is ({type(err).__name__}: {err})")
    if a.all_pants:
        if a.into != "jeans":
            raise SystemExit("--all-pants needs --into jeans")
        entry = KITS_ENTRY
        tmp = os.path.join(a.mod, "..", "_kits_convert")
        v.run("convert", "-o", os.path.abspath(tmp), entry)
        src = os.path.join(tmp, *entry.split("/")) + ".xml"
        if not os.path.exists(src):  # convert keeps only the path inside the outermost archive
            src = os.path.join(tmp, *entry.split("/")[1:]) + ".xml"
            src = src if os.path.exists(src) else os.path.join(tmp, "packs.rpf", *entry.split("/")[1:]) + ".xml"
        text = game_text = open(src, encoding="utf-8").read()
        out = os.path.join(a.mod, *entry.split("/")) + ".xml"
        if os.path.isfile(out):  # the other character's build went first: on top of its changes
            text = open(out, encoding="utf-8").read()
        dress = wardrobe.TARGETS[a.target]
        own_out = None
        with tempfile.TemporaryDirectory() as folder:
            v.run("extract", "-o", folder, OUTFITS)
            progress(5)
            story.read = wardrobe.read = reader(5, 16, 5 * sum(f.endswith(".zkit") for _, _, fs in os.walk(folder) for f in fs))  # five times over
            taken = story.named_ids(folder)  # for story.mannequins
            story.menu(v.run("cat", "data.rpf/data/dynamic_art/shop_swatches.zmt"), v.run("cat", "packs.rpf/packs/base/data/kit_settings.zmt"),
                       v.run("cat", CATALOG))  # never overwritten
            settings, settings_game = kit_settings(v, a.mod)  # the clothes that lie about: story.things()
            story.HELD.update(int(item, 16) for s in (settings, settings_game) for _, _, item, _ in story.thing_rows(s))
            shared = wardrobe.shared_kits(folder, wardrobe.records(text.split("\n"))[0], own=dress["own"])
            if a.hide_target and dress.get("blank_refs"):  # what its own outfit file draws that no hide list reaches
                own_path = next((os.path.join(at, dress["own"]) for at, _, files in os.walk(folder) if dress["own"] in files), None)
                if not own_path:
                    raise SystemExit(f"{dress['own']} is not in {OUTFITS}")
                data, n = wardrobe.blank_outfit_refs(open(own_path, "rb").read(), dress["blank_refs"])
                if not n:
                    raise SystemExit(f"{dress['own']}: none of {', '.join(dress['blank_refs'])} found")
                dest = os.path.join(a.mod, *OUTFITS.split("/"), dress["own"])
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                open(dest, "wb").write(writer.sized(data, b""))
                own_out = dest
                print(f"  {dress['own']}: {n} kit copies draw nothing")
            if a.hide_target and not own_out:  # Jason's own file too: colours, outfits (story.SIDES) and worn-out amounts
                own_out = os.path.join(a.mod, *OUTFITS.split("/"), dress["own"])
                os.makedirs(os.path.dirname(own_out), exist_ok=True)
                open(own_out, "wb").write(writer.sized(v.run("cat", f"{OUTFITS}/{dress['own']}"), b""))
            if a.hide_target:  # what she shares becomes hers, the others get a copy (story.split)
                with tempfile.TemporaryDirectory() as conv:
                    v.run("convert", "-o", conv, f"{OUTFITS}/{dress['own']}")
                    own_xml = open(next(os.path.join(at, f) for at, _, fs in os.walk(conv) for f in fs), encoding="utf-8").read()
                for at, _, files in os.walk(folder):  # the other lead's build went first: on top of its changes
                    for f in files:
                        done = os.path.join(a.mod, *OUTFITS.split("/"), f)
                        if f != dress["own"] and os.path.isfile(done):
                            changed_file = open(done, "rb").read()[16:]  # without the sized header
                            open(os.path.join(at, f), "wb").write(changed_file)
                text, shared, theirs, copies = story.split(text, folder, own_xml, shared, wardrobe.piece_names(a.kits), a.target)
                taken |= story.named_ids(folder) | {int(k, 16) for k in copies.values()}  # both leads' copies: the mannequins must not go over them
                for f, data in theirs.items():
                    dest = os.path.join(a.mod, *OUTFITS.split("/"), f)
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    open(dest, "wb").write(writer.sized(data, b""))
                print(f"  {len(copies)} items the lead shares are the lead's alone now; the others wear copies of them ({len(theirs)} outfit files): {copies}")
        progress(21)
        print(f"outfits: {len(shared):,} kits and items are worn by other characters and stay as they are")
        before = wardrobe.records(text.split("\n"))
        text, changed = wardrobe.redirect(text, a.kits, shared, carrier=dress["carrier"], pick=dress["lower"],
                                          images=a.images or bool(a.textures), like=dress["like"])
        if a.hide_target:
            text, variants, gone = wardrobe.hide_target(text, a.kits, shared, carrier=dress["carrier"], target=a.target, mine=story.outfits(own_xml))
            print(f"hiding the target: {variants} variants of the carrier's parent hide the body and head; {len(gone)} clothes items draw nothing")
            text, helmets = wardrobe.mens_helmets(text, game_text)
            if helmets:
                print(f"  {len(helmets)} of Jason's helmets cover what they cover in the game")
            text = story.always(text, a.target, dress["carrier"], wardrobe.piece_names(a.kits))  # also with no clothes on
            text, selves = story.self_named(text, a.target, shared, wardrobe.piece_names(a.kits))
            print(f"  {len(selves)} things of the shops that name a piece themselves draw nothing: {selves}")
        if a.textures and own_out:  # her own file keeps a copy of 47 of these items, each with its own colours, and the
            # list's 0 didn't reach it (seen in game: flat grey areas on the lead only, a spawned copy is clean): 0 there too
            progress(22)
            data, n = bytearray(open(own_out, "rb").read()), 0
            for kid, _ in changed:
                line, parent = before[0][kid]
                look = before[1].get(kid, (0, "00000000"))[1]
                pat = int(kid, 16).to_bytes(4, "little") + int(parent, 16).to_bytes(4, "little")
                at = data.find(pat)
                while at != -1:
                    if data[at + 36:at + 40] == int(look, 16).to_bytes(4, "little"):
                        data[at + 36:at + 40] = bytes(4)
                        n += 1
                    at = data.find(pat, at + 1)
            with tempfile.TemporaryDirectory() as folder:
                v.run("convert", "-o", folder, f"{OUTFITS}/{dress['own']}")
                own_was = open(next(os.path.join(at, f) for at, _, fs in os.walk(folder) for f in fs), encoding="utf-8").read()
                worn = story.outfits(own_was)
            data, lists, swapped = story.patch(bytes(data), worn, before[0], wardrobe.records(text.split("\n"))[0], wardrobe.piece_names(a.kits), a.target)
            print(f"  {dress['own']}: the character is drawn in {lists} of {len(worn)} outfits ({swapped} items changed)")
            open(own_out, "wb").write(data)
            print(f"  {dress['own']}: {n} of the own copies lost their colours")
            text, met, moved, faded, other = story.both_copies(text, own_was, story.patch.pairs, dress["carrier"])  # the list's copies too
            progress(23)
            print(f"  the list's own copies: {met} outfits, {moved} pieces changed, {faded} worn-out amounts set to 0; {other} variants in other outfits")
        if a.hide_target:  # no faded clothes, the character would fade with them (story.unfade)
            dest = os.path.join(a.mod, *OUTFITS.split("/"), dress["own"])
            with tempfile.TemporaryDirectory() as folder:
                v.run("convert", "-o", folder, f"{OUTFITS}/{dress['own']}")
                own_xml = open(next(os.path.join(at, f) for at, _, fs in os.walk(folder) for f in fs), encoding="utf-8").read()
            data = open(dest, "rb").read() if os.path.isfile(dest) else writer.sized(v.run("cat", f"{OUTFITS}/{dress['own']}"), b"")
            data, n = story.unfade(data, own_xml)
            text, data, pants = story.underpants(text, data, before, wardrobe.piece_names(a.kits), a.target)  # asleep
            if pants:
                print(f"  {pants} underpants of the lead's draw the character")
            text, mine, dyed = story.plain(text, dress["carrier"])  # no tint or dye on what draws the character
            text, data, cleared, blocks = story.own_images(text, data, own_xml, mine)  # no images of their own
            print(f"  images of their own taken from {cleared} and {blocks} variants in {dress['own']}")
            progress(24)
            data, own_dyed, copies = story.plain_own(data, own_xml, mine)
            if a.target in story.NET:  # what draws the character in the shower
                data, net_dyed, net_found = story.net_own(data, own_xml, a.target)
                print(f"  {net_dyed} of {net_found} copies of what draws her without trousers were coloured in {dress['own']}")
            if lamp_moved:  # the ankle tracker's light on the bone anklet.lamp() placed
                text, data, lamps, own_lamps = story.lamp(text, data)
                print(f"  the ankle tracker's light hangs on the bone it got: {lamps} entries of the list, {own_lamps} of {dress['own']}")
            text, data, prints, own_prints = story.no_print(text, data, mine, a.target)  # no print of the garment on the character
            print(f"  prints taken from {prints} items that draw the character and {own_prints} of {dress['own']}")
            text, data = story.out_of_under(text, data, a.target)  # no print of the leggings she wears undressed
            progress(25)
            data, hats, refs = story.bare_head(data, own_xml, wardrobe.piece_names(a.kits))  # its own hats and glasses too
            print(f"  {dress['own']}: {hats} hat, glasses, hair and beard kits of its own draw nothing ({refs} references)")
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            open(dest, "wb").write(data)
            print(f"  {dress['own']}: {n} worn-out amounts set to 0")
            print(f"  tint: {dyed} of {len(mine)} items that draw the character were coloured, now white; own copies {own_dyed} of {copies}")
        if a.hide_target:  # the shops' mannequins as in the game
            if a.target in story.ONLY:
                text, bare = story.only_always(text, a.target, dress["carrier"], dress["nothing"])
                print(f"  the character hangs on {story.ALWAYS[a.target]} alone; {bare} trousers items draw nothing now")
            if a.target in story.NET:  # shown without any trousers too, in the shower
                text, pieces = story.net(text, a.target, dress["carrier"])
                print(f"  without trousers the character is drawn by {' and by '.join(pieces)}")
                text, bare = story.net_alone(text, dress["carrier"], dress["nothing"])
                print(f"  her clothes draw nothing now: {bare} items; the pieces above draw her alone")
            progress(26)
            text, dolls, given, lack = story.mannequins(text, game_text, taken, wardrobe.piece_names(a.kits), a.target)
            print(f"  mannequins: {dolls} outfits, {len(given)} items of theirs kept as in the game; no room for {len(lack)}: {lack}")
            progress(27)
            text, settings, copies, stand, lack = story.things(text, game_text, settings, settings_game, taken, wardrobe.piece_names(a.kits))
            dest = os.path.join(a.mod, *SETTINGS.split("/")) + ".xml"
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            open(dest, "w", encoding="utf-8", newline="\n").write(settings)
            print(f"  things that lie about: {len(copies)} items as in the game, {len(stand)} in another colour or cut, {len(lack)} stay hidden: {lack}")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        progress(28)
        open(out, "w", encoding="utf-8", newline="\n").write(text)
        print(f"wardrobe: {len(changed)} trousers and shorts items now draw the carrier ({os.path.relpath(out, a.mod)})")
    progress(29)
    if a.own_skeleton:
        data, moved = skeleton.write(fragment_data, fragment_virt, own)
        off = skeleton.check(data, fragment_virt, own)
        if off > 1e-3:
            raise SystemExit(f"the skeleton came out {off:.4f} m off")
        if a.body:
            whole = levels["+hi"]
            height, half = solid_body.measure(whole, fragment_virt, data, a.target)
            data = solid_body.fit(data, fragment_virt, whole, height, a.target)
            near, size = solid_body.check(data, fragment_virt, whole)
            if skeleton.check(data, fragment_virt, own) > 1e-3:
                raise SystemExit("the hit shapes disturbed the skeleton")
            scale, wide, mass = solid_body.capsule(height, half, a.target)
            print(f"body: {height:.2f} m tall; hit shapes {size[0]:.2f} x {size[1]:.2f} x {size[2]:.2f} m hold {near:.0%} of the mesh; "
                  f"walks with a radius of {0.25 * wide:.2f} m and weighs {mass:.0f} kg")
            with tempfile.TemporaryDirectory() as tmp:
                v.run("convert", "-o", tmp, solid_body.BOUNDS_ENTRY)
                src = next(os.path.join(d, f) for d, _, fs in os.walk(tmp) for f in fs)
                with open(src, encoding="utf-8") as f:
                    text = f.read()
            out = os.path.join(a.mod, *solid_body.BOUNDS_ENTRY.split("/")) + ".xml"
            if os.path.isfile(out):  # the other character's build went first
                with open(out, encoding="utf-8") as f:
                    text = f.read()
            text = solid_body.bounds(text, height, half, a.target)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with open(out, "w", encoding="utf-8", newline="\n") as f:
                f.write(text)
        out = os.path.join(a.mod, *fragment.split("/"))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "wb") as f:
            f.write(writer.sized(data[:fragment_virt], data[fragment_virt:]))
        with tempfile.TemporaryDirectory() as tmp:
            v.run("convert", "-o", tmp, skeleton.PEDS_ENTRY)
            src = next(os.path.join(d, f) for d, _, fs in os.walk(tmp) for f in fs)
            with open(src, encoding="utf-8") as f:
                text = f.read()
        peds = os.path.join(a.mod, *skeleton.PEDS_ENTRY.split("/")) + ".xml"
        if os.path.isfile(peds):  # the other character's build went first
            with open(peds, encoding="utf-8") as f:
                text = f.read()
        text = skeleton.redefine(text, a.target)
        if a.body:
            text = solid_body.redefine(text, a.target)
        os.makedirs(os.path.dirname(peds), exist_ok=True)
        with open(peds, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        print(f"skeleton: {moved} bones moved to the character's lengths, within {off * 1000:.2f} mm")
    progress(30)
    if a.images:
        print(f"textures: the character's own two images, {a.images[0]} and {a.images[1]}")
    elif a.textures:
        store = os.path.join(a.mod, *wardrobe.IMAGE_STORE.split("/"))
        os.makedirs(store, exist_ok=True)
        for picture, key in (("colour.png", wardrobe.COLOUR), ("normal.png", wardrobe.NORMAL)):
            shutil.copyfile(os.path.join(a.textures, picture), os.path.join(store, key + ".png"))
        print(f"textures: two images for {wardrobe.IMAGE_STORE}")
    print(f"done: {a.mod}")


if __name__ == "__main__":
    main()
