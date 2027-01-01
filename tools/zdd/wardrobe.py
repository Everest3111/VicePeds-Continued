"""Point the player's wardrobe items for one kind of clothing at a carrier kit, so whatever he wears of that
kind, the game draws the carrier (the custom character) instead.

The game's kits (packs.rpf/packs/base/data/character_kits_streamed.zmt) are of two kinds, both records of type
_0xF795E8BA: base kits, which name the pieces drawn (variant field _0x41ACF8EB, a name64), and wardrobe items,
which name no pieces and take them from their parent (_0x080EEC39). Jason's inventory holds items, not kits
(the outfit probe, tools/zdd/NOTES.md). Giving an item the carrier as its parent changes what that item draws
and nothing else. Other characters use many of the same items and base kits, so items that any other character's outfit file names are left alone (shared_kits).

    python -I wardrobe.py <character_kits_streamed.zmt.xml> <kits.json> <out.xml> --outfits <folder> [--carrier AAF748C6]

<character_kits_streamed.zmt.xml> is what `vicerpf convert` writes; <kits.json> names each kit's pieces
(tools/data/kits.json). The edited XML goes into a mod folder at packs.rpf/packs/base/data/, where `vicerpf mod
pack` writes it back into the entry (values only: no array changes size). All of them also take the look of Jason's jeans item (--look-of).
"""
import argparse
import array
import collections
import json
import os
import re
import struct
import sys

ID, PARENT, LOOK = "<_0x65121749>0x", "<_0x080EEC39>0x", "<_0xE13EBAF8>0x"
# men's trousers and shorts, the shared ones and Jason's own
LOWER = re.compile(r"^(?:player_story000_01_)?(?:pants|shorts)[a-z]*_mr1_")
CARRIER = "AAF748C6"  # Jason's own work trousers (player_story000_01_pantswork_mr1_000): no other character's file names them
CARRIER_LIKE = "C9FD268A"  # Jason's own jeans, the model's template and the cloth it is drawn with. 130 others wear them
OWN_OUTFITS = "player_story000_01.zkit"  # Jason's own file among the outfit files
# An item's _0xE13EBAF8 picks its look (colours and pattern) for the compound textures of the kit it draws: base
# kits leave it 0, every item sets one. Seen in game: redirected items each kept their own look on the jeans.
LOOK_OF = "0B1BCE4D"  # the jeans item Jason owns, whose look (blue denim) is the one tested in game
# Lucia's side: her slim jeans CFCE184C are named by no outfit file but her own... by none at all, and their
# kit already has the hider below as parent and the carrier's two variants. They are her carrier, drawn from their own
# files (no template). Women wear dresses, skirts and swimsuits with no trousers: those draw the carrier too.
LOWER_F = re.compile(r"^(?:player_story000_00_)?(?:pants|shorts|skirt|basebottoms|dress|shirtdress|fullbody|swimsuit)[a-z]*_fr1_")


def records(lines):
    """Id -> (line of its parent field, parent id) for every top-level kit record; and id -> (line of its look
    field, look)."""
    out, looks, cur = {}, {}, None
    for i, line in enumerate(lines):
        if line.startswith("          " + ID):
            cur = line.strip()[len(ID):-len("</_0x65121749>")].upper()
            out[cur] = (None, "00000000")
        elif cur and line.startswith("          " + PARENT):
            out[cur] = (i, line.strip()[len(PARENT):-len("</_0x080EEC39>")].upper())
        elif cur and line.startswith("          " + LOOK):
            looks[cur] = (i, line.strip()[len(LOOK):-len("</_0xE13EBAF8>")].upper())
        elif line.startswith("        </Item>"):
            cur = None
    return out, looks


def piece_names(kits_json):
    """Kit id -> the piece its Base variant draws, for kits that name one."""
    out = {}
    for k in json.load(open(kits_json, encoding="utf-8")):
        for v in k["variants"]:
            name = next((val for f, val in v["refs"] if f == "_0x41ACF8EB"), None)
            if name and not name.startswith("0x"):
                out[k["id"][2:].upper()] = name
                break
    return out


NEAR = 16  # words each side of a kit id in which a real mention of it has another kit id


