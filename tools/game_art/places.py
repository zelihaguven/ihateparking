"""What makes each part of Istanbul itself: the landmarks and the things on the pavement, modelled and lit in Blender.

    python places.py OUT FONT [--preview] [names...]

Needs Blender as a module (pip install bpy). Fronts look towards -y, 1 unit is 1 metre. The night light is baked in: big
things get a texture, small things carry it in the colours of their corners, so they need no picture at all.
"""
import math, random, sys
from pathlib import Path
import bpy
from mathutils import Euler, Matrix, Vector
from buildings import arch, box, font, material, mats, mesh, render_settings, text

PI = math.pi
sin, cos = math.sin, math.cos


# ---------- shapes ----------
def ring(profile, m, n=24, x=0, y=0, a0=0., a1=2 * PI, squash=1.):
    """A turned shape: profile is a list of (radius, height)."""
    full = abs(a1 - a0 - 2 * PI) < 1e-6; k = n if full else n + 1; v, f = [], []
    for r, z in profile: v += [(x + r * cos(a0 + (a1 - a0) * i / n), y + r * squash * sin(a0 + (a1 - a0) * i / n), z) for i in range(k)]
    for j in range(len(profile) - 1):
        for i in range(n): a, b = j * k + i, j * k + (i + 1) % k; f.append((a, b, b + k, a + k))
    return mesh(v, f, m)


def dome(r, x, y, z, m, n=20, a0=0., a1=2 * PI, high=1., steps=7): return ring([(r * cos(PI / 2 * i / steps) if i < steps else .01, z + r * high * sin(PI / 2 * i / steps)) for i in range(steps + 1)], m, n, x, y, a0, a1)


def turned(x, y, a, w, d, z0, z1, r, m):
    """A box standing on a circle of radius r at angle a, w wide, d deep."""
    c, s = cos(a), sin(a); p = lambda u, q: (x + c * (r + q) - s * u, y + s * (r + q) + c * u)
    base = [p(-w / 2, 0), p(w / 2, 0), p(w / 2, d), p(-w / 2, d)]; v = [(*q, z0) for q in base] + [(*q, z1) for q in base]
    return mesh(v, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)], m)


def rod(a, b, r, m, n=6):
    """A thin round bar from a to b."""
    a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = d.cross(Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((1, 0, 0))).normalized(); w = d.cross(u); r0, r1 = r if isinstance(r, tuple) else (r, r)
    v = [tuple(p + (u * cos(2 * PI * i / n) + w * sin(2 * PI * i / n)) * q) for p, q in ((a, r0), (b, r1)) for i in range(n)]
    return mesh(v, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))], m)


def pointed(x, w, z, h, y, m, n=5):
    """A pointed or round window, flat on a wall facing -y."""
    v = [(x - w / 2, y, z), (x + w / 2, y, z)] + [(x + w / 2 * cos(PI * i / n / 1), y, z + h - w / 2 + w / 2 * 1.15 * sin(PI * i / n)) for i in range(n + 1)]
    return mesh(v, [tuple(range(len(v)))], m)


def flat_text(s, at, size, m, turn=0., fit=None):
    o = text(s, 0, 0, 0, size, m, .015, fit); o.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z"); o.data.transform(o.matrix_world); o.matrix_world.identity(); return o


def sculpt(balls, m, voxel=.07, faces=1500):
    """One smooth body from many: ellipsoids (x, y, z, rx, ry, rz, tilt about x, y, z) and limbs ((a), (b), r0, r1)."""
    parts = []
    for b in balls:
        if isinstance(b[0], tuple): parts.append(rod(b[0], b[1], (b[2], b[3]), m, 12)); parts += [ball(*b[0], *(b[2],) * 3, m=m), ball(*b[1], *(b[3],) * 3, m=m)]
        else: parts.append(ball(*b, m=m))
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = parts[0]; o.data.materials.clear(); o.data.materials.append(m)
    q = o.modifiers.new("r", "REMESH"); q.mode = "VOXEL"; q.voxel_size = voxel; q = o.modifiers.new("s", "SMOOTH"); q.iterations = 4; bpy.context.view_layer.update(); bpy.ops.object.modifier_apply(modifier="r"); bpy.ops.object.modifier_apply(modifier="s")
    q = o.modifiers.new("d", "DECIMATE"); q.ratio = min(1, faces / max(1, len(o.data.polygons) * 2)); bpy.ops.object.modifier_apply(modifier="d")
    for p in o.data.polygons: p.material_index = 0; p.use_smooth = True
    return o


