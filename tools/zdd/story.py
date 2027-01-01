"""A lead's story outfits. Her own outfit file (.zkit) lists 279 outfits as (item, variant) pairs. An item that others
wear too keeps its own piece (wardrobe.py), so an outfit with such trousers shows half of the real lead. Here those pairs name other
items instead: what is worn on the legs an item that draws the carrier, what else would show an item that draws nothing. Only this
file changes, so nobody else does. Sizes stay the same."""
import re
import wardrobe
from things import FIRST, NAMED, THINGS

LEGS = re.compile(r"^(?:player_story000_00_|s00_)?(?:pants|shorts|skirt|basebottoms|dress|shirtdress|fullbody|swimsuit|undies|lingeriebodysuit|bodysuit)[a-z]*_f[rb]1_|^cs_lucia_legacypedcs")
COVER = re.compile(r"^cs_lucia_legacyheadcs|^(?:piercings|headphones)|^cs_[a-z]+_(?:tanktop|tshirt|shirt(?!dress)|jacket|hoodie|sweatshirt|necklace|bra|shoes|boots)|^s01_watch")
WEAR = "2BA464B3"  # an item of her own file that draws the carrier
# the same for Jason: his private copies kept their colours (his body turned black in the first cutscene, and
# many of his outfits have trousers that others wear too
LEGS_M = re.compile(r"^(?:player_story000_01_|s01_|cs_jason_)?(?:pants|shorts|fullbody|swimsuit|undies|basebottoms|dress)[a-z]*_mr1_|^cs_jason_legacypedcs")
COVER_M = re.compile(r"^cs_jason_(?!.*(?:head|hair|eye|teeth|brow|lash))|^cs_jason_legacyheadcs|^(?:piercings|headphones)")
SIDES = {"lucia": (LEGS, COVER, wardrobe.WORN_F, WEAR), "jason": (LEGS_M, COVER_M, wardrobe.WORN, "683E9B0A")}


def le(h):
    return int(h, 16).to_bytes(4, "little")


def outfits(xml):
    """The items of every outfit in the file, from vicerpf's XML of it."""
    return [re.findall(r'<Item type="_0x67E54CB2">\s*<_0x65121749>0x([0-9A-F]{8})<', q) for q in xml.split('<Item type="_0xA9D57751">')[1:]]


BASE = 0x44E21C90  # joaat of "Base", as an outfit names the variant an item is worn in
VARIANTS = (BASE, 0x0CA9532A)  # the only two the carriers and their parent have


def patch(data, lists, before, after, names, target="lucia"):
    """DATA with its outfits changed; BEFORE, AFTER: the list's records (wardrobe.records()[0]) as the game has them and as built."""
    carrier, nothing = wardrobe.TARGETS[target]["carrier"], wardrobe.TARGETS[target]["nothing"]
    LEGS, COVER, WORN, WEAR = SIDES[target]  # noqa: N806

    def base(k):
        seen = set()
        while k not in names and k in before and before[k][1] != "00000000" and k not in seen:
            seen.add(k)
            k = before[k][1]
        return names.get(k, "")
    hide = sorted(k for k, (_, p) in after.items() if p == nothing and k in before)[0]
    shoe = sorted(k for k, (_, p) in after.items() if p == wardrobe.EMPTY_SHOES[target] and k in before and k not in names)[0]
    if after[WEAR][1] != carrier:
        raise ValueError(f"{WEAR} doesn't draw the carrier")
    bald = {"beard": wardrobe.EMPTY_HAIR[target]["hair"], **wardrobe.EMPTY_HAIR[target]}
    locks = {kind: sorted(k for k, (_, p) in after.items() if p == kit and k in before and k not in names)[0] for kind, kit in bald.items()}
    swap = {}
    for k, (_, parent) in after.items():
        n = base(k)
        if not n or parent == carrier:
            continue
        if LEGS.search(n):  # hidden underwear too: an outfit of nothing else would show the lead's own body
            swap[k] = WEAR
        elif wardrobe.ANY_HAIR.match(n):  # hair others wear too (his mullet): an emptied style of the lead's own instead
            if parent not in bald.values():
                swap[k] = locks["beard" if "beard" in n else "hair"]
        elif parent in wardrobe.hidden_parents(target):
            continue
        elif wardrobe.EXTRA.match(n) and WORN.search(n):  # a helmet that draws nothing, not just any item that draws nothing
            swap[k] = sorted(x for x, (_, p) in after.items() if p == wardrobe.EMPTY_HEADWEAR[target]["helmet"] and x in before and x not in names)[0]
        elif WORN.search(n) and wardrobe.SHOES.match(n):  # still a shoe for the game, or the shops lock everything (wardrobe.EMPTY_SHOES)
            swap[k] = shoe
        elif COVER.search(n) or WORN.search(n):
            swap[k] = hide
    # The pairs of all outfits lie one after another: the item, then its variant. LISTS (the outfits as vicerpf reads them, in order)
    # says where each begins, and every item must be the one it says.
    word = lambda i: int.from_bytes(data[i:i + 4], "little")  # noqa: E731
    flat = [int(k, 16) for one in lists for k in one]
    first, start = flat[0].to_bytes(4, "little"), data.find(flat[0].to_bytes(4, "little"))
    while start != -1 and not (start + 8 * len(flat) <= len(data) and all(word(start + 8 * n) == k for n, k in enumerate(flat))):
        start = data.find(first, start + 1)
    if start == -1:
        raise ValueError("the outfits don't lie in the file as expected")
    out, done, at, shown, fixed = bytearray(data), 0, start, 0, 0
    for one in lists:
        drawn = any(after.get(k, (0, ""))[1] == carrier for k in one if k not in STAYS[target])
        seen = False
        for k in one:
            new = swap.get(k)
            if k in STAYS[target]:  # worn besides whatever else draws her, and counted by nobody
                new = None
            elif after.get(k, (0, ""))[1] == carrier:  # a skirt over leggings: the first one draws her, the rest nothing
                new, seen = (hide if seen else None), True
            if new == WEAR and drawn:  # one item draws the character, a second one would lie on it
                new = hide
            if new:
                out[at:at + 4] = le(new)
                done += 1
                drawn |= new == WEAR
            if (new == WEAR or not new and after.get(k, (0, ""))[1] == carrier) and word(at + 4) not in VARIANTS:
                # worn in a variant the carrier lacks nothing is drawn and nothing hidden: the real lead stood there, naked (seen in
                # game: her prison phone scene, trousers in DAFF4881)
                out[at + 4:at + 8] = BASE.to_bytes(4, "little")
                fixed += 1
            at += 8
        shown += drawn
    print(f"  {fixed} items that draw the character were worn in a variant it doesn't have, now in Base")
    new = iter([(int.from_bytes(out[i:i + 4], "little"), int.from_bytes(out[i + 4:i + 8], "little")) for i in range(start, at, 8)])
    patch.pairs = [[next(new) for _ in one] for one in lists]  # for both_copies()
    return bytes(out), shown, done


MENU = set()  # what the shops and wardrobes offer, see menu()
HELD = set()  # what the game puts on people by itself or can give the leads, see menu(): no copy goes over any of it
# Room for a copy when the better places are full: clothes and jewellery no outfit and no menu names. Not what a script or the barber may
# put on somebody (masks, helmets, armour, hair, faces, bodies).
KEEP = re.compile(r"hair|beard|wig|brow|lash|stubble|mustache|goatee|eye|teeth|head|hand|feet|nude|nails|scextra|mannequin|helmet|mask|wrap|armor|goggle|"
                  r"costume|camera|backpack|bagstrap|light|badge|tag|legacy|towel|medical|bandage|cast")


def unused(name):
    return bool(re.search("_[mf]r1_", name)) and not KEEP.search(name)


