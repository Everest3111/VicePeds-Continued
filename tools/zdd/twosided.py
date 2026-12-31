"""clothes seen from both sides. The game draws a face from one side only, so an open sleeve, a bow or a ribbon has no
inside. Every loose piece of clothing with an open edge gets its triangles a second time, turned round, on the same points.
Clothes are the pieces that hang on the spare muscle bones; skin, hair, face and tail stay as they are."""
import math

OTHER = ("BM_Chin", "BM_L_Cheek", "BM_R_Cheek", "BM_L_NeckBack2", "BM_R_NeckBack2", "BM_Occipitalis", "BM_Throat2", "BM_L_Mastoid2",
         "BM_R_Mastoid2", "BM_Stomach_WeaponTuck", "BM_pelvisRearLo")
WINGS = ("BM_L_Top_Breast", "BM_R_Top_Breast", "BM_L_Bot_Breast", "BM_R_Bot_Breast", "PH_L_Breast", "PH_R_Breast")


HIS = ("BM_L_NeckBack0",)  # a piece of Jason's tail; on Lucia it carries clothes


STRAND = 300  # the most triangles of a strand of hair


def tail_there(ch):
    """Whether that bone is a piece of the tail here: some points hang on it and on the tail's own bone beside it (a tail of twelve bones)."""
    return any({"BM_L_NeckBack0", "Tuck_L_Tgt"} <= {b for b, w in inf if w > 0} for inf in ch.influences)


def cloth(bone, his=False):
    if his and bone in HIS:
        return False
    return bone.startswith(("BM_", "MH_", "RB_")) and bone not in OTHER and bone not in WINGS


def twosided(ch, most=65025, points=32766, his=False):
    """Adds the insides to CH, returns how many triangles."""
    ids, at = {}, []
    for p in ch.positions:
        at.append(ids.setdefault(tuple(round(c, 5) for c in p), len(ids)))
    par = list(range(len(ids)))

    def top(x):
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    edges, have = {}, set()
    for t in ch.triangles:
        a, b, c = (at[v] for v in t)
        par[top(b)] = top(a)
        par[top(c)] = top(a)
        have.add(frozenset((a, b, c)))
        for e in ((a, b), (b, c), (c, a)):
            e = tuple(sorted(e))
            edges[e] = edges.get(e, 0) + 1
    is_open = {top(e[0]) for e, n in edges.items() if n == 1}
    share = {}
    for v, inf in enumerate(ch.influences):
        s = share.setdefault(top(at[v]), [0.0, 0.0])
        for b, w in inf:
            s[0] += w * cloth(b, his)
            s[1] += w
    more, ends = {}, []
    for t in ch.triangles:
        k = top(at[t[0]])
        if k in is_open and share[k][0] > 0.6 * share[k][1]:
            more.setdefault(k, []).append((t[0], t[2], t[1]))
    # small loose pieces with an open end that are no clothes (strands of hair): an inside near that end, where one looks into them
    size = {}
    for t in ch.triangles:
        size[top(at[t[0]])] = size.get(top(at[t[0]]), 0) + 1
    near = {x for e, n in edges.items() if n == 1 for x in e}
    for t in ch.triangles:
        k = top(at[t[0]])
        if k in is_open and k not in more and size[k] <= STRAND and any(at[v] in near for v in t):
            ends.append((t[0], t[2], t[1]))
    if len(ch.triangles) < 10000 or len(ch.triangles) + sum(map(len, more.values())) + len(ends) > most - 2000:  # not far away; clothes first
        ends = []
    total = sum(map(len, more.values())) + len(ends)
    if len(ch.triangles) + total > most:
        return 0
    # the widest piece (a top with sleeves) gets a lining of its own, 2 mm in and lit from inside, while there are points left
    for k in sorted(more, key=lambda k: -_wide(ch, more[k]))[:1]:
        new = {v: 0 for t in more[k] for v in t}
        if len(ch.positions) + len(new) > points:
            continue
        deep = _depth(ch, new)
        for v in new:
            new[v] = len(ch.positions)
            n = ch.normals[v]
            ch.positions.append(tuple(c - deep[v] * d for c, d in zip(ch.positions[v], n)))
            ch.normals.append(tuple(-d for d in n))
            ch.uvs.append(ch.uvs[v])
            ch.influences.append(ch.influences[v])
        # the lining and the cloth are joined along every open edge (collar, cuffs, hem): between the two one looked into the cloth
        rim = [(b, a) for t in ch.triangles if t[0] in new and t[1] in new and t[2] in new
               for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])) if edges[tuple(sorted((at[a], at[b])))] == 1]
        more[k] = [tuple(new[v] for v in t) for t in more[k]]
        if len(ch.triangles) + total + 2 * len(rim) <= most:
            more[k] += [t for b, a in rim for t in ((b, a, new[a]), (b, new[a], new[b]))]
            total += 2 * len(rim)
    for t in more.values():
        ch.triangles.extend(t)
    ch.triangles.extend(ends)
    return total


def _depth(ch, points, most=0.002, look=0.008):
    """How far in the lining lies at each point: 2 mm, but at most a quarter of the way to the cloth's other side (a rolled collar
    is thinner than that, and the lining came out of it)."""
    grid = {}
    for v in points:
        grid.setdefault(tuple(int(c // look) for c in ch.positions[v]), []).append(v)
    out = {}
    for v in points:
        p, n, d = ch.positions[v], ch.normals[v], most
        x, y, z = (int(c // look) for c in p)
        for i in (x - 1, x, x + 1):
            for j in (y - 1, y, y + 1):
                for k in (z - 1, z, z + 1):
                    for w in grid.get((i, j, k), ()):
                        q, m = ch.positions[w], ch.normals[w]
                        if n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0.3:
                            e = [b - a for a, b in zip(p, q)]
                            far = math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2])
                            into = -(e[0] * n[0] + e[1] * n[1] + e[2] * n[2])  # how far the other side lies straight in
                            if far < look and into > -0.0005:
                                d = min(d, into / 4)
        out[v] = max(d, 0.00005)
    return out


def _wide(ch, triangles):
    x = [ch.positions[v][0] for t in triangles for v in t]
    return max(x) - min(x)