def ball(x, y, z, rx, ry, rz, tx=0., ty=0., tz=0., m=None, n=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=n, ring_count=n // 2, location=(x, y, z), rotation=(tx, ty, tz)); o = bpy.context.object; o.scale = (rx, ry, rz); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); o.data.materials.append(m); return o


# ---------- landmarks ----------
def kule(rnd):
    """Galata Tower at its real size: 62 m to the tip, rubble walls, two galleries and the lead cone."""
    stone = material("stone", (.42, .36, .29), .9, noise=.35, scale=1.1, bump=.4, stain=.22, pattern="blocks"); pale = material("pale", (.55, .48, .39), .85, noise=.25, scale=2, stain=.15); lead = material("lead", (.17, .20, .25), .5, noise=.3, scale=1.5, stain=.25); dark = material("hole", (.01, .01, .02), .3); room = material("room", (1, .62, .30), 1, 1.5); gold = material("gold", (.9, .6, .2), .3, metal=1); iron = material("iron", (.03, .03, .035), .5)
    ring([(8.7, 0), (8.5, 3), (8.3, 3.05), (8.1, 41)], stone, 48)
    for z in (3, 14, 25, 35.5): ring([(8.25, z), (8.55, z + .15), (8.55, z + .45), (8.2, z + .6)], pale, 48)
    for f, z in enumerate((7, 12, 18, 23, 29, 33)):
        for i in range(8): a = 2 * PI * (i + (f % 2) * .5) / 8; r = 8.17 - (z / 41) * .1; turned(0, 0, a, 1.25, .12, z - .2, z + 2.2, r, pale); turned(0, 0, a, .8, .16, z, z + 1.9, r, room if rnd.random() < .45 else dark)
    ring([(8.1, 41), (8.5, 41.6), (9.0, 42.4), (9.0, 42.9), (7.4, 42.9)], pale, 48) # the ring of arches with the restaurant behind
    ring([(7.0, 42.9), (7.0, 49)], room, 28)
    for i in range(14):
        a = 2 * PI * i / 14; turned(0, 0, a, 1.15, 1.2, 42.9, 49, 6.9, stone); q = 2 * PI * (i + .5) / 14
        for k in range(6): u = -1.1 + 2.2 * (k + .5) / 6; h = 1.15 * math.sqrt(max(0, 1 - (u / 1.15) ** 2)); turned(0, 0, q + u / 7.6, .42, 1.15, 46.9 + h, 49, 6.92, stone)
        turned(0, 0, q, .07, .1, 42.9, 48, 7.05, iron); turned(0, 0, q, 2.3, .06, 45.4, 45.5, 7.05, iron)
    ring([(8.1, 49), (8.7, 49.4), (8.9, 49.9), (6.6, 49.9)], pale, 48)
    for k in range(56): turned(0, 0, 2 * PI * k / 56, .05, .05, 49.9, 51, 8.7, iron)
    ring([(8.76, 50.95), (8.76, 51.05), (8.68, 51.05)], iron, 48)
    ring([(6.4, 49.9), (6.4, 54)], stone, 40)
    for i in range(14): a = 2 * PI * i / 14; turned(0, 0, a, 1.5, .1, 50.2, 53.2, 6.36, pale); turned(0, 0, a, 1.05, .16, 50.3, 52.9, 6.36, room)
    ring([(6.4, 54), (7.2, 54.3), (7.2, 54.6), (6.5, 55.1), (4.6, 58), (2.4, 61.4), (.25, 65), (.12, 65.2)], lead, 40)
    for i in range(20): a = 2 * PI * i / 20; rod((6.5 * cos(a), 6.5 * sin(a), 55.15), (.3 * cos(a), .3 * sin(a), 65), .06, lead, 4)
    rod((0, 0, 65), (0, 0, 68), .09, gold); ball(0, 0, 65.7, .35, .35, .35, m=gold); ball(0, 0, 66.6, .22, .22, .22, m=gold)
    box(-1.6, 1.6, -9.6, -7.8, 0, 5, pale, ""); pointed(0, 1.8, 0, 3.6, -9.65, dark); lamps([(11.5 * cos(a), 11.5 * sin(a), .6) for a in [PI * i / 4 + .3 for i in range(8)]], (0, 0, 30), 2600, (1, .66, .40)); lamps([(8.6 * cos(a), 8.6 * sin(a), 50.1) for a in [PI * i / 3 for i in range(6)]], (0, 0, 60), 130, (1, .75, .55), .8); flood(42, 44, 42000)


def cami(rnd):
    """An imperial mosque: big dome on four half domes, small domes at the corners, a portico and four minarets."""
    stone = material("stone", (.52, .47, .41), .85, noise=.22, scale=1.6, bump=.25, stain=.16, pattern="blocks"); lead = material("lead", (.20, .24, .29), .45, noise=.25, scale=1.2, stain=.2); room = material("room", (1, .66, .34), 1, 1.8); frame = material("frame", (.62, .57, .50), .8); gold = material("gold", (.9, .62, .2), .3, metal=1); dark = material("hole", (.02, .02, .03), .4)
    box(-13, 13, -11, 11, 0, 8.6, stone, "u"); box(-13.3, 13.3, -11.3, 11.3, 8.6, 9.1, frame, "u"); box(-9.4, 9.4, -9.4, 9.4, 9.1, 11.2, stone, "u"); tip = lambda x, y, z: (rod((x, y, z), (x, y, z + 1.3), .06, gold, 5), ball(x, y, z + .45, .17, .17, .17, m=gold, n=8))
    ring([(8.6, 11.2), (8.6, 14), (9, 14.1), (9, 14.4), (8.4, 14.5)], stone, 48); dome(8.4, 0, 0, 14.4, lead, 40, high=.86, steps=10); tip(0, 0, 21.6)
    for i in range(24): a = 2 * PI * i / 24; turned(0, 0, a, .85, .12, 11.6, 13.7, 8.56, room); turned(0, 0, a + PI / 24, .5, .6, 11.2, 14, 8.5, frame)
    for x, y, a in ((0, -9.3, PI), (0, 9.3, 0), (-9.3, 0, PI / 2), (9.3, 0, -PI / 2)):
        ring([(5.2, 9.1), (5.2, 10.6), (5.5, 10.7), (5.0, 10.9)], stone, 20, x, y, a, a + PI); dome(5.0, x, y, 10.8, lead, 20, a, a + PI, .82)
        for i in range(7): q = a + PI * (i + .5) / 7; turned(x, y, q, .7, .1, 9.3, 10.4, 5.18, room)
    for x in (-10.6, 10.6):
        for y in (-8.8, 8.8): ring([(2.2, 9.1), (2.2, 10.4), (2.4, 10.5)], stone, 16, x, y); dome(2.2, x, y, 10.5, lead, 16); tip(x, y, 12.7)
    for side in (1, -1): # windows in two rows on the long walls
        for i in range(9):
            x = -11.2 + i * 2.8
            for z, h, w in ((1.2, 2.6, 1.1), (5.0, 2.4, 1.2)): y = side * 11.03; f = pointed(x, w + .4, z - .2, h + .45, y, frame); g = pointed(x, w, z, h, y + side * .04, room if rnd.random() < .85 else dark); [o.data.flip_normals() for o in (f, g) if side > 0]
    for i in range(7):
        y = -8.6 + i * 2.87
        for x in (-13, 13):
            for z, h in ((1.2, 2.4), (5, 2.2)): e = .05 if x > 0 else -.05; box(min(x, x + e), max(x, x + e), y - .75, y + .75, z - .2, z + h + .2, frame, ""); box(min(x, x + 2 * e), max(x, x + 2 * e), y - .5, y + .5, z, z + h, room, "")
    for i in range(7): # the portico
        x = -11.1 + i * 3.7; dome(1.55, x, -13.4, 6.1, lead, 14, steps=5)
        if i < 6: rod((x + 1.85, -15, 0), (x + 1.85, -15, 4.4), .24, frame, 10)
        for k in range(7): u = -1.7 + 3.4 * (k + .5) / 7; h = 1.25 * math.sqrt(max(0, 1 - (u / 1.65) ** 2)); box(x + u - .25, x + u + .25, -15.2, -14.8, 4.1 + h, 5.9, stone, "")
    for x in (-13, 13): box(x - .45, x + .45, -15.3, -11, 0, 5.9, stone, "")
    box(-13.4, 13.4, -15.4, -11, 5.9, 6.15, frame, "")
    for x in (-15.6, 15.6):
        for y in (-10.5, 10.5): # minarets: a foot, a fluted shaft, two balconies with a ring of light, a lead cone
            big = y < 0; top = 33 if big else 27; box(x - 1.6, x + 1.6, y - 1.6, y + 1.6, 0, 7.5, stone, "u"); ring([(1.9, 7.5), (1.15, 9.6), (1.05, top)], stone, 14, x, y)
            for z in ((17, 25) if big else (20,)):
                ring([(1.05, z - 1.5), (1.4, z - .9), (1.85, z - .3), (1.95, z), (1.95, z + .9), (1.85, z + .9), (1.85, z + .1), (1, z + .1)], frame, 16, x, y); ring([(1.3, z - 1.15), (1.72, z - .45)], material("ringlight", (1, .78, .5), 1, 1.6), 16, x, y)
            ring([(1.05, top), (1.3, top + .2), (1.2, top + .6), (.08, top + 6.5)], lead, 14, x, y); tip(x, y, top + 6.3)
    lamps([(x, y, .5) for x in (-9, 0, 9) for y in (-19, 15)] + [(x, y, .5) for x in (-18, 18) for y in (-5, 5)], (0, 0, 9), 620, (1, .70, .42)); lamps([(x * 1.25, y * 1.25, .5) for x in (-15.6, 15.6) for y in (-10.5, 10.5)], None, 420, (1, .74, .48), 1); lamps([(9.2 * cos(a), 9.2 * sin(a), 11.4) for a in [PI * i / 4 + PI / 8 for i in range(8)]], (0, 0, 19), 170, (.95, .76, .62), 1.2); flood(48, 19, 30000)


def vapur(rnd):
    """A white city ferry, the water at z = 0, bow towards +x."""
    white = material("white", (.62, .62, .64), .5, noise=.12, scale=1.5, stain=.2); hull = material("hull", (.03, .035, .06), .5); wood = material("wood", (.34, .17, .08), .5, noise=.3, scale=5); room = material("room", (1, .76, .46), 1, 1.7); cream = material("funnel", (.72, .56, .20), .5); black = material("black", (.02, .02, .02), .5); buoy = material("buoy", (.7, .12, .14), .5); dark = material("dark", (.05, .06, .09), .2)
    half = lambda x, w: w * (1 - max(0, (abs(x + 1) - 9) / 12.4) ** 2.2) if abs(x + 1) < 21.4 else 0
    xs = [-22 + 42 * i / 28 for i in range(29)]
    def skin(z0, w0, z1, w1, m, lift=0.):
        for s in (1, -1):
            v = []
            for x in xs: up = lift * max(0, (abs(x + 1) - 8) / 13) ** 2; v += [(x, s * half(x, w0), z0), (x, s * half(x, w1), z1 + up)]
            o = mesh(v, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) if s < 0 else (2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(28)], m)
    skin(-.6, 3.5, .55, 4, hull); skin(.55, 4, 2.6, 4.5, white, .9); skin(1.55, 4.27, 1.75, 4.34, wood)
    def deck(z, w, a, b, m): v = [(x, s * min(half(x, 4.5), w), z) for s in (-1, 1) for x in xs if a <= x <= b]; n = len(v) // 2; mesh(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], m)
    deck(2.6, 9, -21, 19, wood)
    for z, a, b, w, h in ((2.6, -15.5, 12.5, 3.7, 2.5), (5.25, -14, 10, 3.3, 2.4)):
        box(a, b, -w, w, z, z + h, white, "u"); n = int((b - a) / 1.55)
        for i in range(n):
            x = a + .5 + i * (b - a - .6) / n
            for s in (-1, 1): y = s * (w + .03); box(x, x + 1.05, min(y, y - s * .1), max(y, y - s * .1), z + .85, z + 1.95, room if rnd.random() < .92 else dark, ""); box(x - .08, x + 1.13, min(y, y + s * .04), max(y, y + s * .04), z + .74, z + .85, wood, "")
        for x in (a, b): e = .05 if x == b else -.05; [box(min(x, x + e), max(x, x + e), y - .6, y + .6, z + .8, z + 1.95, room, "") for y in (-2, 0, 2)]
        box(a - 2.2, b + 2.2, -w - .55, w + .55, z + h, z + h + .14, white, ""); rail = material("rail", (.5, .5, .52), .5)
        for s in (-1, 1):
            for q in (.45, .9): box(a - 2, b + 2, s * (w + .5) - .02, s * (w + .5) + .02, z + h + .14 + q, z + h + .17 + q, rail, "")
            for i in range(25): x = a - 2 + (b - a + 4) * i / 24; box(x, x + .05, s * (w + .5) - .025, s * (w + .5) + .025, z + h + .14, z + h + 1.05, rail, "")
            for x in (a + 4, a + 12, b - 5): ring([(.24, 0), (.36, .06), (.36, .1), (.24, .14)], buoy, 12).data.transform(Matrix.Translation((x, s * (w + .56), z + h + .62)) @ Matrix.Rotation(PI / 2, 4, "X"))
    box(6.2, 9.6, -2.2, 2.2, 7.8, 10, white, "u"); box(9.55, 9.68, -2, 2, 8.7, 9.6, dark, ""); [box(6.6, 9.3, s * 2.24 - .03, s * 2.24 + .03, 8.7, 9.6, dark, "") for s in (-1, 1)]; box(5.9, 10, -2.5, 2.5, 10, 10.14, white, "")
    ring([(1.25, 7.8), (1.15, 12.6)], cream, 24, -2.4, 0, squash=.72); ring([(1.16, 12.6), (1.14, 13.6), (.9, 13.62)], black, 24, -2.4, 0, squash=.72); ring([(1.2, 10.2), (1.27, 10.25), (1.27, 11.3), (1.2, 11.35)], buoy, 24, -2.4, 0, squash=.72)
    rod((4.5, 0, 7.8), (4.2, 0, 15.5), (.12, .05), white); rod((4.35, -1.6, 13), (4.35, 1.6, 13), .04, white); ball(4.2, 0, 15.6, .16, .16, .16, m=material("mast", (1, .95, .85), 1, 8)); ball(9.4, 2.6, 9.5, .15, .15, .15, m=material("green", (.1, 1, .4), 1, 8)); ball(9.4, -2.6, 9.5, .15, .15, .15, m=material("red", (1, .06, .1), 1, 8))
    for s in (-1, 1): flat = flat_text("KADIKÖY", (14.6, s * 4.22, 2.3), .8, material("name", (.05, .07, .16), .5), 0 if s < 0 else PI, 3)
    for x in (-18, 15): box(x - .3, x + .3, -.3, .3, 2.7, 3.3, material("bitt", (.1, .1, .11), .4), "")
    lamps([(x, y, 6) for x in (-14, 0, 14) for y in (-14, 14)], (0, 0, 4), 420, (.95, .72, .62), 3)


