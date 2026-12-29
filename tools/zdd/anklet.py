"""the ankle tracker of the story (ankletsprison) on an avatar. The game's sits on a person's ankle and hangs on helper bones of the
shin and foot, one of which carries clothes on some avatars: on theirs it floated beside the leg and was torn. Here it goes to the narrow
part of the avatar's own shin, the band as wide as the leg there, box and band as thick as the game made them, all of it on the shin bone.
Same points, triangles and texture places as the game's file: only places, directions, weights and bounds are written anew.
The importer shows the same thing while its sliders move (importer/src/tracker.js): change both together, test-tracker.mjs holds them against
each other.

    python anklet.py mesh <game folder>    the game's tracker as JSON, only for test-tracker.mjs: the importer shows a model of its own"""
import json, math, os, struct, sys
import compare, writer, zdd
NAMES = [f"ankletsprison_fr1_000_large_ws00_{v}{l}" for v in ("full", "alt_00") for l in ("+hi", "", "+lo")]
FOLDER = "packs.rpf/packs/base/models/metapeds_a.rpf"
BONE, FOOT = "SKEL_R_Calf", "SKEL_R_Foot"
SECT = 72
# Its red light is no part of these files: the clothing list hangs the game's ped_light_proxy on SKEL_R_Calf, and the light of the name
# "ankletsprison" (am_lights_proxy.ztyp, in the 76 GB levels.rpf) shines at LAMP in that bone's own frame, a person's ankle. So the list hangs
# it on LAMP_BONE instead (story.lamp), and that bone gets the place from which LAMP is where the tracker's lamp went. It is a muscle the game
# puffs up; ViceDynamics holds it still (holdLamp).
LAMP, LAMP_BONE = (0.338, 0.009, 0.062), "BM_R_Calf"
sub = lambda a, b: [a[k] - b[k] for k in range(3)]
dot = lambda a, b: sum(a[k] * b[k] for k in range(3))
unit = lambda a: [x / math.sqrt(dot(a, a)) for x in a]
cross = lambda a, b: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


# What the importer's sliders give, and how they start: metres up the shin, degrees round it and forward, sizes in per cent, millimetres of room.
START = {"up": 0.0, "around": 0.0, "tilt": 0.0, "size": 100.0, "gap": 1.5, "hide": False}
RANGE = {"up": (-0.12, 0.2), "around": (-180.0, 180.0), "tilt": (-45.0, 45.0), "size": (50.0, 200.0), "gap": (-8.0, 25.0)}


def settings(given):
    out = dict(START)
    if isinstance(given, dict):
        for k, (lo, hi) in RANGE.items():
            v = given.get(k)
            if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v):
                out[k] = min(hi, max(lo, float(v)))
        out["hide"] = given.get("hide") is True
    return out


def chosen(glb):
    """What the importer wrote into the model for the tracker, or how it starts."""
    with open(glb, "rb") as f:
        head = f.read(20)
        doc = json.loads(f.read(struct.unpack_from("<I", head, 12)[0]))
    for node in doc.get("nodes", []):
        own = (node.get("extras") or {}).get("characterswap")
        if isinstance(own, dict) and "tracker" in own:
            return settings(own["tracker"])
    return dict(START)


def frame(axis):
    e1 = unit([(1.0 if k == 0 else 0.0) - axis[0] * axis[k] for k in range(3)])  # the character's right-left, across the shin
    return axis, e1, cross(axis, e1)


def cyl(p, c, f):
    d = sub(p, c)
    x, y = dot(d, f[1]), dot(d, f[2])
    return math.atan2(y, x), math.hypot(x, y), dot(d, f[0])


def smooth(values, waves=3):
    """values round the circle (None: nothing there) as a sum of a few waves."""
    n = len(values)
    known = [i for i in range(n) if values[i] is not None]
    full = []
    for i in range(n):  # gaps: between the nearest known ones
        if values[i] is not None:
            full.append(values[i])
            continue
        a = min(known, key=lambda k: (i - k) % n)
        b = min(known, key=lambda k: (k - i) % n)
        da, db = (i - a) % n, (b - i) % n
        full.append((values[a] * db + values[b] * da) / (da + db))
    co = [(sum(full[i] * math.cos(2 * math.pi * w * i / n) for i in range(n)) * (2 if w else 1) / n, sum(full[i] * math.sin(2 * math.pi * w * i / n) for i in range(n)) * 2 / n) for w in range(waves + 1)]
    return lambda a: sum(c * math.cos(w * a) + s * math.sin(w * a) for w, (c, s) in enumerate(co))