def lone_at(data, words, value, ids):
    """Where the outfit file DATA (WORDS, its 32-bit words) holds the kit id VALUE only once, amid other bytes: the two
    words next to it; None where it is a real mention. Real mentions are there more than once, or next to a small
    number, or with another kit id within NEAR words (a list of them, or a kit's copy with its parent's id), or next to
    a word the file holds more than once (a marker, as in a list of names and kinds)."""
    pat, hits = struct.pack("<I", value), []
    at = data.find(pat)
    while at != -1:
        if at % 4 == 0:
            hits.append(at // 4)
        at = data.find(pat, at + 1)
    if len(hits) != 1:
        return None
    i = hits[0]
    if i == 0 or i + 1 >= len(words) or words[i - 1] < 0x10000 or words[i + 1] < 0x10000:
        return None
    if any(words[j] in ids for j in range(max(0, i - NEAR), min(len(words), i + NEAR + 1)) if j != i):
        return None
    near = words[i - 1], words[i + 1]
    if any(data.count(struct.pack("<I", w)) > 1 for w in near):
        return None
    return near


def read():
    """Called for each outfit file that was gone through. build.py counts them for the percentage."""


def shared_kits(folder, kit_ids, own=OWN_OUTFITS, chance=None):
    """The ids of `kit_ids` that the outfit file of any character but the target names. FOLDER holds the extracted
    .zkit files of packs.rpf/packs/base/data/character_kits_streamed.rpf. An id a file holds once (lone_at) next to
    words no other file holds is there by chance and doesn't count: the 2,715 files hold 128 million words, so about
    one kit id in fifty turns up somewhere by chance. Seen: such ids are a men's item in a women's file or
    back as often as not (19 to 18; real mentions 94,688 to 6,960), and as many as 21,251 random numbers give (97 to
    88), while an id held once next to words many files hold is a real mention (115 to 1). Jason's T-shirt AFEC22C6,
    which his own file names 16 times, is in a swimsuit woman's file only that way, so it stayed on him over the
    character; so did 16 more of his clothes and 15 of Lucia's. CHANCE, a set, gets the ids held only by chance."""
    ids, out, paths, others, found_own, maybe = {int(k, 16): k for k in kit_ids}, set(), [], 0, False, {}
    for at, _, names in os.walk(folder):
        paths += [os.path.join(at, n) for n in names if n.endswith(".zkit")]
    for path in paths:
        if os.path.basename(path) == own:
            found_own = True
            continue
        others += 1
        with open(path, "rb") as f:
            data = f.read()
        words = array.array("I", data[:len(data) // 4 * 4])
        for x in set(words) & ids.keys():
            if ids[x] in out:
                continue
            near = lone_at(data, words, x, ids)
            if near is None:
                out.add(ids[x])
            else:
                maybe.setdefault(ids[x], set()).update(near)
        read()
    if not others or not found_own:
        raise ValueError(f"{folder}: {others} outfit files, the target's own {'found' if found_own else 'missing'}")
    maybe = {k: near for k, near in maybe.items() if k not in out}
    need, held = set().union(*maybe.values()), collections.Counter()
    if need:
        for path in paths:  # how many files hold each word next to a lone id
            with open(path, "rb") as f:
                data = f.read()
            held.update(set(array.array("I", data[:len(data) // 4 * 4])) & need)
            read()
    for k, near in maybe.items():
        if any(held[w] > 1 for w in near):
            out.add(k)
        elif chance is not None:
            chance.add(k)
    return out


# A kit whose `_0xEAD733FC` is a colour image in the texture stores shows that image: Jason's Chelsea boots do, with
# the jeans' own shader. Next to it are the surface image (`_0xD689B17F`), a shine image (`_0x9D1000D8`) and, under
# 0x1D543995 where cloth has 0x1A271DE4, a wear pattern. Every item of such a kit has the look 0.
COLOUR, NORMAL = "120d713e5b4bc26b", "f912ffb0fec5ccd3"  # a baseball glove's colour and surface images (2048 x 2048),
IMAGE_STORE = "data/ttdb/peds/ttdb_peds_3_3.ttpf"  # both in this store, and named by no kit and no .zkit
SHINE = "535e13f28ae835fe"  # Jason's henley shirt's: plain cloth. Do not swap it: every other one tried gave lines at all texture cuts
WEAR = "b4d3615307934cc8"  # an even white 4 x 4 image. The boots' own (b46fb7c500240862) marks their sole, and its border drew a hard edge on every model


def wear_images(lines, carrier=CARRIER, own=None):
    """Make every variant of the carrier show the colour and surface images above, or OWN's two. Changes `lines`."""
    colour, normal = own or (COLOUR, NORMAL)
    first, last = record(lines, carrier)
    values = {"_0xEAD733FC": colour, "_0xD689B17F": normal, "_0x9D1000D8": SHINE, "_0x7DEBA6F8": WEAR}
    done = dict.fromkeys(values, 0)
    slots = variants = 0
    for i in range(first, last):
        line = lines[i].strip()
        variants += line.startswith("<_0x3EADDCD7>")
        m = re.match(r'<(_0x[0-9A-F]{8}) hex="1">([0-9a-f]{16})<', line)
        if m and m[1] in values:
            lines[i] = lines[i].replace(m[2], bytes.fromhex(values[m[1]])[::-1].hex())  # stored low byte first
            done[m[1]] += 1
        elif line == "<_0x6098A50E>0x1A271DE4</_0x6098A50E>":
            lines[i] = lines[i].replace("0x1A271DE4", "0x1D543995")
            slots += 1
    if not variants or slots != variants or set(done.values()) != {variants}:
        raise ValueError(f"kit {carrier} is not laid out as expected: {done}, {slots} of {variants}")


def wear_like(lines, carrier=CARRIER, like=CARRIER_LIKE):
    """Give the carrier's variants the cloth (texture and material references) of the same variants of `like`,
    which the model was made from. Changes `lines`."""
    field = re.compile(r'<(_0xEAD733FC|_0xD689B17F|_0x9D1000D8|_0x7DEBA6F8) hex="1">([0-9a-f]{16})<')

    def variants(kid):
        first, last = record(lines, kid)
        out, name = {}, None
        for i in range(first, last):
            line = lines[i].strip()
            if line.startswith("<_0x3EADDCD7>"):
                name = line[len("<_0x3EADDCD7>"):].split("<")[0]
                out[name] = []
            elif name and field.match(line):
                out[name].append((i, *field.match(line).groups()))
        return out

    ours, theirs = variants(carrier), variants(like)
    for name, fields in ours.items():
        if name not in theirs or [f[1] for f in fields] != [f[1] for f in theirs[name]] or len(fields) != 4:
            raise ValueError(f"variant {name} of {carrier} is not laid out like {like}'s")
        for (i, _, old), (_, _, new) in zip(fields, theirs[name]):
            lines[i] = lines[i].replace(old, new)


def redirect(xml_text, kits_json, shared, carrier=CARRIER, pick=LOWER, look_of=LOOK_OF, images=False, like=CARRIER_LIKE):
    """The XML with every item that draws a piece `pick` matches given `carrier` as its parent, and a list of
    (item, the piece it drew). With look_of, every item that then draws the carrier (those, and the carrier's own
    items) also takes that item's look, so all of them show one texture. Items in `shared` are left alone. With `images` the
    carrier shows the model's own images instead of the jeans' cloth (wear_images), and the look is 0."""
    lines = xml_text.split("\n")
    (recs, looks), names = records(lines), piece_names(kits_json)
    if carrier not in recs:
        raise ValueError(f"the carrier kit {carrier} is not in the file")
    if carrier in shared:
        raise ValueError(f"other characters wear the carrier kit {carrier}")
    if images:
        wear_images(lines, carrier, images if isinstance(images, (list, tuple)) else None)
    elif like:
        wear_like(lines, carrier, like)

    def drawn(kid):
        seen = set()
        while kid not in names and kid in recs and kid not in seen and recs[kid][1] != "00000000":
            seen.add(kid)
            kid = recs[kid][1]
        return kid, names.get(kid)

    changed = []
    for kid, (line, parent) in recs.items():
        if line is None or parent == "00000000" or kid in names or kid == carrier:
            continue  # base kits (they name pieces) and the carrier stay
        base, name = drawn(kid)
        if not name or not pick.search(name) or base == carrier or parent == carrier or kid in shared:
            continue
        lines[line] = lines[line].replace(f"0x{parent}<", f"0x{carrier}<").replace(f"0x{parent.lower()}<", f"0x{carrier}<")
        changed.append((kid, name))
    if look_of:
        if look_of not in looks:
            raise ValueError(f"{look_of} has no look field")
        look = "00000000" if images else looks[look_of][1]
        wearers = {k for k, _ in changed} | {k for k, (line, parent) in recs.items() if parent == carrier and k not in names}
        for k in wearers:
            if k in looks and looks[k][1] != look:
                i, old = looks[k]
                lines[i] = lines[i].replace(f"0x{old}<", f"0x{look}<")
    return "\n".join(lines), changed


# ---------- hiding the rest of the target ----------
#
# A base kit's variant holds a hide list, _0x35FF19D7: { layer, 256 bits }, rising by layer. Bit n switches off the
# triangles of region n on that layer, and a vertex's region is its second-texture colour's first byte - 1 (slot 26;
# 0 = no region). Its _0x83698D93 names variants that other worn items switch to: at 0x612D31EA hair and beards
# draw the game's own invisible piece, as they do under a full-head mask.
HIDER = "6F696CAC"  # trousers kit with the carrier's two variants, a hide list in each, and the tags of the carrier's old
#                     parent. No character's file names it; its one user is a pair of Lucia's jeans
HIDER_USER, HIDER_TWIN = "CFCE184C", "C2335420"  # those jeans, and the kit they get as parent instead: the same tags and
#                     nearly the same hide lists (18 regions differ, and it also hides boot tops)
CARRIER_PARENT = "14156F6C"  # the carrier's old parent
HIDER_LAYER = "0x64B4D967"  # the layer the carrier was on under it (the trousers' own)
NOTHING = "9896B788"  # a men's base kit that draws the game's invisible piece
HIDE_LAYERS = ("0xB4D9D470",  # body: torso, arms, hands
               "0xE0622B84",  # legs and feet
               "0xC31870ED",  # head, eyes, teeth
               "0xD23C8F39",  # body hair: chest and arms. The three hair items in his outfit file are shared, so they stay
               # garments with regions, for the ones he shares with others, which keep their own piece:
               "0xFE838E0E", "0x6593DC29",  # socks, shoes. The shorter list has no room for boots (0xBF1F8F5F), and
               # he owns none that others wear; a list can be lengthened, but that moves 10 MB of the file: not tried
               "0xF0ACEDC1")  # hats (only in the longer list)
# The hider's variants name 4. 0x90E97AD8, which full-head masks name too, is no kit's variant, so its
# place went to the face kits' versions that draw nothing.
HIDE_TAGS = ("0x6E40CCF6",  # what all trousers name first: the genitals and their hair are not drawn
             "0x612D31EA",  # what the full-head masks name: hair and beards draw the invisible piece
             "0xB7D41D28",  # lashes and brows (3 kits, among them her own lashes)
             "0x337B1E77")  # teeth, eye covers and some eyes (10 kits, among them the women's and men's teeth)
WORN = re.compile(r"^(?:player_story000_01_|s01_|cs_jason_)?(?:tshirt|shirt|tanktop|sweatshirt|hoodie|jacket|gilet|vest|basetops|"
                  r"shoes|boots|socks|gloves|hat|shades|specs|necklace|bracelet|watch|rings|piercings|chesthair|bodyhair|undies|"
                  r"helmet(?:cycle|motor|tactical))[a-z]*_mr1_")  # the last line: a bike helmet inside the head


# cs_<anyone>_ too: a crop top of the shops is named after a scene's character. What others wear stays shared and is not touched
WORN_F = re.compile(r"^(?:player_story000_00_|s00_|cs_[a-z]+_)?(?:tshirt|shirt(?!dress)|tanktop|sweatshirt|hoodie|jacket|gilet|vest|"
                    r"basetops|bra|bodice|lingerie|undies|shoes|boots|socks|gloves|hat|shades|specs|necklace|bracelet|watch|"
                    r"rings|piercings|bodyhair|bodychains|fingernails|toenails|"
                    r"helmet(?:cycle|motor|tactical))[a-z]*_fr1_")
NOTHING_F = "88A9469C"  # a women's base kit that draws the invisible piece (43 items have it already)

NAILS_F = ("a4cac053dcd3c289", "9e82036702104a3b")  # the name64 of the two pieces as the file stores them, low byte first
TOENAILS_F = ("3CAEDF7A", "9978F936", "70DAE552", "AA97ECE9", "312DF4E4")  # the kits of toenailsnatural_fr1_000 in the list;: hers come from here

# hidden hats and eyewear. Under NOTHING they lose what their own kit says of them (2A8CDB1D, B2D4D13D = HEAD and more), and
# swapping them didn't clear the police's face icon. They get a real hat or shades kit as parent instead, whose every
# variant draws the invisible piece. No outfit file of the 2,715 names these four, and all their items are hidden ones.
HEADWEAR = re.compile(r"^(?:player_story000_0[01]_|s0[01]_|cs_jason_|cs_lucia_)?(hat|shades|specs|helmet)[a-z]*_[mf]r1_")
# Jason's empty hat was the cowboy hat 33B17E0C, which lies about at a yard sale and at the mini golf: now a bucket hat with one item, which
# moves to its like.
SPARE_HAT = ("40A5034B", "A43551DE", "74106A21")
EMPTY_HEADWEAR = {"jason": {"hat": "40A5034B", "shades": "60891A20", "specs": "34CE0A40", "helmet": "7B9A3593"},
                  "lucia": {"hat": "5A07C772", "shades": "96C46F16", "specs": "73884CE0", "helmet": "72DBE866", "cycle": "0B06EDC2", "race": "E60B26EF"}}
# Helmets keep what the police may go by: the slot, HEAD, and where there is an unused kit of it the type (2A8CDB1D). Headbands, pirate
# bandanas and headphones have no unused kit at all, so they stay as they are.
# What a helmet covers (hair; eyes and hair; eyes, face and hair) and whether glasses cover the eyes comes from the kit too, and the police
# go by it: cycle covers the hair, helmet the eyes as well, race everything. The empty kit must say the same as the item's own.
HELMET_KIND = {"0B06EDC2": "cycle", "31F8E66F": "cycle", "DB552902": "cycle", "E0FB4903": "cycle",
               "E60B26EF": "race", "ADD14260": "race", "AB4D9D47": "race", "1544F899": "race"}
# The men's have one empty kit only. With both leads replaced they take the women's (the invisible piece of those hangs on 120 men's items
# in the game as well); with Jason alone they can't: Lucia wears them. See mens_helmets().
HELMET_KIND_M = {"523C824A": "cycle", "A045E3CF": "cycle", "8554B6D6": "cycle", "F7426D51": "cycle", "D18B497C": "cycle",
                 "475FAD95": "race", "93053688": "race"}
CLEAR = {"73884CE0": ("0x4740587A", "0x5C1BD7B7")}  # women's glasses: no clear ones without a wearer, so sunglasses that say "clear" instead of "covers the eyes"


EXTRA = re.compile(r"^helmet")  # see hide_target

# hidden shoes. The game takes an outfit only when a worn piece says it is a shoe (002F77D9 holds 11BD1F84, exe 0x2777120);
# under NOTHING none did, so every try-on failed and the clothes shops had a padlock on everything. They get a flat
# shoe kit as parent instead, whose every variant draws the invisible piece. Nobody's outfit names these two.
SHOES = re.compile(r"^(?:player_story000_0[01]_|s0[01]_|cs_[a-z]+_)?(?:shoes|boots)[a-z]*_[mf]r1_")
EMPTY_SHOES = {"jason": "EBE3D167", "lucia": "EDF87784"}
SHOE_MARK = "0x11BD1F84"


# their own hair and beards draw nothing at all. The hider's variant name did it in play, but in the prologue Jason's mullet
# and beard stuck out beside the chin: there he wore his real trousers and a cap.
OWN_HAIR = {"jason": re.compile(r"^(?:player_story000_01_|cs_jason_)(?:hair|beard)"), "lucia": re.compile(r"^(?:player_story000_00_|cs_lucia_)hair")}
EMPTY_HAIR = {"jason": {"hair": "6988AE59", "beard": "3D68B7C6"}, "lucia": {"hair": "D2ECD9F0"}}  # of those, one the lead alone wears
LEAD_HAIR = {"C81A2FCB"}  # hairbob_mr1_014: no outfit file but Jason's names it, and all 42 outfits of the list with it are his
ANY_HAIR = re.compile(r"^(?:player_story000_0[01]_|cs_[a-z_]+?_)?(?:hair|beard|wigs)[a-z]*_[mf]r1_")  # also wigs and other story characters' styles
FACE_HAIR = re.compile(r"^(?:player_story000_0[01]_|cs_[a-z_]+?_)?(?:brows|lashes)[a-z]*_[mf]r1_")  # brows and lashes (strands: blanking .zdd doesn't stop them)
# Their own eyelash items stay in the lashes slot (0x83A664E7) and draw nothing:
# - Lucia's 5305781B -> D76E68C3 -> 2D580594: D76E68C3's 0xB7D41D28 variant is all zeros, while 2D580594 already hides
#   with the invisible piece (a2a07dbbc5a1491a); reparenting 5305781B straight to 2D580594 uses it.
# - Jason's 5D08BCE5 -> 1C25D5E8: 1C25D5E8 has no hide variant at all; after story.split() moves the 7 NPCs off 5D08BCE5
#   to 73C1EDB8, 1C25D5E8 has no other child and gets the invisible piece directly.
LASHES_PARENT = {"lucia": (("5305781B", "2D580594"),)}
LASHES_EMPTY = {"jason": (("1C25D5E8", "5D08BCE5"),)}


def hidden_parents(target):
    """The kits a hidden item of TARGET may have as its parent."""
    return {TARGETS[target]["nothing"], EMPTY_SHOES[target], *EMPTY_HEADWEAR[target].values()}


def mens_helmets(xml_text, game_text):
    """With both leads replaced: Jason's hidden helmets hang on the empty kit that covers what they cover in the game. Returns the list and them."""
    lines = xml_text.split("\n")
    recs, was = records(lines)[0], records(game_text.split("\n"))[0]
    mine, hers = EMPTY_HEADWEAR["jason"]["helmet"], EMPTY_HEADWEAR["lucia"]

    def draws(kit):
        first, last = record(lines, kit)
        return {m[1] for x in lines[first:last] if (m := re.search(r'<_0x41ACF8EB hex="1">([0-9a-f]{16})<', x))}
    nothing = set().union(*(draws(t["nothing"]) for t in TARGETS.values()))
    if not all(draws(k) <= nothing for k in (mine, hers["cycle"], hers["race"])):
        return xml_text, []  # one lead only: the other still wears these
    moved = []
    for kid, (line, parent) in recs.items():
        kind = HELMET_KIND_M.get(was[kid][1]) if kid in was and line is not None and parent == mine else None
        if kind:
            lines[line] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{hers[kind]}<", lines[line])
            moved.append(kid)
    return "\n".join(lines), moved


def empty_kit(lines, kid, nothing):
    """Every variant of kit KID draws the invisible piece, with the references NOTHING's own variant for it has. Changes `lines`."""
    ref = re.compile(r'<_0x(41ACF8EB|EAD733FC|D689B17F|9D1000D8) hex="1">([0-9a-f]{16})<')
    first, last = record(lines, nothing)
    want = {m[1]: m[2] for i in range(first, last) if (m := ref.search(lines[i])) and int(m[2], 16)}
    if len(want) != 4:
        raise ValueError(f"kit {nothing} is not laid out as expected")
    first, last = record(lines, kid)
    done = 0
    for i in range(first, last):
        m = ref.search(lines[i])
        if m:
            lines[i] = lines[i].replace(m[2], want[m[1]])
            done += 1
    if not done or done % 4:
        raise ValueError(f"kit {kid}: {done} references")


# Each target's wardrobe: carrier kit, the kit its cloth is copied from (None: its own), outfit file, what draws the
# carrier, what draws nothing, and the invisible kit.
TARGETS = {
    "jason": {"carrier": CARRIER, "like": CARRIER_LIKE, "own": OWN_OUTFITS, "lower": LOWER, "worn": WORN, "nothing": NOTHING,
              # his brows item: strands, which the blanked piece doesn't stop. Three others'
              # outfits name it too (cs_wyman, ie_vrbow_m_00, m_ban_setup_m_00): they lose their brows meanwhile
              },
    "lucia": {"carrier": "CFCE184C", "like": None, "own": "player_story000_00.zkit", "lower": LOWER_F, "worn": WORN_F,
              "nothing": NOTHING_F, "empty": ("998D7603", *TOENAILS_F), "empty_shared_ok": TOENAILS_F,
              # her nails, which the shared items kept (toenails showed under the feet): toenailsnatural_fr1_000,
              # fingernailsnatural_fr1_000, blanked in the copies of her own outfit file only
              "blank_refs": NAILS_F},
}


def blank_outfit_refs(data, pieces):
    """A lead's own outfit file (.zkit) with the kits that draw PIECES drawing nothing. The file holds its own copy of
    every kit it uses, and the game draws the lead from that copy, not from the .zmt. In a copy the Base variant's four references (piece, colour,
    surface, shine) are 8 bytes each, high byte first, after the slot's hash; all four become 0, as in the invisible
    kits. Returns the new bytes and how many copies changed."""
    out, n = bytearray(data), 0
    for piece in pieces:
        pat = int(piece, 16).to_bytes(8, "big")
        at = data.find(pat)
        while at != -1:
            if at % 8 == 0:
                out[at:at + 32] = bytes(32)
                n += 1
            at = data.find(pat, at + 1)
    return bytes(out), n


def record(lines, kid):
    """(first, last) line of a kit's record."""
    for i, line in enumerate(lines):
        if line.startswith("          " + ID) and line.strip()[len(ID):-len("</_0x65121749>")].upper() == kid:
            for j in range(i, len(lines)):
                if lines[j].startswith("        </Item>"):
                    return i, j
    raise ValueError(f"kit {kid} is not in the file")


def hide_target(xml_text, kits_json, shared, carrier=CARRIER, target="jason", mine=()):
    """The XML in which wearing the carrier hides the wearer's head, hair, beard and skin, and every wardrobe item of
    men's tops, shoes, hats, eyewear and jewellery that no other character wears (`shared`) draws nothing. Tops have
    no regions, so a top he shares with others shows over the character. Values only. Returns it, the number of variants
    whose hide lists changed, and the list of (item, piece it drew)."""
    lines = xml_text.split("\n")
    (recs, _), names = records(lines), piece_names(kits_json)

    def reparent(kid, old, new):
        line, parent = recs[kid]
        if parent != old:
            raise ValueError(f"kit {kid} has parent {parent}, not {old}")
        lines[line] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{new}<", lines[line])

    # The hider's users: Lucia's jeans as the game has it; Jason's carrier when he is in; both when both are. Built
    # Jason first: his build hands her jeans to the twin, hers takes them back (they are her carrier).
    users = {k for k, (_, parent) in recs.items() if parent == HIDER}
    if not users <= {HIDER_USER, CARRIER} or recs[HIDER][1] != "00000000" or HIDER in shared:
        raise ValueError(f"kit {HIDER} is used by {sorted(users)}: not the file this was made for")
    if target == "jason":
        if HIDER_USER in users:
            reparent(HIDER_USER, HIDER, HIDER_TWIN)
        if carrier not in users:
            reparent(carrier, CARRIER_PARENT, HIDER)
    else:
        if carrier != HIDER_USER:
            raise ValueError(f"Lucia's carrier is {HIDER_USER}, not {carrier}")
        if carrier not in users:
            reparent(carrier, HIDER_TWIN, HIDER)
    worn, nothing = TARGETS[target]["worn"], TARGETS[target]["nothing"]
    first, last = record(lines, HIDER)
    variants, i = 0, first
    while i < last:
        line = lines[i].strip()
        if line.startswith("<_0x1D52BC91>"):
            lines[i] = re.sub(r"0x[0-9A-Fa-f]{8}<", HIDER_LAYER + "<", lines[i])
        elif line.startswith("<_0x83698D93 n="):
            for k, tag in enumerate(HIDE_TAGS, 1):
                if not re.fullmatch(r"<Item>0x[0-9A-F]{8}</Item>", lines[i + k].strip()):
                    raise ValueError("a variant names fewer variants than expected")
                lines[i + k] = re.sub(r"0x[0-9A-F]{8}", tag, lines[i + k])
        elif line.startswith("<_0x35FF19D7 n="):
            n = int(line.split('"')[1])
            if not 4 <= n <= len(HIDE_LAYERS):
                raise ValueError(f"a hide list of {n} layers")
            for k, layer in enumerate(sorted(HIDE_LAYERS[:n], key=lambda x: int(x, 16))):
                a, b = i + 2 + 4 * k, i + 3 + 4 * k
                if "<_0x6098A50E>0x" not in lines[a] or '<_0x063FA3F2 hex="1">' not in lines[b]:
                    raise ValueError("a hide list is not laid out as expected")
                lines[a] = re.sub(r"0x[0-9A-F]{8}<", layer + "<", lines[a])
                lines[b] = re.sub(r">[0-9a-f]{64}<", ">" + "f" * 64 + "<", lines[b])
            variants += 1
        i += 1

    # helmets stay on whoever else an outfit of the list puts them on
    own_lists, others = {tuple(o) for o in mine}, set()
    for part in xml_text.split('<Item type="_0xA9D57751">')[1:]:
        one = re.findall(r'<Item type="_0x67E54CB2">\s*<_0x65121749>0x([0-9A-F]{8})<', part)
        if tuple(one) not in own_lists:
            others |= set(one)
    hidden = []
    if target == "jason" and recs[SPARE_HAT[1]][1] == SPARE_HAT[0]:
        reparent(SPARE_HAT[1], SPARE_HAT[0], SPARE_HAT[2])
        recs[SPARE_HAT[1]] = (recs[SPARE_HAT[1]][0], SPARE_HAT[2])
    for kid, (line, parent) in recs.items():
        if line is None or parent in ("00000000", nothing) or kid in names or kid in shared:
            continue
        seen, at = set(), kid
        while at not in names and at in recs and at not in seen:
            seen.add(at)
            at = recs[at][1]
        if worn.search(names.get(at, "")):
            if EXTRA.match(names[at]) and kid in others:
                continue
            wear = HEADWEAR.match(names[at])
            kind = wear and (HELMET_KIND.get(parent, wear[1]) if wear[1] == "helmet" else wear[1])
            if kind not in EMPTY_HEADWEAR[target]:
                kind = wear and wear[1]
            goal = EMPTY_HEADWEAR[target][kind] if wear else EMPTY_SHOES[target] if SHOES.match(names[at]) else nothing
            if goal != parent:
                reparent(kid, parent, goal)
            hidden.append((kid, names[at]))
    first, last = record(lines, EMPTY_SHOES[target])
    if not any(SHOE_MARK in x for x in lines[first:last]):
        raise ValueError(f"kit {EMPTY_SHOES[target]} is no shoe")
    for kid in sorted({EMPTY_SHOES[target], *EMPTY_HEADWEAR[target].values()}):
        if kid in shared:
            raise ValueError(f"other characters wear kit {kid}")
        empty_kit(lines, kid, nothing)
        if kid in CLEAR:
            first, last = record(lines, kid)
            spot = [i for i in range(first, last) if lines[i].strip() == f"<Item>{CLEAR[kid][0]}</Item>"]
            if len(spot) == 1:
                lines[spot[0]] = lines[spot[0]].replace(*CLEAR[kid])
            elif not any(CLEAR[kid][1] in x for x in lines[first:last]):
                raise ValueError(f"kit {kid} is not laid out as expected")
    for kid in sorted(k for k in recs if OWN_HAIR[target].search(names.get(k, ""))):
        if kid not in shared:
            empty_kit(lines, kid, nothing)
            hidden.append((kid, names[kid]))
    # hair others wear too (his mullet, most of her styles) keeps its kit; the items only the lead has take an emptied kit instead
    sex = "_mr1_" if target == "jason" else "_fr1_"
    # The list holds the lead's own outfits too (MINE, as the lead's file has them): those don't count. A bob only Jason wears counted as
    # somebody else's, and with a cap on, its hat version stuck out beside his neck. LEAD_HAIR: also named by
    # outfits of his that only the list has.
    mine, dressed = {tuple(o) for o in mine}, set()
    for part in xml_text.split('<Item type="_0xA9D57751">')[1:]:
        one = re.findall(r'<Item type="_0x67E54CB2">\s*<_0x65121749>0x([0-9A-F]{8})<', part)
        if tuple(one) not in mine:
            dressed |= set(one) - LEAD_HAIR
    for kid, (line, parent) in recs.items():
        if line is None or parent == "00000000" or kid in names or kid in shared or kid in EMPTY_HAIR[target].values():
            continue
        seen, at = set(), kid
        while at not in names and at in recs and at not in seen:
            seen.add(at)
            at = recs[at][1]
        kind = ANY_HAIR.match(names.get(at, ""))
        # never another story character's, nor a common style some outfit of the list names (others would go bald; story.patch swaps those in the lead's)
        kind = kind and (OWN_HAIR[target].search(names[at]) or not names[at].startswith(("cs_", "player_")) and kid not in dressed)
        goal = kind and sex in names[at] and EMPTY_HAIR[target].get("beard" if "beard" in names[at] else "hair")
        if goal and parent != goal:
            reparent(kid, parent, goal)
            hidden.append((kid, names[at]))
    for item, goal in LASHES_PARENT.get(target, ()):
        if item in recs and item not in shared:
            parent = recs[item][1]
            if parent != goal:
                reparent(item, parent, goal)
                recs[item] = (recs[item][0], goal)
                hidden.append((item, names.get(parent, "lashes")))
    for kit, item in LASHES_EMPTY.get(target, ()):
        if kit in recs and item not in shared and {k for k, (_, p) in recs.items() if p == kit} == {item}:
            empty_kit(lines, kit, nothing)
            hidden.append((kit, names.get(kit, "lashes")))
    # kits of her own that draw a piece no hide list reaches: her teeth (teethmodular_fr1_000, no regions; the item
    # 9A20772D that 916 women share stays). Their Base draws nothing, as the invisible kits' Base does: all zeros.
    for kid in TARGETS[target].get("empty", ()):
        if kid in shared and kid not in TARGETS[target].get("empty_shared_ok", ()):
            continue
        first, last = record(lines, kid)
        for i in range(first, last):
            if re.search(r"<_0x(41ACF8EB|EAD733FC|D689B17F|9D1000D8) hex=\"1\">[0-9a-f]{16}<", lines[i]):
                lines[i] = re.sub(r">[0-9a-f]{16}<", ">" + "0" * 16 + "<", lines[i])
            if lines[i].strip().startswith("</_0xE7CB9E1B>"):  # only the Base variant's
                break
        hidden.append((kid, "emptied"))
    for kid in TARGETS[target].get("draw_nothing", ()):
        first, last = record(lines, kid)
        for i in range(first, last):
            if lines[i].startswith("          " + PARENT):
                lines[i] = re.sub(r"0x[0-9A-Fa-f]{8}<", "0x" + TARGETS[target]["nothing"] + "<", lines[i])
                hidden.append((kid, "brows"))
                break
    return "\n".join(lines), variants, hidden


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("xml")
    ap.add_argument("kits")
    ap.add_argument("out")
    ap.add_argument("--outfits", required=True, help="the extracted .zkit files (every character's outfit file)")
    ap.add_argument("--carrier", default=CARRIER)
    ap.add_argument("--look-of", default=LOOK_OF, help="the item whose look all of them take (empty: keep their own)")
    a = ap.parse_args()
    text = open(a.xml, encoding="utf-8").read()
    shared = shared_kits(a.outfits, records(text.split("\n"))[0])
    text, changed = redirect(text, a.kits, shared, a.carrier.upper(), look_of=a.look_of.upper() or None)
    open(a.out, "w", encoding="utf-8", newline="\n").write(text)
    for kid, name in changed:
        print(f"  {kid} {name}")
    print(f"{len(changed)} items now draw kit {a.carrier.upper()}", file=sys.stderr)


if __name__ == "__main__":
    main()