def facade(x0, x1, y, z, floors, rnd, wall, trim, room, dark, step=3., both=True):
    """A palace wing: tall windows between half columns, balustrade on top."""
    n = max(1, round((x1 - x0) / step)); high = 5.2; w = (x1 - x0) / n
    for s in ((-1, 1) if both else (-1,)):
        yy = y[0] if s < 0 else y[1]; out = lambda a, b: (yy - b, yy - a) if s < 0 else (yy + a, yy + b)
        for f in range(floors):
            q = z + f * high
            for i in range(n):
                x = x0 + (i + .5) * w; hw = .62; a, b = out(0, .12); box(x - hw - .24, x + hw + .24, a, b, q + .9, q + 4.2, trim, ""); a, b = out(.08, .16); box(x - hw, x + hw, a, b, q + 1.05, q + 3.95, room if rnd.random() < .8 else dark, ""); a, b = out(.14, .2); box(x - .04, x + .04, a, b, q + 1.05, q + 3.95, trim, ""); box(x - hw, x + hw, a, b, q + 3, q + 3.08, trim, ""); a, b = out(0, .4); box(x - hw - .35, x + hw + .35, a, b, q + 4.3, q + 4.46, trim, "")
            for i in range(n + 1): x = x0 + i * w; a, b = out(0, .42); box(x - .24, x + .24, a, b, q + .3, q + 4.6, trim, ""); a, b = out(0, .55); box(x - .34, x + .34, a, b, q + 4.4, q + 4.75, trim, ""); box(x - .34, x + .34, a, b, q, q + .4, trim, "")
            a, b = out(-.1, .62); box(x0 - .4, x1 + .4, a, b, q + 4.75, q + 5.1, trim, "")
        t = z + floors * high; a, b = out(.1, .35); box(x0 - .3, x1 + .3, a, b, t + .75, t + .9, trim, "")
        for i in range(int((x1 - x0) / .5)): x = x0 + .25 + i * .5; box(x - .08, x + .08, a, b, t, t + .75, trim, "tu")


def saray(rnd):
    """Dolmabahçe Palace: a high middle and two long wings on a quay."""
    wall = material("wall", (.56, .52, .47), .8, noise=.18, scale=1.5, bump=.12, stain=.16); trim = material("trim", (.66, .62, .56), .75, noise=.12, scale=3, stain=.1); room = material("room", (1, .72, .40), 1, 1.5); dark = material("hole", (.02, .02, .04), .2); lead = material("lead", (.20, .23, .28), .5, noise=.2, stain=.2); quay = material("quay", (.26, .24, .24), .8, noise=.3, scale=2, bump=.3, stain=.3)
    box(-62, 62, -12, 12, -1.6, .5, quay, "u")
    for x0, x1, y0, y1, f in ((-15, 15, -7.5, 7.5, 3), (-52, -15, -5.6, 5.6, 2), (15, 52, -5.6, 5.6, 2), (-60, -52, -7, 7, 2), (52, 60, -7, 7, 2)):
        h = .5 + f * 5.2; box(x0, x1, y0, y1, .5, h, wall, "u"); facade(x0 + .4, x1 - .4, (y0, y1), .5, f, rnd, wall, trim, room, dark, 3.1); v = [(x0, y0, h + .3), (x1, y0, h + .3), (x1, y1, h + .3), (x0, y1, h + .3), (x0 + 2.5, y0 + 3, h + 2.1), (x1 - 2.5, y0 + 3, h + 2.1), (x1 - 2.5, y1 - 3, h + 2.1), (x0 + 2.5, y1 - 3, h + 2.1)]; mesh(v, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)], lead)
    for s in (-1, 1): # the pediment of the middle
        y = s * 8.2; v = [(-6, y, 16.2), (6, y, 16.2), (0, y, 19.2), (-6, y - s * 1.6, 16.2), (6, y - s * 1.6, 16.2), (0, y - s * 1.6, 19.2)]; mesh(v, [(0, 1, 2) if s < 0 else (2, 1, 0), (0, 2, 5, 3), (1, 4, 5, 2)], trim)
        for x in (-5.4, -3.2, 3.2, 5.4): rod((x, s * 8.3, .5), (x, s * 8.3, 15.9), .34, trim, 12)
        box(-6.2, 6.2, min(y, y - s * 1.4), max(y, y - s * 1.4), 15.7, 16.2, trim, "")
    lamps([(x, s * 11.4, .7) for x in range(-56, 57, 14) for s in (-1, 1)], None, 330, (1, .72, .46), 1.2)


def saat(rnd):
    """The clock tower by the palace: four storeys, each smaller, 27 m."""
    wall = material("wall", (.58, .54, .48), .8, noise=.18, scale=2, bump=.12, stain=.16); trim = material("trim", (.68, .64, .58), .75, noise=.12, scale=3); room = material("room", (1, .74, .44), 1, 1.4); face = material("face", (1, .92, .74), 1, 1.5); black = material("black", (.02, .02, .02), .5); lead = material("lead", (.20, .23, .28), .5); z = 0
    for w, h in ((8.4, 7), (6, 6), (4.6, 5.6), (3.4, 4)):
        a = w / 2; box(-a, a, -a, a, z, z + h, wall, "u"); box(-a - .35, a + .35, -a - .35, a + .35, z + h - .45, z + h, trim, "")
        for k in range(4):
            t = k * PI / 2
            for u in (-a + .35, a - .35): q = Vector((u, -a - .2, 0)); q.rotate(Euler((0, 0, t))); rod((q.x, q.y, z), (q.x, q.y, z + h - .4), .24, trim, 10)
            if z > 12 and z < 14:
                for r, d, m in ((1.55, .1, trim), (1.35, .16, face)): o = ring([(.01, 0), (r, 0)], m, 28); o.data.transform(Matrix.Rotation(t, 4, "Z") @ Matrix.Translation((0, -a - d, z + h / 2)) @ Matrix.Rotation(PI / 2, 4, "X"))
                for l, w2, q in ((1.1, .09, .5), (.75, .13, 2.2)): o = box(-w2 / 2, w2 / 2, -a - .22, -a - .19, z + h / 2, z + h / 2 + l, black, ""); o.data.transform(Matrix.Rotation(t, 4, "Z") @ Matrix.Translation((0, 0, z + h / 2)) @ Matrix.Rotation(q, 4, "Y") @ Matrix.Translation((0, 0, -z - h / 2)))
            else:
                for n, s, m in ((0, 1.25, trim), (1, 1, room)): o = pointed(0, w * .3 * s, z + .9 - (s - 1), h - 2.1 + (s - 1) * 1.5, -a - .04 - n * .05, m, 8); o.data.transform(Matrix.Rotation(t, 4, "Z"))
        z += h
    dome(1.5, 0, 0, z, lead, 16); rod((0, 0, z + 1.4), (0, 0, z + 4), .07, material("gold", (.9, .62, .2), .3, metal=1)); lamps([(8 * cos(a), 8 * sin(a), .5) for a in [PI / 4 + PI * i / 2 for i in range(4)]], (0, 0, 13), 900, (1, .74, .50), 1); flood(24, 17, 6500)