def ring(points, c, f, high, pick):
    out = [None] * SECT
    for p in points:
        a, r, h = cyl(p, c, f)
        if abs(h) < high:
            i = int(round(a / (2 * math.pi) * SECT)) % SECT
            out[i] = r if out[i] is None else pick(out[i], r)
    return out


def leg_of(positions, triangles, knee, foot):
    """Points all over the lower right leg, not only at its corners."""
    lo, hi = min(foot[2], knee[2]) - 0.02, knee[2] + 0.02
    mid = (knee[1] + foot[1]) / 2
    inside = lambda p: abs(p[0] - (knee[0] + foot[0]) / 2) < 0.12 and p[0] * knee[0] > 0 and lo < p[2] < hi and abs(p[1] - mid) < 0.25
    out = []
    for t in triangles:
        P = [positions[i] for i in t]
        if not all(inside(p) for p in P):
            continue
        n = min(6, 1 + int(max(math.dist(P[a], P[b]) for a, b in ((0, 1), (1, 2), (2, 0))) / 0.008))
        for i in range(n + 1):
            for j in range(n + 1 - i):
                out.append([(P[0][k] * (n - i - j) + P[1][k] * i + P[2][k] * j) / n for k in range(3)])
    return out


def layers_of(positions, triangles, influences, knee, foot):
    """The lower right leg once for every outfit of a character that wears one of several: each hangs on a spare bone of its own there.
    A leg that is all on the body's own bones has none."""
    by = {}
    for t in triangles:
        has = {}
        for i in t:
            for b, w in influences[i]:
                has[b] = has.get(b, 0.0) + w
        top = max(sorted(has), key=has.get) if has else "SKEL_"
        if not top.startswith("SKEL_"):
            by.setdefault(top, []).append(t)
    return [x for x in (leg_of(positions, by[b], knee, foot) for b in sorted(by)) if x]


def shin(leg, knee, foot, up=0.0):
    """Where on the shin: (centre, axis). By itself its narrow part; UP: so many metres higher. LEG: points all over the lower leg."""
    down = unit(sub(foot, knee))
    long = math.dist(knee, foot)

    def cut(t):
        z = knee[2] + (foot[2] - knee[2]) * t
        pts = [p for p in leg if abs(p[2] - z) < 0.014]
        if len(pts) < 12:
            return None
        lo, hi = writer.aabb(pts)
        return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, z], (hi[0] - lo[0]) + (hi[1] - lo[1])
    cuts = {t: cut(t / 50) for t in range(4, 53)}
    cuts = {t: c for t, c in cuts.items() if c}
    low = {t: c for t, c in cuts.items() if 28 <= t < 47}
    if not low:
        return None
    best = min(sorted(low), key=lambda t: low[t][1] - 0.0004 * t)  # as low as it is narrow
    at = min(max(best / 50 - up / long, min(cuts) / 50), max(cuts) / 50)
    middle = cut(at) or cuts[min(cuts, key=lambda t: abs(t / 50 - at))]
    near = sorted(t for t in cuts if abs(t / 50 - at) * long < 0.05)
    a, b = (cuts[near[0]][0], cuts[near[-1]][0]) if near else (middle[0], middle[0])
    axis = unit(sub(b, a)) if math.dist(a, b) > 0.03 else down
    return middle[0], axis