def worn_sets(data):
    """The words of kit_settings.zmt but for its table of hats, glasses and shoes, whose rows are 1 or 257, item, variant, 0, 0: what is
    left are the sets of clothes the game puts on people by itself. A copy may go over an item that only the table knows."""
    import array
    w = array.array("I", data[:len(data) // 4 * 4])
    return {w[i] for i in range(1, len(w) - 3) if not (w[i - 1] in (1, 257) and w[i + 2] == 0 == w[i + 3])}


def menu(data, defaults=b"", catalog=b""):
    """The ids in data.rpf/data/dynamic_art/shop_swatches.zmt: every item the shops' and wardrobes' menus show (6,461 of the list's).
    A copy for somebody else must not go over one of them: a cap held a mannequin's shorts, so trying it on took off the trousers that
    draw Lucia and the real one stood there."""
    import array
    MENU.clear()
    MENU.update(array.array("I", data[:len(data) // 4 * 4]))
    # HELD, the sets of kit_settings.zmt and what catalog_sp.zmt (the story's items) has besides the menus: no outfit file and no menu names
    # Jason's underwear 41BC0FED, so a pair of somebody's basketball shorts went over it, and he wore them as "Underwear"
    #. What the menus offer stays the last place for a copy the lead cannot do without, as before.
    HELD.clear()
    HELD.update(NAMED)
    HELD.update((worn_sets(defaults) | set(array.array("I", catalog[:len(catalog) // 4 * 4]))) - MENU)


def split(text, folder, own, shared, names, target="lucia"):
    """What the lead wears in her outfits and others wear too can't draw the carrier without changing them. So the others get a copy of such an item under a new id, in the list and in their own files, and the first
    one is hers alone. Legs, and the tops worn with trousers shared by inmates. Returns the list with the copies, SHARED without hers,
    {file: its new bytes} and {old id: new id}."""
    import os
    lines = text.split("\n")
    recs = wardrobe.records(lines)[0]

    def base(k):
        seen = set()
        while k not in names and k in recs and recs[k][1] != "00000000" and k not in seen:
            seen.add(k)
            k = recs[k][1]
        return names.get(k, "")
    worn, more, ready = outfits(own), set(), []  # MORE: outfits of the list that are hers by what is in them, READY: their pieces
    if target == "lucia":
        hers = lambda k: k in recs and k not in shared and (LEGS.search(base(k)) or wardrobe.WORN_F.search(base(k))) and (int(k, 16) in MENU or "player_story000_00" in base(k))  # noqa: E731
        for p in text.split(ONE)[1:]:
            one, k = [m[2] for m in PAIR.finditer(p)], re.search(r"<_0x65121749>0x([0-9A-F]{8})<", p)[1]
            if any(base(x).startswith("mannequin") for x in one):
                continue
            if any(map(hers, one)):
                more.add(k)
            if k in more or int(k, 16) in MENU:
                ready.append(one)
    take = {ALWAYS[target], *ALSO[target], *HIDE_LASHES[target]} & shared  # the eyebrows, lashes and hands, see always()
    if target == "lucia":
        take |= {k for one in worn for k in one if k in shared and k in recs and LEGS.search(base(k))}
        take |= {k for one in worn if any("pantsscrubs" in base(k) for k in one) for k in one
                 if k in shared and k in recs and wardrobe.WORN_F.search(base(k))}
    take |= WORN_ALONE[target] & shared
    # What the menus offer a lead and others wear too: her trousers and dresses would show the real Lucia, tops and hats lie on the character
    legs, worn_re = (LEGS, wardrobe.WORN_F) if target == "lucia" else (LEGS_M, wardrobe.WORN)
    offered = {k for k in shared if k in recs and int(k, 16) in MENU and k not in names and recs[k][1] != "00000000"} - take
    must = take | {k for k in offered if legs.search(base(k))}
    # a scene's tops that the menus offer as well: a black crop top showed under the sweater
    scene = re.compile(r"^cs_[a-z]+_(?:tanktop|tshirt|shirt(?!dress)|jacket|hoodie|sweatshirt)[a-z]*_fr1_" if target == "lucia" else r"$^")
    take = must | {k for k in offered if worn_re.search(base(k)) or scene.search(base(k))}
    # and the clothes those outfits of the list wear: a bikini others wear too showed on her hips. They come last
    # and get no item the shops sell; hats, glasses and jewellery stay as they are.
    small = re.compile(r"(?:^|_)(?:hat|shades|specs|fingernails|toenails|piercings|bracelet|ring|necklace|earring|watch|helmet|gloves|shoes|boots|socks|scarf|belt|bag)")
    wish = {k for one in ready for k in one if k in shared and k in recs and recs[k][1] != "00000000" and k not in names
            and (LEGS.search(base(k)) or wardrobe.WORN_F.search(base(k))) and not small.search(base(k))} - take
    take |= wish
    # The list can't grow: each copy goes over an item of the same layout that no outfit file names, no item has as its parent:
    # first another story character's, else one colour of a woman's shop trousers or skirt (she would show the real lead in that one).
    import array
    named, parents = set(), {p for _, p in recs.values()}
    for at, _, found in os.walk(folder):
        for f in found:
            if f.endswith(".zkit"):
                d = open(os.path.join(at, f), "rb").read()
                named |= set(array.array("I", d[:len(d) // 4 * 4]))
                read()
    named |= {int(m[2], 16) for p in text.split(ONE)[1:] for m in PAIR.finditer(p)}  # the list's own outfits name items too
    spans, first = {}, None
    for i, line in enumerate(lines):
        if line == '        <Item type="_0xF795E8BA">':
            first = i
        elif first is not None and line == "        </Item>":
            m = re.fullmatch(r"\s*<_0x65121749>0x([0-9A-Fa-f]{8})</_0x65121749>", lines[first + 1])
            if m and m[1].upper() in recs:
                spans[m[1].upper()] = (first, i)
            first = None
    shape = lambda k: tuple(re.sub(r">[^<]*<", "><", x) for x in lines[spans[k][0]:spans[k][1] + 1])  # noqa: E731
    want = {shape(k) for k in take}

    def ways(k):
        """The variants an item can be worn in, its parents' too."""
        out, seen = set(), set()
        while k in spans and k not in seen:
            seen.add(k)
            out |= {m[1] for x in lines[spans[k][0]:spans[k][1]] if (m := re.search(r"<_0x3EADDCD7>([^<]*)<", x))}
            k = recs[k][1]
        return out
    was = {k: (base(k), ways(k)) for k in {*take, *shared} if k in spans and (k in take or k not in names)}  # before any copy is written
    spare = {}
    for k in sorted(spans):
        n = base(k)
        if k in names or k in parents or int(k, 16) in named or int(k, 16) in HELD or k in shared or k in take or recs[k][1] == "00000000":
            continue
        rank = 0 if re.match(r"cs_(?!lucia|jason)", n) else 1 if LEGS.search(n) and not n.startswith(("player_", "cs_")) else None
        if rank is None and (wardrobe.WORN.search(n) or wardrobe.WORN_F.search(n) or LEGS_M.search(n)):
            rank = 2
        if rank is None and unused(n):
            rank = 3
        if rank is None:
            continue
        if int(k, 16) in MENU:  # only when nothing else is left
            rank += 10 if "_mr1_" in n else 20  # his: he is drawn whatever he wears
        s = shape(k)
        if s in want:
            spare.setdefault(s, []).append((rank, k))
    new = {}
    for k in sorted(take, key=lambda k: (k not in must, k in wish, k)):
        if k in LASH_TWIN and LASH_TWIN[k] in spans:
            new[k] = LASH_TWIN[k]
            print(f"  {k} {base(k)}: the others wear {new[k]} ({base(new[k])})")
            continue
        room = [x for x in spare.get(shape(k), ()) if k in must or x[0] < 10]
        if not room or min(room)[0] >= 10:  # the others wear another colour of the same thing that others wear anyway
            twin = sorted(x for x in shared if x in spans and x not in take and x not in names and recs[x][1] == recs[k][1])
            if twin:
                new[k] = twin[0]
                print(f"  {k} {base(k)}: the others wear {twin[0]}, another colour")
                continue
            # or the same kind of garment in another cut that others wear anyway: better than going over something the shops sell (a tank
            # top of theirs would have been somebody's shorts), or than leaving it shared, which shows the real lead
            word = re.match(r"(.*?)(_[mf]r1_)", was[k][0])
            near = []
            if word:  # the same garment first, then any other underwear or trousers
                kind = re.match(r"undies|pants", word[1])
                for like in [re.escape(word[0])] + ([kind[0] + r"[a-z]*" + word[2]] if kind else []):
                    near = near or sorted((x for x, (n, how) in was.items() if x in shared and x not in take and x not in new.values()
                                           and re.match(like, n) and "Base" in how and recs[x][1] != "00000000"),
                                          key=lambda x: (len(was[k][1] - was[x][1]), x))
            if near:
                new[k] = near[0]
                print(f"  {k} {base(k)}: the others wear {near[0]} ({was[near[0]][0]}), another cut")
                continue
        if not room:
            print(f"  no spare item for {k} ({base(k)}): it stays shared")
            continue
        best = min(room)
        spare[shape(k)].remove(best)
        new[k] = best[1]
        if best[0] >= 10:
            print(f"  MENU ITEM USED: {best[1]} ({base(best[1])}) for {k}")
        (a, b), (c, _) = spans[k], spans[new[k]]
        for i in range(2, b - a + 1):  # all but the id
            lines[c + i] = lines[a + i]
        print(f"  {k} {base(k)}: the others wear {new[k]} (was {base(new[k])})")
    take = set(new)
    old = {le(k): le(v) for k, v in new.items()}
    files = {}
    for at, _, found in os.walk(folder):
        for f in found:
            if not f.endswith(".zkit") or f == wardrobe.TARGETS[target]["own"]:
                continue
            data = open(os.path.join(at, f), "rb").read()
            out, n = bytearray(data), 0
            for a, b in old.items():
                i = data.find(a)
                while i != -1:
                    if i % 4 == 0:
                        out[i:i + 4] = b
                        n += 1
                    i = data.find(a, i + 1)
            if n:
                files[f] = bytes(out)
    # the list holds outfits of others too, and those must wear the copies as well (an NPC would lose a shoe or show the character)
    ids = lambda x: {m[1] for p in x.split(ONE)[1:] if (m := re.search(r"<_0x65121749>0x([0-9A-F]{8})<", p))}  # noqa: E731
    # The menus' ready-made outfits (wardrobe, shops) lie in the list too, but it is the lead who wears them: with the copies in them the
    # real Lucia stood in the mirror in a dress. shop_swatches.zmt names them; no mannequin wears one.
    mine, n = ids(own) | {k for k in ids("\n".join(lines)) if int(k, 16) in MENU}, 0
    head, *parts = "\n".join(lines).split(ONE)
    if target == "lucia":  # and outfits no menu file names, as the Vintage Vice City Pack's: the others' underwear showed on her hips (seen
        # in game). One with a garment that no outfit file of others names, and the menus offer or is her own, is hers.
        print(f"  {len(more - mine)} more outfits of the list are hers by what is in them")
        mine |= more
    for i, p in enumerate(parts):
        if re.search(r"<_0x65121749>0x([0-9A-F]{8})<", p)[1] in mine:
            continue

        def put(m):
            nonlocal n
            n += m[2] in new
            return f"{m[1]}{new.get(m[2], m[2])}{m[3]}{m[4]}{m[5]}"
        parts[i] = PAIR.sub(put, p)
    print(f"  {n} pieces of others' outfits in the list are the copies now")
    return ONE.join([head, *parts]), (shared - take) | set(new.values()), files, new


# What each lead always wears, and nobody else: his eyebrows (in 183 of 183 lists of the wardrobe log), her lashes (132 of 132; her
# eyebrows only in 26). The character hangs on these alone, see only_always().
# Not her lashes: worn always, but the hider switches lashes off (HIDE_TAGS B7D41D28), and with them alone the real Lucia stood naked in the
# prologue. So she hangs on her eyebrows AND her trousers; only he is in ONLY.
# ALSO: her second hands piece draws the character as well: in 114 of 114 full lists of the wardrobe log, in every kind of
# scene, never taken off, and only her stand-in ag_tss_player02 has it too. For scenes that dress her piece by piece, like the sleepwear.
# Not known yet: whether the game draws that slot in every view. So the trousers and eyebrows stay as they are.
ALWAYS = {"jason": "025F155A", "lucia": "2E50B2E8"}
# Their own eyelash items (strands): D76E68C3's 0xB7D41D28 variant is all zeros and 1C25D5E8 has no hide variant at all,
# so both showed over custom faces. Kept in the lashes slot: Lucia's 5305781B moves to 2D580594, and Jason's 1C25D5E8 is
# emptied after the 7 other outfit files move off 5D08BCE5 to the shared men's natural lashes item 73C1EDB8 (parent A6B92CF0).
HIDE_LASHES = {"jason": ("5D08BCE5",), "lucia": ("5305781B",)}
LASH_TWIN = {"5D08BCE5": "73C1EDB8"}
# Her lashes stood here too for a morning: from that install on she never wore them again, see NET.
ALSO = {"jason": (), "lucia": ("C4A50FF5",)}
# In the shower the game takes the trousers off, and nothing drew the character: eyebrows, lashes and C4A50FF5 are gone for good from what
# Lucia wears (they left her saved set, each with the install that made it draw the character; her eyebrows failed too).
# So two pieces she had on in every logged shower, hers and her stand-in's alone, that already switch themselves off under trousers
# (variant 6E40CCF6, which the hider names). The items stay as they are; only what their own kits draw changes. Two, so that one is a
# fallback for the other. They hang on KIT, which draws like the carrier, and that on HIDES, which hides the body but does not name
# 6E40CCF6, or they would switch themselves off. Both kits: used by no item, outfit file or menu any more.
NET = {"lucia": {"items": ("1058A252", "5BA5864B"), "kit": "0ACC8D5B", "hides": "F593C1A4", "free": {"0E4A1F2E"}}}
NET_OFF = "0x6E40CCF6"
HAIR_GROUP = "E0E2074C"  # what hair, brows, lashes and body hair say of themselves (with 754F3670): most likely what takes the hair's colour
STAYS = {"jason": set(), "lucia": set(NET["lucia"]["items"])}  # pieces patch() leaves in every outfit
PRINT = "D9F1087B"  # an item's print, out of data.rpf/data/decoration_presets.zmt: it lay on the whole character
NO_KEY = lambda key: f"{int(key, 16) + 1:08X}"  # noqa: E731  no kit has such a key: the item is as one without it, and the order stays
ONLY = {"jason"}
OWN_PIECE = {"jason": (), "lucia": ("490CC29C", "9E94C8CC")}  # one colour of a swimsuit in the menus and track pants of her outfits name a piece themselves, so they passed for kits; own_images() clears it
WORN_ALONE = {"jason": set(), "lucia": {"3DFBAFE8"}}  # the tank top she sleeps in, which 14 others wear too: they get a copy


def always(text, target, carrier, names):
    """The list with the lead's own eyebrow item drawing the carrier too, so that the character shows without any trousers: with nothing
    on the legs the real lead stood there. The eyebrows themselves are blanked pieces already."""
    lines = text.split("\n")
    recs, looks = wardrobe.records(lines)
    for kid in (ALWAYS[target], *ALSO[target]):
        top = kid
        while top not in names and recs[top][1] != "00000000":
            top = recs[top][1]
        if not re.search("^player_story000_0._(?:brows|lashes)|^hand_fr1_000_nude", names.get(top, "")):
            raise ValueError(f"item {kid} is not the lead's eyebrows, lashes or hands but {names.get(top)}")
        for (i, _), new in ((recs[kid], carrier), (looks[kid], "00000000")):
            lines[i] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{new}<", lines[i])
        print(f"always worn: {kid} ({names[top]}) draws the carrier too")
    for kid in OWN_PIECE[target]:
        for (i, _), new in ((recs[kid], carrier), (looks[kid], "00000000")):
            lines[i] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{new}<", lines[i])
    return "\n".join(lines)


def self_named(text, target, shared, names):
    """The list in which what the shops sell the lead draws nothing when it names a piece itself although it has a parent: it passed for a
    kit, so hide_target() left it out (14 men's watches, a chain, a pair of flip-flops). Not what others wear or what is somebody's parent."""
    lines, done = text.split("\n"), []
    recs = wardrobe.records(lines)[0]
    parents = {p for _, p in recs.values()}
    ref = re.compile(r'(<_0x(?:41ACF8EB|EAD733FC|D689B17F|9D1000D8) hex="1">)[0-9a-f]{16}<')
    for k, (i, parent) in sorted(recs.items()):
        n = names.get(k, "")
        if i is None or parent == "00000000" or not n or k in shared or k in parents or int(k, 16) not in MENU:
            continue
        if k in OWN_PIECE[target] or not wardrobe.TARGETS[target]["worn"].search(n):
            continue
        goal = wardrobe.EMPTY_SHOES[target] if wardrobe.SHOES.match(n) else wardrobe.TARGETS[target]["nothing"]
        lines[i] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{goal}<", lines[i])
        while not lines[i].startswith("          <_0xB53667BE>"):
            lines[i] = ref.sub(rf"\g<1>{'0' * 16}<", lines[i])
            i += 1
        done.append(k)
    return "\n".join(lines), done


def only_always(text, target, carrier, nothing):
    """The list in which only the lead's always-worn item draws CARRIER; the trousers that did draw nothing. Shop mannequins are dressed
    piece by piece with the items the leads can buy, so they showed the character; and he was drawn
    twice. Last of all changes: patch() and both_copies() still count on the trousers. Returns it and how many changed."""
    lines, n = text.split("\n"), 0
    recs = wardrobe.records(lines)[0]
    if recs[ALWAYS[target]][1] != carrier:
        raise ValueError(f"{ALWAYS[target]} doesn't draw the carrier")
    for k, (i, parent) in recs.items():
        if parent == carrier and k != ALWAYS[target] and i is not None:
            lines[i] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{nothing}<", lines[i])
            n += 1
    return "\n".join(lines), n


def net_alone(text, carrier, nothing):
    """Her clothes stop drawing the character; the NET pieces alone do, as his eyebrows alone do for him. Shop mannequins wear
    the clothes the leads buy, never these pieces. Returns it and how many changed."""
    lines, n = text.split("\n"), 0
    for k, (i, parent) in wardrobe.records(lines)[0].items():
        if parent == carrier and i is not None:
            lines[i] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{nothing}<", lines[i])
            n += 1
    # The pieces no longer switch off under trousers: underwear others wear too (E78D82F5, C864DD53) still asks for it, and nothing
    # else draws her then (seen in game: the real body in two wardrobe outfits).
    recs, off = wardrobe.records(lines)[0], 0
    for kid in NET["lucia"]["items"]:
        while recs[kid][1] != "00000000":
            first, last = wardrobe.record(lines, kid)
            for i in range(first, last):
                if f"<_0x3EADDCD7>{NET_OFF}<" in lines[i]:
                    lines[i], off = lines[i].replace(NET_OFF, "0x" + NO_KEY(NET_OFF[2:])), off + 1
            kid = recs[kid][1]
    if off != len(NET["lucia"]["items"]):
        raise ValueError(f"{off} of her pieces switch off under trousers, not {len(NET['lucia']['items'])}")
    return "\n".join(lines), n


def net(text, target, carrier):
    """The list with the pieces of NET drawing the character when no trousers do, see there. Values only. Returns it and what was done."""
    plan = NET[target]
    lines = text.split("\n")
    recs, looks = wardrobe.records(lines)
    users = lambda k: {x for x, (_, p) in recs.items() if p == k}  # noqa: E731
    slot = "          <_0xB53667BE>"
    val = lambda i, new: re.sub(r">[^<]*<", f">{new}<", lines[i], count=1)  # noqa: E731

    def span(kid):
        first, last = wardrobe.record(lines, kid)
        return first, next(i for i in range(first, last) if lines[i].startswith(slot)), last

    def quiet(first, last, keep):  # what a trousers kit says of itself, and its children would say too
        for i in range(first, last):
            m = re.fullmatch(r"\s*<_0x6098A50E>0x(\w{8})</_0x6098A50E>\r?", lines[i])
            if m and m[1] not in keep:
                lines[i] = lines[i].replace(m[1], NO_KEY(m[1]))
    named = {m[2] for p in text.split(ONE)[1:] for m in PAIR.finditer(p)}
    if users(plan["kit"]) or not users(plan["hides"]) <= plan["free"] or (plan["free"] | {plan["kit"], plan["hides"]}) & named:
        raise ValueError(f"the kits of NET are in use: {users(plan['kit'])}, {users(plan['hides'])}")

    # the kit that hides the lead: as wardrobe.hide_target() does it, but without NET_OFF
    first, mid, last = span(plan["hides"])
    i, tags = first, [t for t in wardrobe.HIDE_TAGS if t != NET_OFF]
    while i < mid:
        line = lines[i].strip()
        m = re.match(r'<_0x(83698D93|35FF19D7|3B7601DE) n="(\d+)"', line)
        if line.startswith("<_0x1D52BC91>"):
            lines[i] = val(i, wardrobe.HIDER_LAYER)
        elif m and m[1] == "83698D93":
            if int(m[2]) != len(tags):
                raise ValueError("a variant names another number of variants than expected")
            for k, tag in enumerate(tags, 1):
                lines[i + k] = val(i + k, tag)
        elif m and m[1] == "35FF19D7":
            n = int(m[2])
            for k, layer in enumerate(sorted(wardrobe.HIDE_LAYERS[:n], key=lambda x: int(x, 16))):
                x, y = i + 2 + 4 * k, i + 3 + 4 * k
                if not 4 <= n <= len(wardrobe.HIDE_LAYERS) or "<_0x6098A50E>0x" not in lines[x] or '<_0x063FA3F2 hex="1">' not in lines[y]:
                    raise ValueError("a hide list is not laid out as expected")
                lines[x], lines[y] = val(x, layer), val(y, "f" * 64)
        elif m and m[1] == "3B7601DE":  # its other list of regions: none
            while not lines[i].strip().startswith(("</_0x3B7601DE>", '<_0x3B7601DE n="0"')):
                if 'hex="1"' in lines[i]:
                    lines[i] = val(i, "0" * 64)
                i += 1
        i += 1
    quiet(mid, last, ("2D497CDB", "3A57A0FC"))

    # the kit that draws like the carrier
    (a, a1, _), (c, c1, d) = span(carrier), span(plan["kit"])
    bare = lambda x: [re.sub(">[^<]*<", "><", q) for q in x]  # noqa: E731
    if bare(lines[a + 2:a1]) != bare(lines[c + 2:c1]):
        raise ValueError(f"kit {plan['kit']} is not laid out like {carrier}")
    lines[c + 2:c1] = lines[a + 2:a1]
    lines[c + 1] = val(c + 1, "0x" + plan["hides"])
    for i in range(c, c1):
        lines[i] = lines[i].replace("0xD4A5BD74", "0x" + NO_KEY("D4A5BD74"))
    quiet(c1, d, ("2D497CDB", "3A57A0FC"))

    # the pieces: their own kits, up to the first, take what they draw from that one
    done = []
    for item in plan["items"]:
        chain = [item]
        while recs[chain[-1]][1] != "00000000":
            chain.append(recs[chain[-1]][1])
            if users(chain[-1]) != {chain[-2]}:
                raise ValueError(f"kit {chain[-1]} of {item} has other users: {users(chain[-1])}")
        off = 0
        for kid in chain:
            first, mid, last = span(kid)
            name = None
            for i in range(first, mid):
                line = lines[i].strip()
                if line.startswith("<_0x3EADDCD7>"):
                    name = line[len("<_0x3EADDCD7>"):].split("<")[0]
                    off += name == NET_OFF
                elif name != "Base":
                    continue
                elif re.match(r'<_0x(?:41ACF8EB|EAD733FC|D689B17F|9D1000D8) hex="1">', line):
                    lines[i] = val(i, "0" * 16)
                elif line.startswith("<_0x1D52BC91>"):
                    lines[i] = val(i, "0x00000000")
                elif line.startswith("<_0x6098A50E>0x92F4B557<"):
                    lines[i] = lines[i].replace("92F4B557", NO_KEY("92F4B557"))
        if off != 1:
            raise ValueError(f"{item} does not switch itself off under trousers")
        i = recs[chain[-1]][0]
        lines[i] = val(i, "0x" + plan["kit"])
        for kid in (*chain, plan["kit"], plan["hides"]):  # no colour on any of them: she stood grey in the shower
            lines[looks[kid][0]] = val(looks[kid][0], "0x00000000")
            first, mid, last = span(kid)
            seen = 0
            for i in range(mid, last):
                m = re.fullmatch(r"          <_0x(\w{8})>([^<]*)</_0x\w{8}>\r?", lines[i])
                if m and m[1] in (*TINT, DYE):
                    lines[i], seen = val(i, "0x00000000" if m[1] == DYE else "0" if m[1] == TINT[3] else "255"), seen + 1
                elif f"<_0x6098A50E>0x{HAIR_GROUP}<" in lines[i]:
                    lines[i] = lines[i].replace(HAIR_GROUP, NO_KEY(HAIR_GROUP))
            if seen != 5:
                raise ValueError(f"{kid} has {seen} tint fields, not 5")
        done.append(" < ".join(chain))
    return "\n".join(lines), done


LAMPS = ("C087A1C9", "1B043A62")  # the ankle tracker's light, as worn and in its other version
CALF, LAMP_BONE = "D1BD2D01", "3F7BE8FD"  # joaat of SKEL_R_Calf and of anklet.LAMP_BONE


def lamp(text, data):
    """The ankle tracker's light hung on another bone, in the list and in the lead's own file DATA. Returns both and how many entries."""
    lines, out, n, own = text.split("\n"), bytearray(data), 0, 0
    for i, line in enumerate(lines):
        if any(f"<_0x096BF8D0>0x{x}<" in line for x in LAMPS):
            if f"<_0x1D4922C7>0x{CALF}<" not in lines[i - 2]:
                raise ValueError("the ankle tracker's light is not laid out as expected")
            lines[i - 2], n = lines[i - 2].replace(CALF, LAMP_BONE), n + 1
    for x in LAMPS:  # the bone, 4 bytes, the lamp's model, then its name twice
        at = data.find(le(x) * 2)
        while at != -1:
            if data[at - 16:at - 12] == le(CALF):
                out[at - 16:at - 12] = le(LAMP_BONE)
                own += 1
            at = data.find(le(x) * 2, at + 1)
    if n != 2:
        raise ValueError(f"{n} entries of the ankle tracker's light, not 2")
    return "\n".join(lines), bytes(out), n, own


def no_print(text, data, mine, target):
    """No print on the character: the items MINE lose the key that names one, in the list and in her own file DATA (there all items do:
    they draw her or nothing). Returns both and how many in each."""
    lines, out, n, own = text.split("\n"), bytearray(data), 0, 0
    recs = wardrobe.records(lines)[0]
    for k in mine:
        i = recs[k][0]
        while not lines[i].startswith("        </Item>"):
            if f"<_0x6098A50E>0x{PRINT}<" in lines[i]:
                lines[i], n = lines[i].replace(PRINT, NO_KEY(PRINT)), n + 1
            i += 1
    if target == "lucia":
        at = data.find(le(PRINT))
        while at != -1:
            if at % 8 == 0 and data[at + 4:at + 8] == bytes(4) and data[at + 8:at + 12] == data[at + 12:at + 16] and 0 < data[at + 8] < 5:
                out[at:at + 4] = le(NO_KEY(PRINT))
                own += 1
            at = data.find(le(PRINT), at + 1)
    return "\n".join(lines), bytes(out), n, own


WORN_OUT = (0xD0CB1E53, 0xFC1147BD)  # how faded each garment of an outfit is, 0 to 255: one number per slot, two lists


def unfade(data, xml):
    """DATA, a lead's own outfit file, with every garment as good as new. Her prison clothes are 40 to 60 percent faded, and since the
    character is drawn as the trousers, all of her turned grey. XML: vicerpf's reading of the file, which says
    what the lists hold; they lie in the file as whole numbers, and all must read back as it says. Returns it and how many changed."""
    import collections
    import struct
    want = [(int(k, 16), tuple(int(x) for x in re.findall(r"<Item>(-?\d+)<", v))) for k, v in re.findall(
        r"<_0x6098A50E>0x(D0CB1E53|FC1147BD)</_0x6098A50E>\s*<_0x063FA3F2 n=\"\d+\">(.*?)</_0x063FA3F2>", xml, re.S)]
    at = lambda i: struct.unpack_from("<I", data, i)[0]  # noqa: E731
    lists = [(at(i), at(i + 8), (at(i + 20) << 32 | at(i + 16)) >> 20) for i in range(0, len(data) - 24, 8)
             if at(i) in WORN_OUT and at(i + 4) == 0 and at(i + 8) == at(i + 12) and 0 < at(i + 8) < 40]
    vote = collections.Counter()  # where the block with the numbers begins
    for key, values in set(want):
        if sum(x != 0 for x in values) > 1:
            pat, i = struct.pack(f"<{len(values)}I", *values), -1
            while (i := data.find(pat, i + 1)) != -1:
                vote.update(i - place for k, n, place in lists if k == key and n == len(values))
    if not vote:
        raise ValueError("no worn-out amounts found in the outfit file")
    base = vote.most_common(1)[0][0]
    if collections.Counter((k, struct.unpack_from(f"<{n}I", data, base + p)) for k, n, p in lists) != collections.Counter(want):
        raise ValueError("the worn-out amounts don't lie in the file as expected")
    out, done = bytearray(data), 0
    for _, n, p in lists:
        done += sum(x != 0 for x in struct.unpack_from(f"<{n}I", data, base + p))
        out[base + p:base + p + 4 * n] = bytes(4 * n)
    return bytes(out), done


TINT = ("C4D75D79", "F4FB3DEC", "AB5D2A85", "A41D353B")  # an item's own tint: red, green, blue, and one more that is nearly always 0
DYE = "5ECF9331"  # the dye it takes besides (0 = none); eyebrows have A7C8D8E0, the hair's


def plain(text, carrier):
    """The list with every item that draws CARRIER tinted white and undyed. An item's tint colours whatever it draws, so the whole
    character: her prison scene swaps the trousers (white) for her eyebrows (black) and she turned grey. Returns it, the ids of all such items and how many changed."""
    lines, recs = text.split("\n"), wardrobe.records(text.split("\n"))[0]
    mine = {k for k, (line, parent) in recs.items() if line is not None and parent == carrier}
    done = 0
    for k in mine:
        i, seen, new = recs[k][0], 0, False
        while not lines[i].startswith("        </Item>"):
            m = re.fullmatch(r"          <_0x(\w{8})>([^<]*)</_0x\w{8}>(\r?)", lines[i])
            if m and m[1] in (*TINT, DYE):
                want = "0x00000000" if m[1] == DYE else "0" if m[1] == TINT[3] else "255"
                seen += 1
                if m[2] != want:
                    lines[i], new = f"          <_0x{m[1]}>{want}</_0x{m[1]}>{m[3]}", True
            i += 1
        if seen != 5:
            raise ValueError(f"item {k} has {seen} tint fields, not 5")
        done += new
    return "\n".join(lines), mine, done


def plain_own(data, xml, mine):
    """The same in DATA, a lead's own outfit file, for its private copies of the items MINE. XML: vicerpf's reading of the file as the
    game has it. A copy lies as id, parent, 16 bytes, slot, dye, tint (4 bytes), look. Returns it, how many changed, how many there are."""
    out, done, found = bytearray(data), 0, 0
    one = re.compile(r"<_0x65121749>0x(\w{8})</_0x65121749>\s*<_0x080EEC39>0x(\w{8})</_0x080EEC39>((?:(?!65121749).)*?)<_0xE13EBAF8>", re.S)
    for m in one.finditer(xml):
        if m[1].upper() not in mine:
            continue
        val = lambda key: re.search(rf"<_0x{key}>([^<]*)<", m[3])[1]  # noqa: B023, E731
        head = le(m[1]) + le(m[2])
        tail = le(val("B53667BE")[2:]) + le(val(DYE)[2:]) + bytes(int(val(k)) for k in TINT)
        at, hits = data.find(head), []
        while at != -1:
            if at % 4 == 0 and data[at + 24:at + 36] == tail:
                hits.append(at)
            at = data.find(head, at + 1)
        if len(hits) != 1:
            raise ValueError(f"the private copy of {m[1]} lies at {len(hits)} places")
        out[hits[0] + 28:hits[0] + 36] = bytes(4) + b"\xff\xff\xff\0"
        found += 1
        done += tail[4:] != bytes(4) + b"\xff\xff\xff\0"
    if not found:
        raise ValueError("no private copies found")
    return bytes(out), done, found


def net_own(data, xml, target):
    """The same in DATA, the lead's own outfit file, for its copies of NET's pieces and their kits: no tint, dye or look."""
    chain, own = set(), dict(re.findall(r"<_0x65121749>0x(\w{8})</_0x65121749>\s*<_0x080EEC39>0x(\w{8})</_0x080EEC39>\s*<_0xEBACF18C", xml))
    for k in NET[target]["items"]:
        while k != "00000000":
            chain.add(k)
            k = own[k]
    data, done, found = plain_own(data, xml, chain)
    out = bytearray(data)
    for k in chain:
        head, at = le(k) + le(own[k]), -1
        while (at := data.find(head, at + 1)) != -1:
            if at % 4 == 0 and data[at + 28:at + 36] == bytes(4) + b"\xff\xff\xff\0":
                out[at + 36:at + 40] = bytes(4)
    if found != len(chain):
        raise ValueError(f"{found} of {len(chain)} copies found in the lead's own file")
    return bytes(out), done, found


def bare_head(data, xml, names):
    """DATA, a lead's own outfit file, with its own copies of the hat and glasses kits drawing nothing. The list's are emptied already
    (wardrobe.EMPTY_HEADWEAR), but sunglasses pushed up floated over her head in a scene, and her
    nails were drawn from this file's kits too. Only the pieces go; the kits keep their properties. Returns it, kits and references."""
    pieces, kits = set(), 0
    for part in re.split(r"(?=<_0x65121749>0x\w{8}</_0x65121749>\s*<_0x080EEC39>)", xml)[1:]:
        kid = part[15:23].upper()
        if wardrobe.HEADWEAR.match(names.get(kid, "")) or wardrobe.ANY_HAIR.match(names.get(kid, "")) or wardrobe.FACE_HAIR.match(names.get(kid, "")):
            found = {p for p in re.findall(r'<_0x41ACF8EB hex="1">(\w{16})<', part) if int(p, 16) and p != "a2a07dbbc5a1491a"}
            pieces |= found
            kits += bool(found)
    out, n = wardrobe.blank_outfit_refs(data, sorted(pieces))
    if not kits or n < kits:
        raise ValueError(f"{kits} hat, glasses and hair kits but only {n} references found")
    return out, kits, n


ONE = '<Item type="_0xA9D57751">'
PAIR = re.compile(r'(<Item type="_0x67E54CB2">\s*<_0x65121749>0x)([0-9A-F]{8})(</_0x65121749>\s*<_0x3EADDCD7>)([^<]*)(<)')


def both_copies(text, xml, pairs, carrier):
    """The list with its own copies of the lead's outfits changed like those of the lead's file. The list holds all 527 again, with the
    same ids and pieces, and scenes wear those: Jason's own trousers, hoodie and hair showed in the prologue, and Lucia's sunglasses
    and real body in others, though their files were right. XML: vicerpf's reading of
    the lead's file as the game has it; PAIRS: patch.pairs. None of them is faded either (unfade). In every other outfit of the list
    an item that draws CARRIER is worn in a variant it has. Returns the list and what was done."""
    def oid(part):
        return re.search(r"<_0x65121749>0x([0-9A-F]{8})<", part)[1]
    mine = [p for p in xml.split(ONE)[1:]]
    want = {oid(p): ([(m[2], m[4]) for m in PAIR.finditer(p)], new) for p, new in zip(mine, pairs)}
    if len(want) != len(pairs) or len(mine) != len(pairs):
        raise ValueError("the outfits of the lead's file don't match")
    draws = {k for k, (_, parent) in wardrobe.records(text.split("\n"))[0].items() if parent == carrier}
    head, *parts = text.split(ONE)
    met = moved = faded = other = 0
    for n, part in enumerate(parts):
        old, new = want.get(oid(part), (None, None))
        if old is None:
            def base(m):
                nonlocal other
                if m[2] not in draws or m[4] in ("Base", f"0x{VARIANTS[1]:08X}"):
                    return m[0]
                other += 1
                return f"{m[1]}{m[2]}{m[3]}Base{m[5]}"
            parts[n] = PAIR.sub(base, part)
            continue
        if [(m[2], m[4]) for m in PAIR.finditer(part)] != old:
            raise ValueError(f"outfit {oid(part)} of the list differs from the lead's file")
        met += 1
        turn = iter(zip(old, new))

        def put(m):
            nonlocal moved
            (kid, how), (kid2, how2) = next(turn)
            kid2 = f"{kid2:08X}"
            how2 = "Base" if how2 == BASE and how != "Base" else how  # patch() changes a variant only to Base
            moved += (kid2, how2) != (kid, how)
            return f"{m[1]}{kid2}{m[3]}{how2}{m[5]}"
        part = PAIR.sub(put, part)

        def fresh(m):
            nonlocal faded
            faded += len(re.findall(r"<Item>(?!0<)", m[2]))
            return m[1] + re.sub(r"<Item>[^<]*<", "<Item>0<", m[2])
        parts[n] = re.sub(r"(<_0x6098A50E>0x(?:D0CB1E53|FC1147BD)</_0x6098A50E>\s*<_0x063FA3F2 n=\"\d+\">)(.*?</_0x063FA3F2>)", fresh, part, flags=re.S)
    if met != len(want):
        raise ValueError(f"only {met} of {len(want)} outfits are in the list")
    return ONE.join([head, *parts]), met, moved, faded, other


def read():
    """Called for each outfit file that was gone through. build.py counts them for the percentage."""


def named_ids(folder):
    """Every 4-byte word of the outfit files in FOLDER: what they may name."""
    import array
    import os
    words = set()
    for at, _, found in os.walk(folder):
        for f in found:
            if f.endswith(".zkit"):
                d = open(os.path.join(at, f), "rb").read()
                words |= set(array.array("I", d[:len(d) // 4 * 4]))
                read()
    return words


def mannequins(text, game, taken, names, target="lucia"):
    """The list with every shop mannequin dressed as in the game. Mannequins wear the same items the leads can buy, so they showed the
    character or had bare tops. An item can't look different on one wearer: the mannequins get the game's own
    record of it under another id. GAME: the list as the game has it; TAKEN: named_ids(). The list can't grow, so each record goes over an
    item of the same layout that nothing names: another story character's, else one that is hidden on the leads anyway."""
    def spans(lines):
        out, first = {}, None
        for i, line in enumerate(lines):
            if line == '        <Item type="_0xF795E8BA">':
                first = i
            elif first is not None and line == "        </Item>":
                m = re.fullmatch(r"\s*<_0x65121749>0x([0-9A-Fa-f]{8})</_0x65121749>", lines[first + 1])
                if m:
                    out[m[1].upper()] = (first, i)
                first = None
        return out

    def kit(recs, k):
        seen = set()
        while k in recs and recs[k][1] != "00000000" and k not in seen:
            seen.add(k)
            k = recs[k][1]
        return k
    def chain(recs, k):
        out = []
        while k in recs and k not in out:
            out.append(k)
            k = recs[k][1]
        return out
    empty = set().union(*(v.values() for v in wardrobe.EMPTY_HEADWEAR.values()), *(v.values() for v in wardrobe.EMPTY_HAIR.values()),
                        wardrobe.EMPTY_SHOES.values())
    oid = lambda p: re.search(r"<_0x65121749>0x([0-9A-F]{8})<", p)[1]  # noqa: E731
    old, new = game.split("\n"), text.split("\n")
    was, now = wardrobe.records(old)[0], wardrobe.records(new)[0]
    at, here = spans(old), spans(new)
    dolls = {}
    for p in game.split(ONE)[1:]:
        pairs = [(m[2], m[4]) for m in PAIR.finditer(p)]
        if any(names.get(kit(was, k), "").startswith("mannequin") for k, _ in pairs):
            dolls[oid(p)] = pairs
    worn = {m[2] for part in (game, text) for p in part.split(ONE)[1:] for m in PAIR.finditer(p)}
    parents = {p for _, p in was.values()} | {p for _, p in now.values()}
    shape = lambda lines, s: tuple(re.sub(r">[^<]*<", "><", x) for x in lines[s[0]:s[1] + 1])  # noqa: E731
    need = sorted({k for pairs in dolls.values() for k, _ in pairs if k in at and kit(was, k) != kit(now, k)})
    want = {shape(old, at[k]) for k in need}
    spare = {}
    for k in sorted(here):
        if k not in was or k in names or k in worn or k in parents or int(k, 16) in taken or was[k][1] == "00000000":
            continue
        n = names.get(kit(was, k), "")
        rank = 0 if re.match(r"cs_(?!lucia|jason)", n) else None if kit(was, k) == kit(now, k) else 2 if n.startswith("player_") else 1
        if rank is None and unused(n):
            rank = 3
        if rank is not None and (s := shape(new, here[k])) in want:
            spare.setdefault(s, []).append((rank, k))
    # what an earlier run (the other lead's build) gave the mannequins stays theirs
    head, *parts = text.split(ONE)
    given, other, base = {}, {}, set()  # OTHER: another colour of the same thing, an item that stays as in the game
    asis = lambda k: k in at and k in here and new[here[k][0]:here[k][1]] == old[at[k][0]:at[k][1]]  # noqa: E731
    for p in parts:
        if oid(p) in dolls:
            for (a, how), m in zip(dolls[oid(p)], PAIR.finditer(p)):
                if m[2] != a and new[here[m[2]][0] + 2:here[m[2]][1]] == old[at[a][0] + 2:at[a][1]]:
                    given[a] = m[2]
                elif m[2] != a:
                    other[a] = m[2]
                    base.update({a} if m[4] != how else ())
    lack = []
    for s, room in spare.items():  # not what the menus offer
        spare[s] = [x for x in room if int(x[1], 16) not in MENU and int(x[1], 16) not in HELD]
    for k in need:
        copy = given.get(k)
        if k in other and (asis(other[k]) or other[k] in given.values()):
            continue
        if not copy:
            room = spare.get(shape(old, at[k]))
            if not room:
                twin = [x for x in sorted(at) if x != k and x not in names and was[x][1] == was[k][1] and asis(x)
                        and x not in given.values() and kit(was, x) == kit(now, x) and not set(chain(now, x)) & empty]
                twin = [given[x] for x in sorted(given) if was[x][1] == was[k][1]] + twin  # best a copy that is there already
                word = re.sub(r"(_[mf]r1_).*", r"\1", names.get(kit(was, k), "-"))
                if not twin and "_" in word:  # the same kind of garment in another cut, in the variant every one has
                    twin = [x for x in sorted(at) if x not in names and names.get(kit(was, x), "").startswith(word) and asis(x)
                            and x not in given.values() and kit(was, x) == kit(now, x) and not set(chain(now, x)) & empty]
                    base.update({k} if twin else ())
                if twin:
                    other[k] = twin[0]
                else:
                    lack.append(k)
                continue
            copy = given[k] = room.pop(room.index(min(room)))[1]
    for k, copy in given.items():
        (a, b), (c, _) = at[k], here[copy]
        if shape(old, at[k]) != shape(new, here[copy]):
            raise ValueError(f"the copy {copy} of {k} has another layout")
        for i in range(2, b - a + 1):  # all but the id
            new[c + i] = old[a + i]
    head, *parts = "\n".join(new).split(ONE)
    for n, p in enumerate(parts):
        if oid(p) in dolls:
            turn = iter(dolls[oid(p)])

            def put(m):
                k, how = next(turn)
                return f"{m[1]}{given.get(k) or other.get(k, k)}{m[3]}{'Base' if k in base else how}{m[5]}"
            parts[n] = PAIR.sub(put, p)
    if other:
        print(f"  mannequins: {len(other)} items in another colour, their own have no room: {other}")
    return ONE.join([head, *parts]), len(dolls), given, lack


THING = '<Item type="_0x1B5AB63D">'


def thing_rows(settings):
    """kit_settings.zmt's table of clothes that lie about, as [(where its part begins, thing, item, variant)] for those of things.THINGS."""
    out, at = [], settings.find(THING)
    while at != -1:
        end = settings.find("</Item>", at)
        m = re.search(r"<_0xBFAFA398>0x([0-9A-Fa-f]{8})<", settings[at:end])
        item = re.search(r"<_0x65121749>0x([0-9A-Fa-f]{8})<", settings[at:end])
        how = re.search(r"<_0x3EADDCD7>([^<]*)<", settings[at:end])
        if m and item and int(m[1], 16) in THINGS:
            out.append((at + item.start(1), int(m[1], 16), item[1].upper(), how[1]))
        at = settings.find(THING, end)
    return out


def things(text, game, settings, settings_game, taken, names):
    """Clothes also lie about: shoes on a yard sale's table, a cap in a chest, a hat in a mission. The game makes those things from the same
    list, and of what is hidden on the leads it made none: the yard sale's script waited for them forever (seen in game 2026-12-29). The
    table of things names an item for each, so it gets the game's own record of it under another id, as mannequins() does it. Where no
    entry is free: the same garment in another colour, else another cut. TEXT, GAME: the list now and as the game has it; SETTINGS: vicerpf's reading of
    kit_settings.zmt, now and as the game has it. Returns both, the copies, the stand-ins and what stays hidden."""
    def spans(lines):
        out, first = {}, None
        for i, line in enumerate(lines):
            if line == '        <Item type="_0xF795E8BA">':
                first = i
            elif first is not None and line == "        </Item>":
                m = re.fullmatch(r"\s*<_0x65121749>0x([0-9A-Fa-f]{8})</_0x65121749>", lines[first + 1])
                if m:
                    out[m[1].upper()] = (first, i)
                first = None
        return out
    old, new = game.split("\n"), text.split("\n")
    was, now = wardrobe.records(old)[0], wardrobe.records(new)[0]
    at, here = spans(old), spans(new)
    rows, first = thing_rows(settings), thing_rows(settings_game)
    if [(r[1], r[3]) for r in rows] != [(r[1], r[3]) for r in first]:
        raise ValueError("the table of things is not laid out as expected")

    def chain(recs, k):
        out = []
        while k in recs and k not in out:
            out.append(k)
            k = recs[k][1]
        return out
    base = lambda k: next((names[x] for x in chain(was, k) if x in names), "")  # noqa: E731
    asis = {}

    def whole(k):  # the item and all it hangs on as in the game
        if k not in asis:
            asis[k] = k in at and k in here and new[here[k][0]:here[k][1]] == old[at[k][0]:at[k][1]] and (was[k][1] not in at or whole(was[k][1]))
        return asis[k]
    like = lambda k, a: k in here and new[here[k][0] + 2:here[k][1]] == old[at[a][0] + 2:at[a][1]]  # noqa: E731
    shape = lambda lines, s: tuple(re.sub(r">[^<]*<", "><", x) for x in lines[s[0]:s[1] + 1])  # noqa: E731
    kits = lambda k: {m[1] for x in old[at[k][0]:at[k][1]] if (m := re.search(r"<_0x3EADDCD7>([^<]*)<", x))} if k in at else set()  # noqa: E731
    drawn = lambda k: set().union(*(kits(x) for x in chain(was, k)))  # noqa: E731
    need, where = {}, {}
    for (i, thing, item, how), (_, _, own, _) in zip(rows, first):
        if own in at and not whole(own):
            need.setdefault(own, set()).add(how)
            where.setdefault(own, []).append((i, item))
    worn = {m[2] for part in (game, text) for p in part.split(ONE)[1:] for m in PAIR.finditer(p)}
    parents = {p for _, p in was.values()} | {p for _, p in now.values()}
    used = {own for _, _, own, _ in first} | {item for _, _, item, _ in rows}
    spare, want = {}, {shape(old, at[k]) for k in need}
    for k in sorted(here):
        if k not in was or k in names or k in worn or k in parents or k in used or int(k, 16) in taken or int(k, 16) in MENU or int(k, 16) in HELD \
                or was[k][1] == "00000000":
            continue
        n = base(k)
        rank = 0 if re.match(r"cs_(?!lucia|jason)", n) else 1 if not whole(k) else 3 if unused(n) else None
        if rank is not None and (s := shape(new, here[k])) in want:
            spare.setdefault(s, []).append((rank, k))
    for room in spare.values():
        room.sort(reverse=True)
    given, other, lack = {}, {}, []
    early = {own for _, thing, own, _ in first if thing in FIRST}
    for k in sorted(need, key=lambda x: (x not in early, x)):
        before = {item for _, item in where[k]}
        if len(before) == 1 and k not in before and like(next(iter(before)), k) and whole(was[k][1]):
            given[k] = before.pop()  # the other lead's build made it
        elif whole(was[k][1]) and spare.get(shape(old, at[k])):
            copy = given[k] = spare[shape(old, at[k])].pop()[1]
            (a, b), (c, _) = at[k], here[copy]
            for i in range(2, b - a + 1):  # all but the id
                new[c + i] = old[a + i]
    for k in sorted(need.keys() - given.keys()):
        n = base(k)
        fits = lambda x: x not in names and x not in given.values() and whole(x) and need[k] - {"Base"} <= drawn(x)  # noqa: E731
        twin = [x for x in sorted(given) if was[x][1] == was[k][1] and need[k] - {"Base"} <= drawn(x)]
        twin = [given[x] for x in twin] or [x for x in sorted(at) if was[x][1] == was[k][1] and fits(x)]
        for cut in (r"(_[mf]r1_\d+).*", r"(_[mf]r1_).*"):
            if not twin and "_" in n:
                word = re.sub(cut, r"\1", n)
                twin = [x for x in sorted(at) if base(x).startswith(word) and fits(x)]
        if twin:
            other[k] = twin[0]
        else:
            lack.append(k)
    for i, item in sorted((x for k in need for x in ((w, given.get(k) or other.get(k)) for w, _ in where[k]) if x[1]), reverse=True):
        settings = settings[:i] + item + settings[i + 8:]
    return "\n".join(new), settings, given, other, lack


UNDER, TROUSERS, PANTS = "4E347DC1", "1D4C528A", "768BC00A"  # the slots of underwear bottoms (leggings), of trousers and of underpants
UNDRESSED = {"lucia": {"063F7DD9": UNDER, "EC191B81": PANTS}}  # what she wears alone: the leggings when undressed, the boxers when asleep
PANTS_F = re.compile(r"^(?:player_story000_00_|s00_)?undies[a-z]*_f[rb]1_")


def out_of_under(text, data, target):
    """The leggings a lead wears when undressed, moved from the underwear slot to the trousers slot, in the list and in the
    lead's own file DATA. As the only piece that drew her they showed their own print on the avatar with colours, tint and look already cleared; items in the trousers slot are clean. Returns both."""
    lines, out = text.split("\n"), bytearray(data)
    for kid, slot in UNDRESSED.get(target, {}).items():
        i, n = wardrobe.records(lines)[0][kid][0], 0
        while not lines[i].startswith("        </Item>"):
            if lines[i].startswith(f"          <_0xB53667BE>0x{slot}<"):
                lines[i], n = lines[i].replace(slot, TROUSERS), n + 1
            i += 1
        own, at = 0, data.find(le(kid))
        while at != -1:
            if at % 4 == 0 and data[at + 24:at + 28] == le(slot) and data[at + 8:at + 12] == data[at + 12:at + 16]:
                out[at + 24:at + 28] = le(TROUSERS)
                own += 1
            at = data.find(le(kid), at + 1)
        if (n, own) != (1, 1):
            raise ValueError(f"{kid}: {n} slots in the list and {own} in the own file, not 1 and 1")
    return "\n".join(lines), bytes(out)



def own_images(text, data, xml, mine):
    """What draws the character shows the character's images only. A few items name a piece or images of their own in a
    variant, which go before the carrier's: their pattern would lie on the character. MINE: the items that draw it. In the list, and in
    the lead's own file DATA for its copies (XML: vicerpf's reading of it as the game has it). Returns both and what was cleared."""
    ref = re.compile(r'(<_0x(?:41ACF8EB|EAD733FC|D689B17F|9D1000D8) hex="1">)([0-9a-f]{16})(<)')
    lines, out, done, copies = text.split("\n"), bytearray(data), [], 0
    recs = wardrobe.records(lines)[0]
    for k in sorted(mine):
        i, had = recs[k][0], False
        while not lines[i].startswith("          <_0xB53667BE>"):
            m = ref.search(lines[i])
            if m and int(m[2], 16):
                lines[i], had = ref.sub(rf"\g<1>{'0' * 16}\3", lines[i]), True
            i += 1
        done += [k] * had
    blocks = {}  # the four references of a variant lie together, 32 bytes
    for part in re.split(r"(?=<_0x65121749>0x\w{8}</_0x65121749>\s*<_0x080EEC39>)", xml)[1:]:
        four = [m[2] for m in ref.finditer(part.split("<_0xB53667BE>")[0])]
        for n in range(0, len(four) - 3, 4):
            blocks.setdefault("".join(four[n:n + 4]), []).append(part[15:23].upper())
    for block, users in blocks.items():
        if not int(block, 16) or not set(users) & set(mine):
            continue
        if not set(users) <= set(mine):
            raise ValueError(f"{users}: not all of them draw the character")
        pat, n, at = bytes.fromhex(block), 0, data.find(bytes.fromhex(block))
        while at != -1:
            if at % 8 == 0:
                out[at:at + 32] = bytes(32)
                n += 1
            at = data.find(pat, at + 1)
        if not n:
            raise ValueError(f"the images of {users} are not in the file")
        copies += n
    return "\n".join(lines), bytes(out), done, copies


def underpants(text, data, before, names, target):
    """Her underpants draw the character. To sleep the game puts boxers and a tank top on her piece by piece, not as one of
    her outfits, and with no trousers and no eyebrows the real Lucia lay there. Only the
    ones that draw nothing by now, so nobody else wears them. After patch() and both_copies(): the outfits stay as they are. BEFORE: the
    list's records and looks as the game has them. Returns the list, the lead's own file DATA and how many changed."""
    if target != "lucia":
        return text, data, 0
    carrier, nothing = wardrobe.TARGETS[target]["carrier"], wardrobe.TARGETS[target]["nothing"]
    lines, out, n = text.split("\n"), bytearray(data), 0
    recs, looks = wardrobe.records(lines)
    for k, (i, parent) in recs.items():
        top, seen = k, set()
        while top not in names and top in before[0] and before[0][top][1] != "00000000" and top not in seen:
            seen.add(top)
            top = before[0][top][1]
        if i is None or parent != nothing or k in names or not PANTS_F.search(names.get(top, "")):
            continue
        for j, new in ((i, carrier), (looks[k][0], "00000000")):
            lines[j] = re.sub(r"0x[0-9A-Fa-f]{8}<", f"0x{new}<", lines[j])
        n += 1
        pat, look = le(k) + le(before[0][k][1]), le(before[1].get(k, (0, "00000000"))[1])
        at = data.find(pat)
        while at != -1:
            if data[at + 36:at + 40] == look:
                out[at + 36:at + 40] = bytes(4)
            at = data.find(pat, at + 1)
    if not n:
        raise ValueError("no underpants found")
    return "\n".join(lines), bytes(out), n