def tram(rnd):
    """The red tram of İstiklal, front towards +x."""
    red = material("red", (.42, .02, .03), .35, noise=.1, scale=3); cream = material("cream", (.68, .60, .44), .5); room = material("room", (1, .78, .48), 1, 1.6); wood = material("wood", (.30, .14, .06), .5, noise=.3, scale=6); black = material("black", (.025, .025, .03), .5); brass = material("brass", (.7, .5, .2), .3, metal=1); lamp = material("lamp", (1, .9, .7), 1, 9)
    box(-4.1, 4.1, -1.1, 1.1, .75, 1.75, red, ""); box(-4.12, 4.12, -1.13, 1.13, 1.7, 1.78, cream, ""); box(-4.12, 4.12, -1.13, 1.13, .75, .82, cream, ""); box(-3.2, 3.2, -1.02, 1.02, 1.78, 2.85, room, ""); box(-4.1, 4.1, -1.1, 1.1, 2.85, 3.05, red, "")
    for s in (-1, 1):
        y = s * 1.06
        for i in range(8): x = -3.2 + i * 6.4 / 7; box(x - .07, x + .07, y - .05, y + .05, 1.78, 2.85, wood, "")
        box(-3.2, 3.2, y - .05, y + .05, 2.5, 2.56, wood, ""); flat_text("TAKSİM - TÜNEL", (0, s * 1.15, 1.25), .42, brass, 0 if s < 0 else PI)
        for x in (-4.0, 4.0): rod((x, s * 1.02, 1.75), (x, s * 1.02, 2.9), .045, brass)
        for x in (-1.3, 1.3): ring([(.01, 0), (.4, 0), (.4, .12), (.01, .12)], black, 20).data.transform(Matrix.Translation((x, s * .85 + .06, .42)) @ Matrix.Rotation(PI / 2, 4, "X"))
    v = [(x, y, z) for x in (-4.5, 4.5) for y, z in ((-1.25, 3.05), (-1.15, 3.2), (-.6, 3.38), (.6, 3.38), (1.15, 3.2), (1.25, 3.05))]; mesh(v, [(i, i + 6, i + 7, i + 1) for i in range(5)] + [(5, 4, 3, 2, 1, 0), (6, 7, 8, 9, 10, 11), (0, 5, 11, 6)], cream); box(-3, 3, -.55, .55, 3.36, 3.62, wood, "")
    box(-3.4, 3.4, -.9, .9, .35, .75, black, "")
    for s in (-1, 1): x = s * 4.12; box(min(x, x + s * .1), max(x, x + s * .1), -.14, .14, 1.25, 1.53, lamp, ""); box(min(x, x + s * .06), max(x, x + s * .06), -.5, .5, 3.08, 3.36, material("line", (1, .85, .6), 1, 1.2), ""); box(s * 4.1 - .2, s * 4.1 + .2, -.9, .9, .3, .45, black, "")
    rod((-.5, 0, 3.6), (-3.2, 0, 5.1), .035, black); lamps([(5, -5, 6), (-5, -5, 6), (0, 6, 6)], (0, 0, 1.5), 330, (1, .68, .5), 1); ground()


def anit(rnd):
    """The Republic Monument in Taksim: a marble gate with bronze people in it."""
    marble = material("marble", (.52, .38, .35), .6, noise=.25, scale=2.4, stain=.2); pale = material("pale", (.62, .56, .52), .7, noise=.15, scale=3); bronze = material("bronze", (.16, .13, .08), .4, noise=.3, scale=4, metal=.6)
    box(-2.6, 2.6, -3.6, 3.6, 0, .5, pale, "u"); box(-2, 2, -3, 3, .5, 1.6, marble, "u")
    for s in (-1, 1): box(-1.6, 1.6, min(s * 1.45, s * 2.7), max(s * 1.45, s * 2.7), 1.6, 9, marble, ""); box(-1.75, 1.75, min(s * 1.3, s * 2.85), max(s * 1.3, s * 2.85), 1.6, 2, pale, "")
    for i in range(12): a, b = -1.5 + 3 * i / 12, -1.5 + 3 * (i + 1) / 12; q = (a + b) / 2; h = 7 + math.sqrt(max(0, 1.5 ** 2 - q * q)); box(-1.6, 1.6, a, b, h, 9, marble, "")
    box(-1.9, 1.9, -3, 3, 9, 9.4, pale, ""); box(-1.5, 1.5, -2.6, 2.6, 9.4, 10.2, marble, "u"); box(-1.65, 1.65, -2.75, 2.75, 10.2, 10.45, pale, "")
    def figure(x, y, z, h, arm=0.): return [(x, y, z + h * .93, h * .065, h * .06, h * .08), (x, y, z + h * .68, h * .10, h * .15, h * .19), ((x, y - h * .06, z + h * .5), (x + .05, y - h * .08, z), h * .075, h * .05), ((x, y + h * .06, z + h * .5), (x - .05, y + h * .08, z), h * .075, h * .05), ((x, y - h * .16, z + h * .8), (x - .15 - arm, y - h * .2, z + h * (.5 + arm)), h * .045, h * .035), ((x, y + h * .16, z + h * .8), (x - .1, y + h * .19, z + h * .48), h * .045, h * .035), (x + .03, y, z + h * .45, h * .10, h * .14, h * .2)]
    for s in (-1, 1): sculpt([b for x, y, h, arm in ((-1.0, 0, 2.5, .1), (-.5, .75, 2.2, 0), (-.5, -.75, 2.2, 0)) for b in figure(s * x, y, 1.6, h, arm)], bronze, .05, 1500)
    lamps([(s * 5, y, .3) for s in (-1, 1) for y in (-2.5, 2.5)], (0, 0, 6), 210, (1, .72, .52), .5)


def kartal(rnd):
    """The eagle of Beşiktaş, wings open."""
    bronze = material("bronze", (.05, .05, .06), .3, noise=.2, scale=4, metal=.4); beak = material("beak", (.7, .5, .15), .4); white = material("white", (.7, .7, .7), .5); foot(); z = 4
    sculpt([(0, 0, z + 2, .75, .8, 1.35, 0, -.25, 0), (-.35, 0, z + 3.3, .5, .48, .5), (.4, 0, z + .9, .8, .55, .28, 0, .7, 0)] + [((-.1, s * .35, z + 1), (-.25, s * .45, z + .1), .28, .14) for s in (-1, 1)] + [((0, s * .6, z + 2.8), (.1, s * 2.1, z + 3.9), .42, .3) for s in (-1, 1)] + [((.1, s * 2.1, z + 3.9), (.2, s * 3.9, z + 5.3), .3, .16) for s in (-1, 1)], bronze, .06, 2200)
    for s in (-1, 1):
        for i in range(13): t = i / 12; y = .7 + 3.3 * t; top = z + 2.9 + 2.5 * t ** 1.1; l = 1.9 + 1.0 * sin(PI * min(1, t * 1.1)) - .3 * t; w = .17; v = [(.12, s * (y - w), top), (.12, s * (y + w), top + .1), (.42, s * (y + w + .35 * t + .1), top - l + .1), (.42, s * (y - w + .35 * t + .1), top - l)]; mesh(v + [(x + .07, a, b) for x, a, b in v], [(0, 1, 2, 3), (7, 6, 5, 4), (3, 2, 6, 7), (0, 3, 7, 4), (2, 1, 5, 6)], bronze)
    sculpt([(-.42, 0, z + 3.45, .47, .47, .42)], white, .06, 300); sculpt([((-.8, 0, z + 3.4), (-1.2, 0, z + 3.15), .17, .05)], beak, .035, 160); [ball(-.76, s * .27, z + 3.55, .07, .07, .07, m=bronze, n=8) for s in (-1, 1)]; glowing()