def closest(layers, raw, reach):
    """How wide the leg is for the band when several outfits lie on each other and only one is worn: the narrowest one, and half of what
    the widest one mostly has more. So it doesn't stand off the one and hardly sinks into the other."""
    rings = [r for r in map(reach, layers) if sum(x is not None for x in r) >= SECT * 0.6]  # a cuff or a strap that doesn't go round: no leg
    if len(rings) < 2:
        return raw
    mean = lambda r: sum(x for x in r if x is not None) / sum(x is not None for x in r)
    rings.sort(key=mean)
    more = sorted(b - a for a, b in zip(rings[0], rings[-1]) if a is not None and b is not None)
    half = max(0.0, more[len(more) // 2]) / 2 if more else 0.0
    return [None if x is None else x + half for x in rings[0]]


def fit(tracker, was, leg, knee, foot, want=None, layers=()):
    """How a point of the game's tracker comes to the avatar's shin. TRACKER: its points; WAS: the game's own (knee, foot); LAYERS: layers_of()."""
    want = settings(want)
    gap, size, spin = want["gap"] / 1000, want["size"] / 100, math.radians(want["around"])
    f0 = frame(unit(sub(was[1], was[0])))
    lo, hi = writer.aabb(tracker)
    c0 = [(lo[k] + hi[k]) / 2 for k in range(3)]
    for _ in range(12):  # the middle of the band, not of band and box: the inside is round
        r = ring(tracker, c0, f0, 9, min)
        have = [(2 * math.pi * i / SECT, x) for i, x in enumerate(r) if x is not None]
        dx, dy = (sum(x * g(a) for a, x in have) * 2 / len(have) for g in (math.cos, math.sin))
        c0 = [c0[k] + 0.5 * (dx * f0[1][k] + dy * f0[2][k]) for k in range(3)]
    inside = smooth(ring(tracker, c0, f0, 9, min), 2)
    place = shin(leg, knee, foot, want["up"])
    if not place:
        return None
    c1, axis = place
    e1 = frame(axis)[1]
    lean = math.radians(want["tilt"])  # forward, round the line from left to right
    f1 = frame(unit([axis[k] * math.cos(lean) + cross(e1, axis)[k] * math.sin(lean) for k in range(3)]))
    high = max(abs(cyl(p, c0, f0)[2]) for p in tracker) * 0.62
    reach = lambda l: ring([p for p in l if math.dist(p, c1) < 0.2], c1, f1, high, max)
    raw = closest(layers, reach(leg), reach)
    outside = smooth(raw, 4)
    more = max([x - outside(2 * math.pi * i / SECT) for i, x in enumerate(raw) if x is not None] + [0.0])
    # a few hairs of fur may stand through the band; the leg itself doesn't
    more = min(more, 0.006)
    boxed = [cyl(p, c0, f0) for p in tracker]
    thick = [(a, r - inside(a)) for a, r, h in boxed]
    far = [(a, t) for a, t in thick if t > 0.010]
    mid = math.atan2(sum(math.sin(a) for a, t in far), sum(math.cos(a) for a, t in far)) if far else 0.0

    def move(p):
        a, r, h = cyl(p, c0, f0)
        t = max(0.0, r - inside(a)) * size
        d = math.atan2(math.sin(a - mid), math.cos(a - mid))
        share = min(1.0, max(0.0, (0.9 - abs(d)) / 0.4)) if far else 0.0  # the box and what lies under it keep their width
        r1 = (outside(mid + spin) if share == 1 else outside(a + spin)) + more + gap + t
        b = mid + spin + d * (1 - share + share * min(1.5, r * size / max(r1, 1e-6)))
        r1 = outside(b) * (1 - share) + (outside(mid + spin) + outside(b)) * 0.5 * share + more + gap + t
        return [c1[k] + f1[0][k] * h * size + r1 * (math.cos(b) * f1[1][k] + math.sin(b) * f1[2][k]) for k in range(3)]

    def turn(n):
        q = [dot(n, x) for x in f0]
        q[1], q[2] = q[1] * math.cos(spin) - q[2] * math.sin(spin), q[1] * math.sin(spin) + q[2] * math.cos(spin)
        return unit([sum(q[j] * f1[j][k] for j in range(3)) for k in range(3)])
    return move, turn, c1, axis, outside, more


def rewrite(data, virt, move, turn):
    r = zdd.Res(data, virt)
    d = bytearray(data)
    points = []
    ds = r.drawables()
    models = []
    for dr, _ in ds:
        for lo in (0x50, 0x58, 0x60, 0x68):
            l = r.v(dr + lo)
            for m in (r.models(l) if l is not None else None) or []:
                if r.u16(m + 0x36) != 1:
                    raise ValueError("the tracker's model has more than one geometry")
                models.append((dr, m, zdd.Geometry(r, r.v(r.v(m + 8)))))
    for dr, m, gm in models:
        slots = {s: (gm.vd + off, size, fmt) for s, off, size, fmt in gm.slots}
        P = [move(p) for p in compare.points(r, gm)]
        words, offs, scales, decoded = writer.quantize(P, r.u32(gm.vd + 0x6C))
        points += decoded
        at, size, fmt = slots[0]
        if (size, fmt) != (8, 0x10):
            raise ValueError("the tracker's places are written another way")
        struct.pack_into(f"<{gm.nverts}Q", d, at, *words)
        struct.pack_into("<3f", d, gm.vd + 0x60, *offs)
        struct.pack_into("<3f", d, gm.vd + 0x70, *scales)
        for s, (at, size, fmt) in slots.items():
            if s == 4 and (size, fmt) == (4, 0x29):
                for i in range(gm.nverts):
                    x = struct.unpack_from("<I", d, at + 4 * i)[0]
                    struct.pack_into("<I", d, at + 4 * i, writer.octahedral(turn(compare.octa(x))) | (x & 0x7FF00000))
            elif s in (4, 8, 9, 10, 11) and (size, fmt) == (4, 0x18):
                for i in range(gm.nverts):
                    x = struct.unpack_from("<I", d, at + 4 * i)[0]
                    v = [((x >> 10 * k) & 1023) / 1023 * 2 - 1 for k in range(3)]
                    if dot(v, v) > 0.01:
                        struct.pack_into("<I", d, at + 4 * i, writer.unorm1010102(turn(unit(v)), 1.0) & 0x3FFFFFFF | x & 0xC0000000)
            elif s in (4, 8, 9, 10, 11):
                raise ValueError(f"the tracker's directions are of format 0x{fmt:x}")
            elif s in (16, 17):
                d[at:at + 4 * gm.nverts] = (b"\xff\0\0\0" if s == 16 else bytes(4)) * gm.nverts
            elif s in (20, 21):
                d[at:at + size * gm.nverts] = bytes(size * gm.nverts)
        # each little piece's ball: middle on a grid of 1/16 m, how far its points reach, no cone
        rec = gm.md + 12
        refs = rec + 16 * gm.nmeshlets + 4 * gm.ntris
        for k in range(gm.nmeshlets):
            a, b, v0, t0, cw, dd, e = struct.unpack_from("<HHHHIHH", data, rec + 16 * k)
            n = (a & 127) + 1
            q = [decoded[r.u32(refs + 4 * i) if gm.wide else r.u16(refs + 2 * i)] for i in range(v0, v0 + n)]
            lo, hi = writer.aabb(q)
            cell = [math.floor((lo[j] + hi[j]) / 2 * 16) for j in range(3)]
            centre = [(c + 0.5) / 16 for c in cell]
            struct.pack_into("<HHHHIHH", d, rec + 16 * k, a, writer.half_up(max(math.dist(centre, p) for p in q)), v0, t0, (cell[0] + 2048) | (cell[1] + 2048) << 12, cell[2] + 2048, 0)
        lo, hi = writer.aabb(decoded)
        mb = r.v(m + 0x18)
        if mb is not None:
            struct.pack_into("<4f4f", d, mb, *lo, lo[0], *hi, hi[0])
        struct.pack_into("<I", d, r.v(m + 0x28), writer.joaat(BONE))
        struct.pack_into("<H", d, m + 0x14, 1)
        d[m + 0x30] = 1
        struct.pack_into("<I", d, gm.g + 0x2C, 1)
    lo, hi = writer.aabb(points)
    for dr, _ in ds:
        at, count = writer.tilted_boxes(r, dr)
        for k in range(count):
            struct.pack_into("<20f", d, at + 0x50 * k, *lo, 0.0, *hi, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0)
        a, b = [*lo[:2], lo[2] + 1], [*hi[:2], hi[2] + 1]
        struct.pack_into("<4f", d, dr + 0x20, *((a[k] + b[k]) / 2 for k in range(3)), math.dist(a, b) / 2)
        struct.pack_into("<3f", d, dr + 0x30, *a)
        struct.pack_into("<3f", d, dr + 0x40, *b)
    return bytes(d[:virt]), bytes(d[virt:])


def mesh(r):
    """The nearest version's points and triangles."""
    m, gm = compare.geoms(r)[0]
    rec = zdd.meshlet_records(r, gm)
    at = gm.md + 12 + 16 * gm.nmeshlets
    refs = at + 4 * gm.ntris
    out = []
    for k, x in enumerate(rec):
        for i in range(x[3], rec[k + 1][3] if k + 1 < len(rec) else gm.ntris):
            w = r.u32(at + 4 * i)
            out.append([r.u16(refs + 2 * (x[2] + ((w >> s) & 127))) for s in (0, 7, 14)])
    return compare.points(r, gm), out


def games(rest):
    at = lambda b: list(writer.to_game(writer.mat_point(rest[b], (0.0, 0.0, 0.0))))
    return at(BONE), at(FOOT)


def write(v, put, ch, own, rest, glb):
    """Into the build: every file of the tracker, for the character CH whose joints stand at OWN. Says what it did."""
    want = chosen(glb)
    if BONE not in ch.bones:
        return "  the ankle tracker stays as it is: the character has no right shin"
    knee, foot = games(own)
    leg = leg_of(ch.positions, ch.triangles, knee, foot)
    layers = layers_of(ch.positions, ch.triangles, ch.influences, knee, foot)
    done, write.move = 0, None
    there = [json.loads(x) for x in v.run("--json", "ls", FOLDER).decode().splitlines() if "/ankletsprison" in x]
    for name in NAMES:
        e = next((x for x in there if x.get("path", "").endswith("/" + name + ".zdd")), None)
        if e is None:
            continue
        data = v.run("cat", f"{FOLDER}/{name}.zdd")
        r = zdd.Res(data, e["virtual"])
        if want["hide"]:
            virtual, physical = writer.write_part(data, e["virtual"], writer.blank_character(BONE), log=lambda s: None, every_geometry=True)
        else:
            points = [p for m, gm in compare.geoms(r) for p in compare.points(r, gm)]
            how = fit(points, games(rest), leg, knee, foot, want, layers)
            if how is None:
                return "  the ankle tracker stays as it is: no shin was found on this character"
            virtual, physical = rewrite(data, e["virtual"], how[0], how[1])
            write.move = write.move or how[0]
        put(name, virtual, physical)
        done += 1
    return f"  the ankle tracker: {done} files " + ("draw nothing" if want["hide"] else "sit on the character's shin " + str({k: x for k, x in want.items() if x != START[k]} or "by themselves"))


write.move = None


def lamp(data, virt, own):
    """Where LAMP_BONE must rest, in the game's axes, for the light to be on the tracker as write() moved it. DATA, VIRT: the game's own
    fragment. None when the tracker stayed or the body hasn't the bones. OWN: the character's rest, changed for that bone."""
    import skeleton
    _, b, _, _, names = skeleton.tables(data, virt)
    if write.move is None or BONE not in names or LAMP_BONE not in names or LAMP_BONE not in own:
        return None
    world = []
    for i in range(len(names)):
        rec = b + 0x50 * i
        parent = struct.unpack_from("<h", data, rec + 0x46)[0]
        m = skeleton._matrix(struct.unpack_from("<4f", data, rec), struct.unpack_from("<3f", data, rec + 16))
        world.append(skeleton._times(m, world[parent]) if parent >= 0 else m)
    turned = lambda m: [sum(LAMP[k] * m[4 * k + j] for k in range(3)) for j in range(3)]  # noqa: E731
    calf, bone = world[names.index(BONE)], world[names.index(LAMP_BONE)]
    goal = write.move(tuple(calf[12 + j] + turned(calf)[j] for j in range(3)))
    at = sub(goal, turned(bone))
    m = list(own[LAMP_BONE])
    m[12:15] = [at[0], at[2], -at[1]]  # glTF axes
    own[LAMP_BONE] = m if isinstance(own[LAMP_BONE], list) else type(own[LAMP_BONE])(m)
    return goal


if __name__ == "__main__":
    import build
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.dirname(os.path.dirname(here))
    if len(sys.argv) != 3 or sys.argv[1] != "mesh":
        raise SystemExit(__doc__)
    os.environ.setdefault("VICERPF_NAMES", os.path.join(root, "tools", "data", "names.txt"))
    v = build.Vicerpf(os.path.join(root, "external", "vicerpf", "target", "release", "vicerpf.exe"), sys.argv[2])
    e = next(json.loads(x) for x in v.run("--json", "ls", FOLDER).decode().splitlines() if f"/{NAMES[0]}.zdd" in x)
    points, triangles = mesh(zdd.Res(v.run("cat", f"{FOLDER}/{NAMES[0]}.zdd"), e["virtual"]))
    rest = writer.game_rest(os.path.join(root, "importer", "data", "skeleton_female.json"))
    print(json.dumps({"mesh": {"points": [[round(x, 6) for x in p] for p in points], "triangles": triangles, "was": games(rest)}}))