def boga(rnd):
    """The bull of Altıyol in Kadıköy: head down, ready to run. It looks towards +y."""
    bronze = material("bronze", (.13, .10, .065), .35, noise=.3, scale=3, metal=.55); horn = material("horn", (.55, .48, .36), .4); foot(1.9, 3.4); z = 4
    sculpt([(0, -.6, z + 2.0, .78, 1.5, .85, .06), (0, .9, z + 2.25, .92, 1.1, 1.05, -.2), (0, 1.9, z + 2.1, .62, .85, .72, -.5), (0, 2.65, z + 1.55, .40, .62, .42, -.9), (0, 3.0, z + 1.15, .27, .3, .24), (0, -1.75, z + 2.05, .74, .7, .82)] + [q for s in (-1, 1) for q in (((s * .5, 1.1, z + 1.6), (s * .6, 1.5, z + .85), .40, .22), ((s * .6, 1.5, z + .85), (s * .6, 1.25, z + .1), .2, .16), ((s * .5, -1.8, z + 1.7), (s * .55, -1.35, z + 1), .46, .24), ((s * .55, -1.35, z + 1), (s * .55, -1.95, z + .1), .22, .15), (s * .5, 2.35, z + 2.05, .26, .1, .12, 0, s * .3, 0))] + [((0, -2.4, z + 2.5), (.25, -2.9, z + 2.2), .1, .07), ((.25, -2.9, z + 2.2), (.35, -2.85, z + 1.1), .07, .12)], bronze, .07, 2800)
    for s in (-1, 1): rod((s * .3, 2.5, z + 1.95), (s * .85, 2.65, z + 2.1), (.13, .11), horn, 8); rod((s * .85, 2.65, z + 2.1), (s * 1.0, 3.0, z + 2.55), (.11, .02), horn, 8)
    glowing()


def kedi(rnd):
    """A stone cat for Galata, sitting, tail round its feet."""
    stone = material("stone", (.45, .42, .38), .7, noise=.25, scale=3, stain=.15); eye = material("eye", (.25, 1, .8), 1, 2.2); foot(); z = 4
    sculpt([(.35, 0, z + 1.0, 1.05, .98, 1.05), (0, 0, z + 1.9, .74, .72, 1.05, 0, -.18, 0), (-.35, 0, z + 3.1, .68, .72, .62), (-.86, 0, z + 2.92, .3, .36, .25)] + [((-.5, s * .32, z + 1.7), (-.72, s * .32, z + .15), .27, .2) for s in (-1, 1)] + [(-.9, s * .32, z + .14, .3, .2, .15) for s in (-1, 1)] + [((-.3, s * .42, z + 3.4), (-.32, s * .56, z + 4.1), .28, .04) for s in (-1, 1)] + [((1.2, .3, z + .25), (.8, 1.15, z + .2), .2, .19), ((.8, 1.15, z + .2), (-.3, 1.2, z + .18), .19, .17), ((-.3, 1.2, z + .18), (-.95, .85, z + .17), .17, .12)], stone, .06, 2400)
    for s in (-1, 1): ball(-.93, s * .29, z + 3.2, .08, .13, .13, m=eye, n=10)
    glowing()


def pisi(rnd):
    """A real cat, for the pavement. The game gives it its colour."""
    fur = material("fur", (.62, .58, .55), .9, noise=.35, scale=9); eye = material("eye", (.6, 1, .5), 1, 1.5)
    sculpt([(.35, 0, 1.0, .95, .80, .95), (0, 0, 1.9, .62, .58, 1.0, 0, -.18, 0), (-.35, 0, 3.0, .55, .56, .50), (-.76, 0, 2.86, .22, .27, .18)] + [((-.45, s * .26, 1.7), (-.62, s * .26, .15), .22, .15) for s in (-1, 1)] + [((-.3, s * .33, 3.3), (-.32, s * .42, 3.85), .2, .03) for s in (-1, 1)] + [((1.1, .3, .2), (.8, 1.05, .16), .15, .14), ((.8, 1.05, .16), (-.4, 1.05, .14), .14, .1)], fur, .06, 700)
    for s in (-1, 1): ball(-.83, s * .21, 3.07, .05, .08, .08, m=eye, n=8)
    for o in bpy.context.scene.objects: o.data.transform(Matrix.Scale(.12, 4))
    lamps([(-1, -2, 3)], (0, 0, .2), 110, (1, .75, .58), 1); ground()


def foot(a=1.9, b=1.9):
    marble = material("marble", (.42, .37, .38), .65, noise=.25, scale=2.4, stain=.2); pale = material("pale", (.60, .56, .54), .7, noise=.15, scale=3); box(-a - .7, a + .7, -b - .7, b + .7, 0, .5, pale, "u"); box(-a, a, -b, b, .5, 3.6, marble, "u"); box(-a - .22, a + .22, -b - .22, b + .22, 3.6, 4, pale, "")


def glowing(): lamps([(s * 6, y, .4) for s in (-1, 1) for y in (-4, 4)], (0, 0, 6), 330, (1, .74, .58), .6)


# ---------- the pavement ----------
def agac(rnd):
    """A plane tree with a grate round its foot. The leaves are lit from below by the street."""
    bark = material("bark", (.30, .27, .22), .9, noise=.6, scale=3.5, stain=.3); iron = material("iron", (.05, .05, .055), .5); leaf = [material("leaf%d" % i, c, .8) for i, c in enumerate(((.10, .16, .05), (.15, .19, .06), (.07, .12, .06)))]
    ring([(.62, .02), (.62, .05), (.25, .05)], iron, 10); tips = []
    p = [(0, 0, 0), (.05, .03, 1.2), (-.04, .06, 2.4), (.06, 0, 3.5)]
    for i in range(3): rod(p[i], p[i + 1], (.21 - i * .035, .21 - (i + 1) * .035), bark, 8)
    for i in range(6):
        a = 2 * PI * i / 6 + rnd.uniform(-.3, .3); z = rnd.uniform(3.0, 3.5); l = rnd.uniform(1.0, 1.7); q = (cos(a) * l * .6, sin(a) * l * .6, z + 1.2); e = (cos(a) * l * 1.1, sin(a) * l * 1.1, z + rnd.uniform(2.2, 3.4)); rod((p[3][0], p[3][1], z), q, (.09, .06), bark, 5); rod(q, e, (.06, .025), bark, 5); tips += [q, e]
    tips += [(0, 0, 6.8), (.3, -.3, 6), (-.4, .4, 5.6)]
    for c in tips:
        for _ in range(120):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, .75))).normalized() * rnd.uniform(.35, 1.0) * 1.05; at = Vector(c) + d; s = rnd.uniform(.09, .17); u = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, .5))).normalized(); w = u.cross(d.normalized() + Vector((.01, .3, .2))).normalized()
            mesh([tuple(at - u * s), tuple(at + w * s * .7), tuple(at + u * s), tuple(at - w * s * .7)], [(0, 1, 2, 3)], rnd.choice(leaf))
    lamps([(2.5, -2.5, 3), (-2.5, 2.5, 3)], (0, 0, 6), 260, (1, .72, .45), .6); lamps([(0, 0, 12)], (0, 0, 5), 260, (.5, .5, 1), 4)


def leaves(rnd, tips, n, spread, size, leaf, flat=.75):
    """Clouds of small leaves round the ends of the branches."""
    for c in tips:
        for _ in range(n):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, flat))).normalized() * rnd.uniform(.3, 1.0) * spread; d.z *= flat; at = Vector(c) + d; s = rnd.uniform(.7, 1.3) * size; u = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, .5))).normalized(); w = u.cross(d.normalized() + Vector((.01, .3, .2))).normalized()
            mesh([tuple(at - u * s), tuple(at + w * s * .7), tuple(at + u * s), tuple(at - w * s * .7)], [(0, 1, 2, 3)], rnd.choice(leaf))


def moonlight(high): lamps([(6, -9, high + 6)], (0, 0, high * .6), 2600, (.52, .58, 1), 5); lamps([(-5, -4, 2), (5, 4, 2)], (0, 0, high * .7), 90, (1, .62, .55), 3)


def fistik(rnd):
    """A stone pine: a long bare stem and a flat round crown, the shape on the hills of Istanbul."""
    bark = material("bark", (.32, .20, .15), .9, noise=.6, scale=3, stain=.3); leaf = [material("needle%d" % i, c, .8) for i, c in enumerate(((.05, .13, .07), (.08, .17, .07), (.035, .09, .06)))]
    p = [(0, 0, -.6), (.12, .05, 2.4), (-.05, .15, 4.8), (.2, .05, 7.0)]; tips = [(.2, 0, 9.6)]
    for i in range(3): rod(p[i], p[i + 1], (.27 - i * .05, .27 - (i + 1) * .05), bark, 7)
    for i in range(9): a = 2 * PI * i / 9 + rnd.uniform(-.25, .25); l = rnd.uniform(1.6, 3.3); q = (.2 + cos(a) * l, sin(a) * l, 9.3 - l * .22 + rnd.uniform(-.2, .2)); rod((.15, .05, rnd.uniform(6.2, 7)), q, (.09, .03), bark, 4); tips.append(q)
    leaves(rnd, tips, 78, 1.45, .27, leaf, .5); core = material('core', (.02, .045, .035), .95, noise=.6, scale=2); ball(.2, 0, 9.45, 2.4, 2.4, .55, m=core, n=9); moonlight(9)


def mese(rnd):
    """A broad old oak of the woods."""
    bark = material("bark", (.20, .17, .15), .9, noise=.6, scale=3, stain=.3); leaf = [material("leaf%d" % i, c, .8) for i, c in enumerate(((.07, .13, .05), (.11, .16, .05), (.05, .09, .06)))]
    p = [(0, 0, -.6), (.1, .1, 1.5), (-.1, .1, 3.2), (.1, 0, 5)]; tips = [(0, 0, 8.6), (.6, -.5, 7.4)]
    for i in range(3): rod(p[i], p[i + 1], (.34 - i * .06, .34 - (i + 1) * .06), bark, 7)
    for i in range(8): a = 2 * PI * i / 8 + rnd.uniform(-.3, .3); l = rnd.uniform(1.6, 2.7); q = (cos(a) * l, sin(a) * l, rnd.uniform(5.4, 7.8)); rod((0, 0, rnd.uniform(3.2, 4.8)), q, (.11, .03), bark, 4); tips.append(q)
    leaves(rnd, tips, 84, 1.7, .29, leaf, .85); core = material('core', (.02, .04, .025), .95, noise=.6, scale=2); ball(0, 0, 7.1, 2.0, 2.0, 1.5, m=core, n=9); moonlight(8)


def servi(rnd):
    """A cypress: tall, narrow and dark."""
    bark = material("bark", (.24, .17, .14), .9, noise=.6, scale=3); leaf = [material("needle%d" % i, c, .8) for i, c in enumerate(((.035, .10, .06), (.05, .13, .07), (.03, .07, .05)))]
    rod((0, 0, -.6), (0, 0, 9.5), (.2, .03), bark, 6); k = [(z, .95 * sin(PI * min(1, (z - .7) / 9.6) ** .62) + .1) for z in [1.3 + i * .62 for i in range(15)]]
    for z, r in k: leaves(rnd, [(r * .35 * cos(z * 7), r * .35 * sin(z * 7), z)], 40, r, .25, leaf, .9)
    core = material('core', (.015, .035, .025), .95, noise=.6, scale=2); ball(0, 0, 5.0, .5, .5, 4.2, m=core, n=8)
    moonlight(9)


def cali(rnd):
    """Bushes and ferns between the trees, and a stone."""
    leaf = [material("leaf%d" % i, c, .8) for i, c in enumerate(((.07, .14, .05), (.12, .17, .06), (.05, .10, .06)))]; stone = material("stone", (.24, .24, .26), .9, noise=.5, scale=2.5, stain=.3)
    leaves(rnd, [(-.7, .1, .45), (.1, .5, .55), (.7, -.2, .35), (-.1, -.5, .3)], 34, .62, .17, leaf, .7)
    ball(1.25, .5, .1, .42, .32, .28, m=stone, n=8); ball(1.0, .3, .05, .3, .3, .2, m=stone, n=7); moonlight(3)


def masa(rnd):
    """Two small tables, low stools and tea."""
    wood = material("wood", (.26, .12, .06), .6, noise=.3, scale=8); iron = material("iron", (.04, .04, .045), .5); tea = material("tea", (.55, .10, .02), .2, .25); glass = material("saucer", (.7, .7, .72), .3); red = material("seat", (.45, .05, .10), .7)
    for x in (-1.0, 1.05):
        ring([(.01, .62), (.33, .62), (.33, .655), (.01, .655)], wood, 14, x); rod((x, 0, 0), (x, 0, .62), .03, iron); ring([(.2, .015), (.02, .06)], iron, 8, x)
        for a in (.4, 2.5, 4.4):
            q = (x + .62 * cos(a), .62 * sin(a)); ring([(.01, .43), (.17, .43), (.17, .38), (.15, .38)], red, 10, *q)
            for k in range(3): b = 2 * PI * k / 3; rod((q[0] + .12 * cos(b), q[1] + .12 * sin(b), .38), (q[0] + .17 * cos(b), q[1] + .17 * sin(b), 0), .015, wood, 4)
        for a in (1, 3.6): g = (x + .16 * cos(a), .16 * sin(a)); ring([(.01, .66), (.055, .665)], glass, 8, *g); ring([(.022, .665), (.03, .69), (.021, .72), (.03, .755), (.01, .755)], tea, 8, *g)
    lamps([(0, 1.5, 2.6)], (0, 0, .4), 60, (1, .75, .48), 1); ground()


def simit(rnd):
    """The red cart that sells simit."""
    red = material("red", (.50, .02, .04), .4, noise=.1, scale=4); cream = material("cream", (.7, .62, .48), .5); bread = material("bread", (.42, .19, .05), .7, noise=.4, scale=30); warm = material("warm", (1, .80, .50), 1, .8); steel = material("steel", (.4, .4, .42), .3, metal=.8); black = material("black", (.03, .03, .035), .6)
    box(-.85, .85, -.42, .42, .5, 1.05, red, ""); box(-.8, .8, -.38, .38, 1.05, 1.1, steel, ""); box(-.8, .8, .33, .36, 1.1, 1.75, warm, "")
    for x in (-.8, .77):
        for y in (-.4, .37): box(x, x + .03, y, y + .03, 1.05, 1.8, steel, "")
    box(-.98, .98, -.6, .55, 1.8, 1.86, red, ""); box(-.98, .98, -.62, -.58, 1.7, 1.95, cream, ""); flat_text("SİMİT", (0, -.635, 1.83), .24, red); box(-.7, .7, .3, .33, 1.4, 1.43, steel, "")
    for i in range(6):
        for h in range(3 if i % 3 else 2): bpy.ops.mesh.primitive_torus_add(major_radius=.085, minor_radius=.026, major_segments=10, minor_segments=5, location=(-.62 + i * .25, -.12 + .16 * (h % 2), 1.13 + h * .045)); bpy.context.object.data.materials.append(bread)
    for x in (-.55, .55):
        for y in (-.44, .44): ring([(.01, -.03), (.24, -.03), (.24, .03), (.01, .03)], black, 14).data.transform(Matrix.Translation((x, y, .24)) @ Matrix.Rotation(PI / 2, 4, "X"))
    for x in (-.55, .55): box(x - .02, x + .02, -.4, .4, .22, .5, steel, "")
    rod((.85, -.3, .95), (1.25, -.3, 1.0), .02, steel); rod((.85, .3, .95), (1.25, .3, 1.0), .02, steel); rod((1.25, -.32, 1), (1.25, .32, 1), .025, black); lamps([(0, -1.6, 2.8)], (0, 0, .9), 60, (1, .75, .5), .8); ground()


def durak(rnd):
    """A bus stop, open towards -y."""
    steel = material("steel", (.10, .11, .13), .35, metal=.6); glass = material("pane", (.10, .13, .20), .1); ad = material("ad", (.95, .35, .62), 1, .9); white = material("white", (.95, .92, 1), 1, 1.1); seat = material("seat", (.32, .17, .09), .6, noise=.3, scale=6)
    for x in (-2, 0, 1.95): box(x, x + .06, .55, .61, 0, 2.5, steel, "")
    for a, b in ((-1.92, -.03), (.08, 1.93)): box(a, b, .57, .585, .3, 2.3, glass, "")
    box(-2.15, 2.15, -.75, .75, 2.5, 2.6, steel, ""); box(-1.9, 1.9, -.6, .6, 2.47, 2.5, white, ""); box(-1.7, .9, .2, .5, .45, .5, seat, ""); [box(x, x + .05, .3, .36, 0, .45, steel, "") for x in (-1.5, .7)]
    box(1.98, 2.12, -.65, .55, .25, 2.3, steel, ""); box(1.96, 2.14, -.57, .47, .4, 2.2, ad, "")
    for s in (-1, 1): e = 2.05 + s * .095; [mesh([(e, y0, z0), (e, y1, z0), (e, y1, z1), (e, y0, z1)], [(0, 1, 2, 3)], m) for y0, y1, z0, z1, m in ((-.45, .35, 1.7, 1.95, material("ink", (1, .95, .98), 1, 1)), (-.45, .1, 1.5, 1.6, material("ink", (1, .95, .98), 1, 1)), (-.2, .15, .65, 1.3, material("ink2", (.25, .08, .4), 1, .5)))]
    box(-2.15, 2.15, -.8, -.74, 2.42, 2.72, material("strip", (.05, .16, .45), .5, .25), ""); flat_text("DURAK", (0, -.81, 2.57), .26, white); lamps([(0, -3, 4)], (0, 0, 1), 110, (1, .7, .52), 1); ground()


def motor(rnd):
    """A parked delivery scooter, front towards +x."""
    paint = material("paint", (.40, .03, .10), .3); black = material("black", (.02, .02, .025), .5); steel = material("steel", (.45, .45, .48), .25, metal=.8); lens = material("lens", (.8, .8, .75), .2)
    for x in (-.62, .62): bpy.ops.mesh.primitive_torus_add(major_radius=.19, minor_radius=.055, major_segments=16, minor_segments=6, location=(x, 0, .245), rotation=(PI / 2, 0, 0)); bpy.context.object.data.materials.append(black); ring([(.01, -.02), (.14, -.02), (.14, .02), (.01, .02)], steel, 10).data.transform(Matrix.Translation((x, 0, .245)) @ Matrix.Rotation(PI / 2, 4, "X"))
    sculpt([(-.45, 0, .52, .42, .16, .19, 0, .12, 0), ((-.2, 0, .32), (.32, 0, .3), .1, .1), ((.36, 0, .34), (.5, 0, .92), .1, .1), (.44, 0, .66, .08, .21, .32, 0, .2, 0), (.62, 0, .46, .24, .075, .06)], paint, .035, 900); sculpt([(-.38, 0, .74, .36, .13, .055)], black, .035, 200); rod((.5, -.33, 1.0), (.5, .33, 1.0), .018, black); rod((.48, 0, .9), (.5, 0, 1.0), .03, steel); ball(.6, 0, .86, .05, .08, .08, m=lens, n=10); box(-.98, -.56, -.21, .21, .74, 1.14, paint, ""); box(-.985, -.98, -.12, .12, .88, 1.0, lens, "")
    for s in (-1, 1): rod((.5, s * .22, 1), (.46, s * .3, 1.2), .009, steel, 4); ball(.46, s * .31, 1.22, .015, .06, .04, m=black, n=8)
    rod((-.1, .1, .3), (-.05, .28, 0), .014, steel, 4); lamps([(1, -2.4, 3)], (0, 0, .5), 70, (1, .72, .5), .8); ground()


def cop(rnd):
    """A bin, bags beside it and an electricity box with posters."""
    green = material("green", (.07, .14, .12), .5, noise=.3, scale=6, stain=.4); black = material("bag", (.025, .025, .03), .35); grey = material("grey", (.24, .25, .26), .6, noise=.25, scale=5, stain=.4)
    box(-.55, .55, -.38, .38, .14, 1.05, green, ""); mesh([(-.6, -.42, 1.05), (.6, -.42, 1.05), (.6, .42, 1.18), (-.6, .42, 1.18), (-.6, -.42, 1.1), (.6, -.42, 1.1), (.6, .42, 1.25), (-.6, .42, 1.25)], [(0, 1, 5, 4), (4, 5, 6, 7), (1, 2, 6, 5), (3, 0, 4, 7), (2, 3, 7, 6)], green); [ring([(.01, -.03), (.08, -.03), (.08, .03), (.01, .03)], black, 8).data.transform(Matrix.Translation((x, y, .08)) @ Matrix.Rotation(PI / 2, 4, "X")) for x in (-.45, .45) for y in (-.3, .3)]
    for x, y, r in ((.85, -.1, .27), (1.15, .15, .23), (.95, .25, .2)): sculpt([(x, y, r * .8, r, r * .95, r * .85), ((x, y, r * 1.4), (x, y, r * 1.95), .06, .05)], black, .05, 150)
    box(1.75, 2.75, -.1, .35, 0, 1.35, grey, ""); box(1.7, 2.8, -.15, .4, 1.35, 1.42, grey, ""); box(2.24, 2.26, -.112, -.1, .1, 1.3, black, "")
    for x, z, w, h, c in ((1.82, .62, .32, .46, (.55, .5, .12)), (2.32, .5, .34, .5, (.5, .12, .3)), (2.36, 1.02, .26, .2, (.2, .35, .5)), (1.9, .2, .25, .34, (.55, .52, .5))): box(x, x + w, -.118, -.1, z, z + h, material("bill%d" % int(x * 100), c, .8), "")
    lamps([(1, -2.4, 3)], (.8, 0, .5), 90, (1, .72, .5), .8); ground()


def isik(rnd):
    """Traffic lights: two cars' heads on an arm over the road and one for people. The arm goes towards +y."""
    pole = material("pole", (.06, .06, .07), .5); red = material("red", (1, .05, .07), 1, 4); off = material("off", (.10, .02, .02), .3); amber = material("amber", (.09, .06, .02), .3); green = material("green", (.1, 1, .5), 1, 3)
    rod((0, 0, 0), (0, 0, 5.6), (.1, .07), pole, 10); rod((0, 0, 5.5), (0, 4.2, 5.9), (.06, .045), pole, 8)
    for y, z in ((4.1, 5.1), (.25, 3.0)):
        box(-.16, .10, y - .17, y + .17, z, z + .95, pole, "")
        for i, m in enumerate((green, amber, off)): o = ring([(.01, 0), (.115, 0)], m, 14); o.data.transform(Matrix.Translation((-.165, y, z + .18 + i * .3)) @ Matrix.Rotation(-PI / 2, 4, "Y")); box(-.3, -.16, y - .13, y + .13, z + .3 + i * .3, z + .315 + i * .3, pole, "")
    box(-.12, .12, -.28, -.1, 2.2, 2.75, pole, ""); box(-.08, .08, -.29, -.28, 2.52, 2.67, red, ""); box(-.09, .09, -.16, -.1, 1.0, 1.25, material("button", (.55, .42, .08), .5), ""); lamps([(-2, 3, 7)], (0, 0, 3), 160, (1, .72, .5), .8)


def metro(rnd):
    """The way down to the metro."""
    steel = material("steel", (.12, .13, .15), .35, metal=.6); wall = material("wall", (.30, .29, .30), .7, noise=.2, scale=3, stain=.2); red = material("red", (.85, .03, .07), 1, .9); white = material("white", (1, .97, .95), 1, 1.3); light = material("light", (.85, .92, 1), 1, 1.0); dark = material("dark", (.03, .03, .04), .8)
    for y in (-1.15, 1.05): box(-2.6, 2.6, y, y + .1, 0, .55, wall, ""); box(-2.6, 2.6, y + .02, y + .08, .55, 1.05, material("pane", (.12, .16, .24), .1), ""); box(-2.6, 2.6, y, y + .1, 1.05, 1.1, steel, "")
    box(2.5, 2.6, -1.1, 1.1, 0, 1.1, wall, ""); mesh([(-2.6, -1.05, .02), (2.5, -1.05, .02), (2.5, 1.05, .02), (-2.6, 1.05, .02)], [(0, 1, 2, 3)], dark)
    for i in range(9): x = -2.5 + i * .55; box(x, x + .3, -1.05, 1.05, .02, .05, material("step%d" % (i // 3), tuple(v * (1 - i * .09) for v in (.42, .44, .5)), .7, .22 * (1 - i / 10)), "")
    rod((-2.9, -1.1, 0), (-2.9, -1.1, 3.0), .06, steel, 8); box(-3.45, -2.35, -1.2, -1.0, 2.7, 3.8, red, ""); [flat_text("M", (-2.9, -1.1 + s * .115, 3.25), 1.0, white, 0 if s < 0 else PI) for s in (-1, 1)]; box(-2.6, 2.6, -1.15, 1.15, 2.6, 2.7, steel, ""); box(-2.4, 2.4, -.9, .9, 2.56, 2.6, light, ""); [box(x, x + .08, y, y + .08, 1.1, 2.6, steel, "") for x in (-2.55, 2.45) for y in (-1.14, 1.06)]; box(-2.68, -2.6, -1.1, 1.1, 2.35, 2.72, red, ""); lamps([(0, -4, 4)], (0, 0, 1), 140, (1, .72, .55), 1); ground()


def olta(rnd):
    """What stands at every rail by the water: rods, a bucket, a stool and a tea flask. The water is at -y."""
    cane = material("cane", (.50, .42, .55), .5); blue = material("bucket", (.08, .22, .42), .5); seat = material("seat", (.45, .10, .14), .7); steel = material("steel", (.4, .4, .43), .3, metal=.7); white = material("white", (.6, .6, .6), .7)
    for x, l in ((-.9, 4.2), (-.2, 3.7), (.6, 4.4)): rod((x, .45, .08), (x + .1, -l * .62, l * .85), (.022, .008), cane, 5); ring([(.01, -.03), (.05, -.03), (.05, .03), (.01, .03)], steel, 8, x + .02, .2)
    ring([(.13, 0), (.17, .32), (.18, .32), (.15, .28), (.01, .26)], blue, 12, 1.25, .35); ring([(.01, .42), (.18, .42), (.18, .38)], seat, 10, .15, .75); [rod((.15 + .13 * cos(a), .75 + .13 * sin(a), .38), (.15 + .17 * cos(a), .75 + .17 * sin(a), 0), .014, steel, 4) for a in (0, 2.1, 4.2)]; box(-1.6, -1.1, .3, .62, 0, .34, white, ""); box(-1.62, -1.08, .28, .64, .34, .39, blue, ""); lamps([(0, 2.4, 3)], (0, 0, .5), 80, (1, .72, .5), .8); ground()


def tezgah(rnd):
    """Fruit in crates in front of a shop."""
    wood = material("wood", (.36, .22, .11), .8, noise=.35, scale=8); fruits = [material("fruit%d" % i, c, .45) for i, c in enumerate(((.62, .03, .04), (.62, .50, .06), (.20, .42, .06), (.42, .03, .14), (.68, .60, .10)))]
    for r, (y, z) in enumerate(((-.25, .35), (.22, .62))):
        for i in range(4):
            x = -1.12 + i * .75; [box(*b, wood, "") for b in ((x - .34, x + .34, y - .22, y - .2, z, z + .16), (x - .34, x + .34, y + .2, y + .22, z, z + .16), (x - .34, x - .32, y - .22, y + .22, z, z + .16), (x + .32, x + .34, y - .22, y + .22, z, z + .16), (x - .33, x + .33, y - .2, y + .2, z, z + .03))]
            for a in range(6):
                for b in range(4): bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=.058, location=(x - .27 + a * .107 + rnd.uniform(-.012, .012), y - .15 + b * .1 + rnd.uniform(-.012, .012), z + .15 + rnd.uniform(0, .05))); bpy.context.object.data.materials.append(fruits[(i + r * 2) % 5])
    for x in (-1.5, 1.5): box(x - .03, x + .03, -.4, -.34, 0, .35, wood, ""); box(x - .03, x + .03, .38, .44, 0, .65, wood, "")
    box(-1.5, 1.5, -.45, -.05, .3, .35, wood, ""); box(-1.5, 1.5, .02, .44, .57, .62, wood, ""); lamps([(0, -1.2, 2.6)], (0, 0, .5), 75, (1, .85, .62), 1); ground()


# ---------- light, baking, writing ----------
def lamps(at, target, power, colour, size=1.5):
    for p in at: l = bpy.data.lights.new("a", "AREA"); l.shape = "DISK"; l.size = size; l.energy = power; l.color = colour; o = bpy.data.objects.new("a", l); bpy.context.collection.objects.link(o); o.location = p; aim = Vector(target) if target else Vector((p[0] * .82, p[1] * .82, p[2] + 14)); o.rotation_euler = (aim - Vector(p)).to_track_quat("-Z", "Y").to_euler()


def flood(far, high, power): lamps([(far * cos(a), far * sin(a), 3) for a in (.8, 2.3, 3.9, 5.5)], (0, 0, high), power, (1, .74, .52), 4)


def ground(): o = mesh([(-9, -9, -.005), (9, -9, -.005), (9, 9, -.005), (-9, 9, -.005)], [(0, 1, 2, 3)], material("street", (.10, .09, .12), .6)); o.name = "ground"


BIG = {"kule": (kule, 1024, 34), "cami": (cami, 2048, 20), "vapur": (vapur, 1024, 5), "saray": (saray, 2048, 9), "saat": (saat, 1024, 12), "tram": (tram, 1024, 2)}
SMALL = {f.__name__: (f, 0, h) for f, h in ((anit, 5), (kartal, 5), (boga, 4), (kedi, 4), (agac, 4), (fistik, 5), (mese, 5), (servi, 5), (cali, .5), (masa, .5), (simit, 1), (durak, 1.3), (motor, .6), (cop, .7), (isik, 3), (metro, 1.7), (olta, 1.4), (tezgah, .5), (pisi, .2))}
FAR = {"kule": 105, "cami": 72, "vapur": 58, "saray": 120, "saat": 50, "tram": 13, "anit": 20, "kartal": 18, "boga": 16, "kedi": 16, "agac": 15, "fistik": 19, "mese": 19, "servi": 19, "cali": 5, "isik": 11, "metro": 9, "durak": 8, "olta": 7, "pisi": 1.3}


def make(name, out, preview):
    bpy.ops.wm.read_factory_settings(use_empty=True); mats.clear(); font.__dict__.pop("sign", None); scene = bpy.context.scene; build, size, mid = (BIG | SMALL)[name]; build(random.Random(5))
    w = bpy.data.worlds.new("night"); scene.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.040, .034, .125, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 1.2; render_settings(scene, 32 if preview else 24 if size else 128)
    if preview:
        cam = bpy.data.cameras.new("c"); cam.lens = 40; cam.clip_end = 900; c = bpy.data.objects.new("c", cam); scene.collection.objects.link(c); f = FAR.get(name, 5); c.location = (-f * .55, -f * .85, mid * 1.1 + f * .12); c.rotation_euler = (Vector((0, 0, mid)) - c.location).to_track_quat("-Z", "Y").to_euler(); scene.camera = c
        scene.render.resolution_x, scene.render.resolution_y = 480, 480; scene.render.filepath = str(out / f"{name}.png"); bpy.ops.render.render(write_still=True); return
    parts = [o for o in scene.objects if o.type == "MESH" and o.name != "ground"]; bpy.ops.object.select_all(action="DESELECT")
    for o in parts: o.select_set(True)
    ob = parts[0]; bpy.context.view_layer.objects.active = ob; bpy.ops.object.join(); ob.name = name; me = ob.data; bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode="OBJECT"); final = bpy.data.materials.new(name); final.use_nodes = True
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    if size:
        me.uv_layers.new(name="uv"); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(margin=.0012, rotate=True, scale=True); bpy.ops.object.mode_set(mode="OBJECT"); img = bpy.data.images.new(name, size, size, float_buffer=False)
        for s in ob.material_slots: t = s.material.node_tree; n = t.nodes.new("ShaderNodeTexImage"); n.image = img; t.nodes.active = n; [setattr(q, "select", q == n) for q in t.nodes]
        scene.render.bake.margin = 3; bpy.ops.object.bake(type="COMBINED"); t = final.node_tree; n = t.nodes.new("ShaderNodeTexImage"); n.image = img; t.links.new(n.outputs[0], t.nodes["Principled BSDF"].inputs["Base Color"])
    else:
        while me.color_attributes: me.color_attributes.remove(me.color_attributes[0])
        me.color_attributes.new("light", "FLOAT_COLOR", "CORNER"); me.color_attributes.active_color_index = 0; bpy.ops.object.bake(type="COMBINED", target="VERTEX_COLORS")
        for d in me.color_attributes[0].data: r, g, b, _ = d.color; k = max(1, r, g, b); d.color = (r / k, g / k, b / k, 1)
    me.materials.clear(); me.materials.append(final)
    for p in me.polygons: p.material_index = 0
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.ops.export_scene.gltf(filepath=str(out / f"{name}.glb"), use_selection=True, export_normals=False, export_texcoords=bool(size), export_vertex_color="NONE" if size else "ACTIVE", export_image_format="NONE", export_yup=True)
    if size: img.file_format = "WEBP"; img.save(filepath=str(out / f"{name}.webp"), quality=80)
    print(name, len(me.polygons), "triangles", sum((out / f"{name}.{e}").stat().st_size for e in ("glb", "webp") if (out / f"{name}.{e}").exists()) // 1024, "KB", flush=True)


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]; out = Path(args[0]); out.mkdir(parents=True, exist_ok=True); font.path = Path(args[1])
    for name in args[2:] or BIG | SMALL: make(name, out, "--preview" in sys.argv)
