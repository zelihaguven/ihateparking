"""Istanbul apartment blocks for the game, modelled and lit in Blender.

    python buildings.py OUT [--preview] [names...]

Needs Blender as a module (pip install bpy). Every block is 9 m wide and 9 m deep, front towards -y, and gets its
night light baked into one texture, so the game draws it without any lamp.
"""
import math, random, sys
from pathlib import Path
import bpy
from mathutils import Vector

W, D, SHOP, FLOOR = 9.0, 9.0, 4.0, 3.3
FONT = Path(__file__).resolve().parents[2] / "game/fonts"
# wall colour, trim, floors, window columns, style, shop name, sign colour, seed
TYPES = {
    "cumba": dict(wall=(.40, .13, .12), trim=(.62, .56, .50), floors=4, cols=4, style="cumba", shop="KAHVE", neon=(1, .16, .42), seed=3),
    "levanten": dict(wall=(.50, .46, .38), trim=(.66, .62, .55), floors=5, cols=3, style="balcony", shop="KİTAP", neon=(.25, .75, 1), seed=7),
    "neoklasik": dict(wall=(.36, .40, .42), trim=(.60, .60, .58), floors=5, cols=4, style="arched", shop="ECZANE", neon=(.2, 1, .55), seed=12),
    "beton": dict(wall=(.42, .37, .36), trim=(.30, .27, .28), floors=6, cols=3, style="modern", shop="MARKET", neon=(1, .85, .6), seed=21),
    "sari": dict(wall=(.55, .38, .20), trim=(.66, .58, .46), floors=4, cols=3, style="balcony", shop="DÖNER", neon=(1, .2, .3), seed=33),
    "tas": dict(wall=(.33, .30, .30), trim=(.48, .45, .43), floors=5, cols=3, style="cumba", shop="OTEL", neon=(.72, .35, 1), seed=41),
    "tugla": dict(wall=(.33, .13, .085), trim=(.47, .42, .36), floors=4, cols=3, style="arched", shop="PLAK", neon=(1, .55, .3), seed=52, pattern="brick"),
    "ahsap": dict(wall=(.60, .57, .52), trim=(.17, .11, .08), floors=3, cols=4, style="cumba", shop="LOKUM", neon=(1, .3, .5), seed=65, pattern="boards"),
    "apartman": dict(wall=(.42, .50, .47), trim=(.60, .58, .54), floors=6, cols=3, style="modern", shop="BERBER", neon=(.3, .8, 1), seed=74, pattern="tiles"),
    "cam": dict(wall=(.10, .12, .16), trim=(.22, .24, .28), floors=10, cols=6, style="glass", shop="MARKET", neon=(.45, .75, 1), seed=88),
}
mats = {}


def material(name, colour, rough=.8, emit=0., metal=0., noise=0., scale=3., bump=0., stain=0., pattern=None):
    key = (name, colour, emit)
    if key in mats:
        return mats[key]
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*colour, 1); b.inputs["Emission Strength"].default_value = emit
    if noise or bump or stain:
        co = t.nodes.new("ShaderNodeTexCoord"); n = t.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = 9; t.links.new(co.outputs["Object"], n.inputs["Vector"])
        streak = t.nodes.new("ShaderNodeTexNoise"); streak.inputs["Detail"].default_value = 6; mp = t.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.3, 1.3, .16); t.links.new(co.outputs["Object"], mp.inputs["Vector"]); t.links.new(mp.outputs[0], streak.inputs["Vector"])
        def shade(src, lo, amount, colour_in):
            r = t.nodes.new("ShaderNodeMapRange"); r.inputs["From Min"].default_value = .35; r.inputs["From Max"].default_value = .65; r.inputs["To Min"].default_value = 1 - amount; r.inputs["To Max"].default_value = lo; t.links.new(src, r.inputs["Value"])
            mix = t.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = 1
            if isinstance(colour_in, tuple): mix.inputs["A"].default_value = (*colour_in, 1)
            else: t.links.new(colour_in, mix.inputs["A"])
            t.links.new(r.outputs[0], mix.inputs["B"]); return mix.outputs["Result"]
        c = shade(n.outputs["Fac"], 1.12, noise, colour)
        if stain: c = shade(streak.outputs["Fac"], 1.05, stain, c)
        if pattern:
            wide, high, gap, dark = {"brick": (.42, .13, .012, .45), "boards": (6, .17, .012, .35), "tiles": (.30, .15, .006, .75), "blocks": (.95, .42, .018, .62)}[pattern]
            k = t.nodes.new("ShaderNodeTexBrick"); k.inputs["Scale"].default_value = 1; k.inputs["Brick Width"].default_value = wide; k.inputs["Row Height"].default_value = high; k.inputs["Mortar Size"].default_value = gap; k.inputs["Color1"].default_value = (1, 1, 1, 1); k.inputs["Color2"].default_value = (.78, .74, .72, 1); k.inputs["Mortar"].default_value = (dark,) * 3 + (1,)
            flat = t.nodes.new("ShaderNodeSeparateXYZ"); t.links.new(co.outputs["Object"], flat.inputs[0]); add = t.nodes.new("ShaderNodeMath"); t.links.new(flat.outputs[0], add.inputs[0]); t.links.new(flat.outputs[1], add.inputs[1]); uv = t.nodes.new("ShaderNodeCombineXYZ"); t.links.new(add.outputs[0], uv.inputs[0]); t.links.new(flat.outputs[2], uv.inputs[1]); t.links.new(uv.outputs[0], k.inputs["Vector"])
            mix = t.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = 1; t.links.new(c, mix.inputs["A"]); t.links.new(k.outputs["Color"], mix.inputs["B"]); c = mix.outputs["Result"]
        t.links.new(c, b.inputs["Base Color"])
        if bump:
            k = t.nodes.new("ShaderNodeBump"); k.inputs["Strength"].default_value = bump; k.inputs["Distance"].default_value = .02; t.links.new(n.outputs["Fac"], k.inputs["Height"]); t.links.new(k.outputs[0], b.inputs["Normal"])
    mats[key] = m
    return m


def box(x0, x1, y0, y1, z0, z1, m, skip=""):
    """A box as separate faces; skip leaves out sides nobody sees (b)ack, (t)op, (u)nder, (l)eft, (r)ight."""
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = {"f": (0, 1, 5, 4), "r": (1, 2, 6, 5), "b": (2, 3, 7, 6), "l": (3, 0, 4, 7), "t": (4, 5, 6, 7), "u": (3, 2, 1, 0)}
    return mesh(v, [q for k, q in f.items() if k not in skip], m)


def mesh(v, f, m):
    me = bpy.data.meshes.new("p"); me.from_pydata(v, [], f); me.materials.append(m); o = bpy.data.objects.new("p", me); bpy.context.collection.objects.link(o); return o


def arch(x, w, y0, y1, z, r, m, n=10):
    """Half-round moulding above a window."""
    v, f = [], []
    for i in range(n + 1):
        a = math.pi * i / n
        for q in (w / 2, w / 2 + r):
            v += [(x + q * math.cos(a), y0, z + q * .62 * math.sin(a)), (x + q * math.cos(a), y1, z + q * .62 * math.sin(a))]
        if i: k = 4 * i; f += [(k - 4, k - 2, k + 2, k), (k - 2, k - 1, k + 3, k + 2), (k - 3, k - 4, k, k + 1)]
    return mesh(v, f, m)


def text(s, x, y, z, size, m, depth=.05, fit=None):
    c = bpy.data.curves.new("t", "FONT"); c.body = s; c.size = size; c.extrude = depth; c.align_x = "CENTER"; c.align_y = "CENTER"; c.resolution_u = 2
    c.font = font(); o = bpy.data.objects.new("t", c); bpy.context.collection.objects.link(o); o.rotation_euler = (math.pi / 2, 0, 0); o.location = (x, y, z)
    bpy.context.view_layer.update()
    if fit and o.dimensions.x > fit: o.scale = (fit / o.dimensions.x,) * 3
    bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); mw = o.matrix_world.copy(); bpy.data.objects.remove(o)
    me.transform(mw); me.materials.clear(); me.materials.append(m); o = bpy.data.objects.new("t", me); bpy.context.collection.objects.link(o)
    for p in me.polygons: p.material_index = 0
    return o


def font():
    if "sign" not in font.__dict__: font.sign = bpy.data.fonts.load(str(font.path))
    return font.sign


text.on = False


def window(x, z, w, h, y, rnd, trim, style, depth=.22):
    """A recessed window: reveal, frame, mullion, glass with a room behind it or the dark."""
    frame = material("frame", (.55, .53, .50) if rnd.random() < .7 else (.20, .13, .10), .5)
    on = rnd.random() < .42; y1 = y + depth
    if on:
        tone = rnd.choice([(1, .62, .28), (1, .70, .38), (.95, .78, .55), (1, .50, .42), (.55, .62, 1)]); power = rnd.uniform(.5, 1.5)
        box(x - w / 2, x + w / 2, y1, y1 + .01, z, z + h, material("room%d" % rnd.randrange(3), tone, 1, power), "btulr")
        if rnd.random() < .75: # curtains
            c = material("curtain", tuple(v * .75 for v in tone), 1, power * .33); k = rnd.uniform(.16, .34) * w
            box(x - w / 2, x - w / 2 + k, y1 - .03, y1, z, z + h, c, "btul"); box(x + w / 2 - k, x + w / 2, y1 - .03, y1, z, z + h, c, "btur")
        if rnd.random() < .5: box(x - w * .08, x + w * .08, y1 - .035, y1 - .01, z + h * .72, z + h * .86, material("lampshade", (1, .85, .6), 1, 7), "b")
    else:
        box(x - w / 2, x + w / 2, y1, y1 + .01, z, z + h, material("glass", (.012, .014, .03), .08), "btulr")
        if rnd.random() < .3: box(x - w / 2, x + w / 2, y1 - .05, y1 - .02, z + h * rnd.uniform(.3, .7), z + h, material("shutter", (.38, .36, .34), .7), "b")
    t = .06
    for a, b, c, d in ((x - w / 2, x - w / 2 + t, z, z + h), (x + w / 2 - t, x + w / 2, z, z + h), (x - w / 2, x + w / 2, z, z + t), (x - w / 2, x + w / 2, z + h - t, z + h), (x - .025, x + .025, z, z + h), (x - w / 2, x + w / 2, z + h * .7, z + h * .7 + .045)):
        box(a, b, y1 - .08, y1 - .02, c, d, frame, "b")
    s = .13 # trim round it, a sill, sometimes a hood
    if style != "modern":
        box(x - w / 2 - s, x - w / 2, y - .05, y + .02, z, z + h, trim, "b"); box(x + w / 2, x + w / 2 + s, y - .05, y + .02, z, z + h, trim, "b")
        if style == "arched": arch(x, w, y - .06, y + .02, z + h, s, trim); mesh([(x + w / 2 * math.cos(math.pi * i / 10), y - .01, z + h + w / 2 * .62 * math.sin(math.pi * i / 10)) for i in range(11)], [tuple(range(11))], trim)
        else: box(x - w / 2 - s, x + w / 2 + s, y - .07, y + .02, z + h, z + h + s, trim, "b"); box(x - w / 2 - s - .06, x + w / 2 + s + .06, y - .17, y + .02, z + h + s, z + h + s + .07, trim, "b")
    box(x - w / 2 - s - .04, x + w / 2 + s + .04, y - .14, y + .02, z - .1, z, trim, "b")


def wall_with_holes(holes, x0, x1, z0, z1, y, m, depth=.22):
    """The front wall as a grid of quads with rectangular holes, and the reveals inside the holes."""
    xs = sorted({x0, x1, *[h[0] for h in holes], *[h[1] for h in holes]}); zs = sorted({z0, z1, *[h[2] for h in holes], *[h[3] for h in holes]}); v, f = [], []
    def quad(*p): v.extend(p); f.append(tuple(range(len(v) - 4, len(v))))
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(zs, zs[1:]):
            if not any(h[0] <= a and b <= h[1] and h[2] <= c and d <= h[3] for h in holes): quad((a, y, c), (b, y, c), (b, y, d), (a, y, d))
    for a, b, c, d in holes:
        q = y + depth; quad((a, y, c), (a, y, d), (a, q, d), (a, q, c)); quad((b, y, c), (b, q, c), (b, q, d), (b, y, d)); quad((a, y, d), (b, y, d), (b, q, d), (a, q, d)); quad((a, y, c), (a, q, c), (b, q, c), (b, y, c))
    return mesh(v, f, m)


def railing(x0, x1, y0, y1, z, iron):
    """Wrought-iron: a hand rail and bars, thin but real."""
    for z1 in (z + .08, z + .95): box(x0, x1, y0, y0 + .035, z1, z1 + .04, iron, "b"); box(x0, x0 + .035, y0, y1, z1, z1 + .04, iron, "b"); box(x1 - .035, x1, y0, y1, z1, z1 + .04, iron, "b")
    n = int((x1 - x0) / .17)
    for i in range(n + 1): x = x0 + (x1 - x0 - .02) * i / n; box(x, x + .02, y0 + .01, y0 + .03, z + .08, z + .97, iron, "btu")
    for x in (x0, x1 - .02):
        for i in range(1, 5): y = y0 + (y1 - y0) * i / 5; box(x, x + .02, y, y + .02, z + .08, z + .97, iron, "tu")


def building(name):
    k = TYPES[name]; rnd = random.Random(k["seed"]); modern = k["style"] == "modern"
    wall = material("wall", k["wall"], .9, noise=.30, scale=2.4, bump=.25, stain=.24, pattern=k.get("pattern")); trim = material("trim", k["trim"], .8, noise=.22, scale=5, bump=.15, stain=.16)
    iron = material("iron", (.02, .02, .025), .45, metal=.6); dark = material("dark", (.03, .03, .04), .6); top = SHOP + k["floors"] * FLOOR
    side = material("side", tuple(v * .72 for v in k["wall"]), .95, noise=.35, scale=1.4, stain=.5)
    if k["style"] == "glass": return office(k, rnd, trim, wall, side, dark, iron)
    # upper floors
    ww, wh = (1.75, 1.55) if modern else (1.05, 1.95); holes, wins = [], []; bay = k["style"] == "cumba"; mid = 1.15 if k["cols"] == 4 else 1.35
    cols = [W * (i + .5) / k["cols"] - W / 2 for i in range(k["cols"])]
    for f in range(k["floors"]):
        z = SHOP + f * FLOOR + (.95 if modern else .72)
        for i, x in enumerate(cols):
            if bay and abs(x) < 1.6 and f < k["floors"] - 1: continue
            holes.append((x - ww / 2, x + ww / 2, z, z + wh)); wins.append((x, z))
    wall_with_holes(holes, -W / 2, W / 2, SHOP, top, 0, wall)
    for x, z in wins: window(x, z, ww, wh, 0, rnd, trim, k["style"])
    mesh([(-W / 2, 0, 0), (-W / 2, D, 0), (-W / 2, D, top + .9), (-W / 2, 0, top + .9), (W / 2, 0, 0), (W / 2, D, 0), (W / 2, D, top + .9), (W / 2, 0, top + .9)], [(1, 0, 3, 2), (4, 5, 6, 7), (5, 1, 2, 6)], side)
    mesh([(-W / 2, 0, top + .5), (W / 2, 0, top + .5), (W / 2, D, top + .5), (-W / 2, D, top + .5)], [(0, 1, 2, 3)], dark)
    for x in (-W / 2, W / 2): # small windows in the side walls, seen at every corner
        for f in range(k["floors"]):
            for y in (3.1, 6.2):
                if rnd.random() < .3: continue
                z = SHOP + f * FLOOR + 1; e = .02 if x > 0 else -.02; lit = rnd.random() < .4; box(min(x, x + e), max(x, x + e), y - .5, y + .5, z, z + 1.3, material("sideroom", (1, .66, .36), 1, .8) if lit else material("glass", (.012, .014, .03), .08), "")
                for a, b, c, d in ((y - .58, y - .5, z - .08, z + 1.38), (y + .5, y + .58, z - .08, z + 1.38), (y - .5, y + .5, z + 1.3, z + 1.38), (y - .5, y + .5, z - .08, z)): box(min(x, x + 2 * e), max(x, x + 2 * e), a, b, c, d, trim, "")
    if bay: # the cumba: a closed bay hanging over the pavement on brackets
        z0, z1, bx, by = SHOP + .25, SHOP + (k["floors"] - 1) * FLOOR - .1, 1.75, -.95; hs, ws = [], []
        for f in range(k["floors"] - 1):
            z = SHOP + f * FLOOR + .72
            for x in (-.82, .82): hs.append((x - .5, x + .5, z, z + wh)); ws.append((x, z))
        wood = material("wood", tuple(v * .62 + .03 for v in k["wall"]), .7, noise=.3, scale=6, stain=.3)
        wall_with_holes(hs, -bx, bx, z0, z1, by, wood, .12)
        for x, z in ws: window(x, z, 1.0, wh, by, rnd, trim, "bay", .12)
        mesh([(-bx, by, z0), (-bx, 0, z0), (-bx, 0, z1), (-bx, by, z1), (bx, by, z0), (bx, 0, z0), (bx, 0, z1), (bx, by, z1)], [(1, 0, 3, 2), (4, 5, 6, 7), (0, 1, 5, 4), (7, 6, 2, 3)], wood)
        for f in range(k["floors"]): z = min(z1, z0 + f * FLOOR); box(-bx - .08, bx + .08, by - .08, 0, z - .06, z + .1, trim, "b")
        for x in (-1.5, -.5, .5, 1.5): mesh([(x - .1, 0, z0 - .75), (x + .1, 0, z0 - .75), (x + .1, 0, z0), (x - .1, 0, z0), (x - .1, by + .1, z0), (x + .1, by + .1, z0)], [(0, 1, 5, 4), (0, 4, 3), (1, 2, 5)], trim)
    if k["style"] in ("balcony", "arched", "modern"):
        for f in range(k["floors"]):
            z = SHOP + f * FLOOR + .05
            if modern and f % 1 == 0: a, b, deep = -W / 2 + .3, -W / 2 + 5.7 if f % 2 else W / 2 - .3, 1.0
            elif f % 2 == 0: a, b, deep = (-1.0, 1.0, .75) if k["cols"] == 3 else (-2.3, 2.3, .7)
            else: continue
            box(a, b, -deep, 0, z - .16, z, trim, "b")
            if modern and f % 2: box(a, b, -deep, -deep + .08, z, z + .95, wall, "")
            else: railing(a + .03, b - .03, -deep + .03, 0, z, iron)
            if rnd.random() < .6: # flower pots
                for i in range(3): x = rnd.uniform(a + .3, b - .3); box(x, x + .26, -deep + .1, -deep + .32, z, z + .24, material("pot", (.32, .12, .08), .9), "u"); box(x - .06, x + .32, -deep + .04, -deep + .38, z + .24, z + rnd.uniform(.42, .7), material("leaf", (.03, .10, .04), .9, noise=.5, scale=20), "u")
    # cornices
    for z in ([SHOP] if modern else [SHOP, top - .02]): box(-W / 2, W / 2, -.28, 0, z - .02, z + .16, trim, "b"); box(-W / 2, W / 2, -.16, 0, z - .16, z - .02, trim, "b")
    box(-W / 2, W / 2, -.42 if not modern else -.08, .25, top + .14, top + .34, trim, ""); box(-W / 2, W / 2, 0, .25, top + .34, top + .95, wall, "u")
    if not modern:
        for i in range(18): x = -W / 2 + .25 + i * .5; box(x - .07, x + .07, -.34, 0, top - .1, top + .14, trim, "bt")
        for x in (-W / 2, W / 2 - .28): box(x, x + .28, -.06, 0, SHOP + .16, top - .16, trim, "b")
    # the things people hang on walls
    metal = material("metal", (.42, .43, .45), .5, metal=.3)
    for f in range(k["floors"]):
        if rnd.random() < .65: x = rnd.choice([-W / 2 + .62, W / 2 - .62]) if not modern else W / 2 - .7; z = SHOP + f * FLOOR + 1.9; box(x - .4, x + .4, -.34, 0, z, z + .55, metal, "b"); box(x - .2, x + .25, -.345, -.33, z + .07, z + .48, dark, "b")
    for x in (-W / 2 + .1,): box(x, x + .1, -.12, 0, .1, top, material("pipe", (.25, .24, .24), .6), "btu")
    if name == "apartman": # dishes and washing
        for f in range(1, k["floors"]):
            z = SHOP + f * FLOOR + 1.35; x = rnd.uniform(-3.6, -1)
            if f % 2: mesh([(x, -1.25, z)] + [(x + .38 * math.cos(math.pi * i / 6), -1.38, z + .38 * math.sin(math.pi * i / 6)) for i in range(12)], [(0, i % 12 + 1, (i + 1) % 12 + 1) for i in range(12)], metal); box(x - .02, x + .02, -1.3, -1.0, z - .3, z - .26, iron)
            elif rnd.random() < .8:
                box(-3.4, 1, -1.12, -1.10, z - .32, z - .30, iron, ""); x = -3.2
                while x < .6: w = rnd.uniform(.3, .6); box(x, x + w, -1.12, -1.10, z - .3 - rnd.uniform(.5, .9), z - .3, material("cloth%d" % rnd.randrange(5), rnd.choice([(.6, .6, .65), (.5, .15, .25), (.2, .3, .5), (.6, .5, .35), (.65, .35, .5)]), .9), ""); x += w + rnd.uniform(.05, .3)
    # roof
    box(-2.2, -.4, 3, 5, top + .5, top + 2.4, side, "u"); tank = material("tank", (.35, .37, .42), .4, metal=.4); box(1.4, 2.8, 2.2, 3.4, top + 1.1, top + 2, tank, ""); box(.6, 1.3, 1.6, 1.65, top + .9, top + 1.6, metal, "")
    # shop
    shop(k, rnd, trim, wall, dark, iron)
    return top


def office(k, rnd, trim, wall, side, dark, iron):
    """A glass office block: some floors are still working."""
    top = SHOP + k["floors"] * 3.5; steel = material("steel", (.16, .17, .20), .3, metal=.8); glass = material("tower glass", (.02, .03, .06), .04); cool = [(.80, .90, 1), (1, .86, .66), (.72, .84, 1)]; n = 6; w = W / n
    for f in range(k["floors"]):
        z = SHOP + f * 3.5; busy = rnd.random() < .5; tone = rnd.choice(cool); box(-W / 2, W / 2, -.02, .3, z, z + .75, material("spandrel", (.05, .06, .09), .12), "b")
        for i in range(n):
            x = -W / 2 + i * w
            if not (busy and rnd.random() < .85 or rnd.random() < .12): box(x, x + w, .06, .1, z + .75, z + 3.5, glass, "btulr"); continue
            box(x, x + w, 2.2, 2.22, z + .75, z + 3.5, material("office%d" % cool.index(tone), tone, 1, .34), "btulr"); mesh([(x, .1, z + 3.42), (x + w, .1, z + 3.42), (x + w, 2.2, z + 3.42), (x, 2.2, z + 3.42)], [(0, 3, 2, 1)], material("ceiling", (.6, .6, .6), .9)); mesh([(x, .1, z + .76), (x + w, .1, z + .76), (x + w, 2.2, z + .76), (x, 2.2, z + .76)], [(0, 1, 2, 3)], dark)
            for a in (x, x + w): mesh([(a, .1, z + .76), (a, 2.2, z + .76), (a, 2.2, z + 3.42), (a, .1, z + 3.42)], [(0, 1, 2, 3)], material("partition", (.4, .4, .42), .9))
            for y in (.5, 1.4): box(x + .25, x + w - .25, y, y + .14, z + 3.36, z + 3.4, material("tube%d" % cool.index(tone), tone, 1, 5), "")
            if rnd.random() < .6: box(x + .2, x + w - .3, 1.0, 1.5, z + .76, z + 1.5, dark, "b"); box(x + .4, x + .95, 1.1, 1.15, z + 1.55, z + 1.9, material("screen", (.4, .6, 1), 1, .9), "")
            if rnd.random() < .35: box(x + .04, x + w - .04, .16, .18, z + rnd.uniform(1.8, 2.8), z + 3.42, material("blind", (.5, .5, .5), .9), "")
        for q in (z + .75, z + 2.7): box(-W / 2, W / 2, -.06, .04, q, q + .06, steel, "b")
    for i in range(n + 1): x = -W / 2 + i * (W - .08) / n; box(x, x + .08, -.16, .04, SHOP, top + .8, steel, "b")
    box(-W / 2, W / 2, -.3, .1, SHOP - .05, SHOP + .2, steel, "b"); box(-W / 2, W / 2, -.1, .3, top, top + .9, wall, "u")
    mesh([(-W / 2, .1, 0), (-W / 2, D, 0), (-W / 2, D, top + .9), (-W / 2, .1, top + .9), (W / 2, .1, 0), (W / 2, D, 0), (W / 2, D, top + .9), (W / 2, .1, top + .9)], [(1, 0, 3, 2), (4, 5, 6, 7), (5, 1, 2, 6)], side); mesh([(-W / 2, 0, top + .5), (W / 2, 0, top + .5), (W / 2, D, top + .5), (-W / 2, D, top + .5)], [(0, 1, 2, 3)], dark)
    for x in (-W / 2, W / 2):
        for f in range(k["floors"]): e = .02 if x > 0 else -.02; z = SHOP + f * 3.5 + .9; box(min(x, x + e), max(x, x + e), 1, D - 1, z, z + 1.7, material("sidelit", (.75, .86, 1), 1, .45) if rnd.random() < .3 else glass, "")
    box(-2, 1.5, 3, 6, top + .5, top + 2.6, side, "u"); box(2.9, 2.96, 3, 3.06, top + .5, top + 5, steel, ""); box(2.84, 3.02, 2.94, 3.12, top + 5, top + 5.18, material("beacon", (1, .05, .08), 1, 8), "")
    shop(k, rnd, trim, wall, dark, iron); return top


def shop(k, rnd, trim, wall, dark, iron):
    neon = k["neon"]; z1 = 2.75; stone = material("stone", (.20, .19, .20), .7, noise=.3, scale=6, bump=.2, stain=.3)
    door = -W / 2 + 1.2 # the way up to the flats
    piers = [-W / 2, -W / 2 + .35, door + .75, door + 1.15, W / 2 - .4, W / 2]
    for a, b, hidden in ((piers[0], piers[1], "btl"), (piers[2], piers[3], "bt"), (piers[4], piers[5], "btr")): box(a, b, -.06, .5, 0, SHOP - .16, stone, hidden)
    box(piers[1], piers[2], -.02, .3, 2.5, SHOP - .16, stone, "bt"); box(piers[1], piers[2], .3, .34, 0, 2.5, material("door", (.10, .05, .04), .45, noise=.3, scale=8), "b"); box(door - .55, door + .5, .28, .3, 1.7, 2.35, material("doorlight", (1, .60, .30), 1, .8), "b")
    x0, x1 = piers[3], piers[4]
    # the lit inside, with shelves and goods, behind glass
    glow = (1, .80, .56) if neon[0] > .6 else (.82, .92, 1); box(x0, x1, 1.6, 1.62, .3, z1, material("back", glow, 1, .75), "btulr"); mesh([(x0, .1, z1), (x1, .1, z1), (x1, 1.6, z1), (x0, 1.6, z1), (x0, .1, .3), (x1, .1, .3), (x1, 1.6, .3), (x0, 1.6, .3)], [(0, 3, 2, 1), (4, 5, 6, 7), (0, 4, 7, 3), (1, 2, 6, 5)], material("inside", (.55, .48, .42), .8))
    goods = [(.7, .12, .10), (.8, .55, .15), (.15, .35, .6), (.75, .7, .6), (.2, .45, .2), (.6, .2, .45)]
    if k["seed"] in (7, 52, 41): # a café: panelled wall, counter, small tables, hanging lamps
        panel = material("panel", (.20, .10, .06), .6, noise=.3, scale=8); box(x0, x1, 1.56, 1.6, .3, 1.5, panel, "b"); box(x0 + 2.2, x1 - .3, 1.2, 1.5, .3, 1.35, panel, "b"); box(x0 + 2.1, x1 - .2, 1.15, 1.55, 1.35, 1.41, material("marble", (.7, .68, .66), .2), ""); box(x1 - 1.5, x1 - .8, 1.25, 1.5, 1.41, 1.95, material("machine", (.6, .6, .62), .2, metal=.9), "")
        for x in (x0 + .7, x0 + 1.9, x0 + 3.3, x1 - .8):
            box(x - .32, x + .32, .4, .95, .98, 1.02, material("marble", (.7, .68, .66), .2), ""); box(x - .04, x + .04, .64, .72, .3, .98, iron, "")
            for q in (x - .62, x + .44): box(q, q + .2, .5, .85, .3, .76, panel, "u"); box(q if q < x else q + .16, q + .04 if q < x else q + .2, .5, .85, .76, 1.2, panel, "u")
        for x in (x0 + .7, x0 + 1.9, x0 + 3.3, x1 - .8): box(x - .01, x + .01, .67, .69, 2.2, z1, iron, ""); box(x - .12, x + .12, .56, .8, 2.02, 2.2, material("bulb", (1, .72, .42), 1, 6), "")
        for i in range(5): x = x0 + 2.4 + i * .6; box(x, x + .4, 1.54, 1.56, 1.75, 2.3, material("poster%d" % (i % 3), goods[i], .7, .12), "b")
    for r in range(0 if k["seed"] in (7, 52, 41) else 4):
        z = .75 + r * .5; box(x0, x1, 1.25, 1.6, z - .04, z, material("shelf", (.25, .16, .10), .7), "b"); x = x0 + .1
        while x < x1 - .3: w = rnd.uniform(.12, .32); box(x, x + w, 1.3, 1.5, z, z + rnd.uniform(.16, .4), material("good%d" % rnd.randrange(6), rnd.choice(goods), .6, .10), "bu"); x += w + rnd.uniform(.02, .12)
    for x in (x0 + 1.2, (x0 + x1) / 2 + .2, x1 - 1.0): box(x - .13, x + .13, .7, .96, z1 - .5, z1 - .3, material("bulb", (1, .84, .6), 1, 11), "")
    box(x0, x1, -.02, .12, 0, .32, stone, "b"); alu = material("alu", (.06, .06, .07), .35, metal=.7)
    n = 3
    for i in range(n + 1): x = x0 + (x1 - x0 - .07) * i / n; box(x, x + .07, .02, .1, .32, z1, alu, "b")
    box(x0, x1, .02, .1, z1 - .08, z1, alu, "b"); box(x0, x1, .02, .1, 2.15, 2.2, alu, "b")
    # sign: a dark board; the game writes the name on it, so neighbours of the same type are different shops
    box(x0 - .1, x1 + .1, -.22, .1, z1, SHOP - .2, material("board", tuple(.05 + c * .05 for c in neon), .5), "b")
    if text.on: text(k["shop"], (x0 + x1) / 2, -.27, (z1 + SHOP - .2) / 2, 1.0, material("letters", tuple(.25 + .75 * c for c in neon), 1, 1.9), .035, x1 - x0 - .7)
    for z in (z1 + .05, SHOP - .28): box(x0, x1, -.25, -.22, z, z + .035, material("neon", neon, 1, 3.5), "b")
    if k["seed"] % 2: # striped awning
        a, b = material("stripe1", (.55, .50, .46), .9), material("stripe2", tuple(.10 + .42 * c for c in neon), .9); m = 12
        for i in range(m): p, q = x0 + (x1 - x0) * i / m, x0 + (x1 - x0) * (i + 1) / m; c = a if i % 2 else b; mesh([(p, -.1, z1 + .02), (q, -.1, z1 + .02), (q, -1.3, z1 - .5), (p, -1.3, z1 - .5), (p, -1.3, z1 - .72), (q, -1.3, z1 - .72)], [(0, 3, 2, 1), (3, 4, 5, 2)], c)
    # a sign sticking out over the pavement
    box(W / 2 - .34, W / 2 - .24, -1.15, -.1, SHOP + .55, SHOP + 1.75, material("board", tuple(.05 + c * .05 for c in neon), .5), ""); box(W / 2 - .36, W / 2 - .22, -1.08, -.17, SHOP + .64, SHOP + 1.66, material("neon", tuple(neon), 1, .7), "")


def lights(scene):
    """The street at night, as the block sees it: violet sky, two street lamps, headlights below, shops across the road."""
    w = bpy.data.worlds.new("night"); scene.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.034, .030, .115, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 1.15
    def area(loc, target, size, power, colour):
        l = bpy.data.lights.new("a", "AREA"); l.size = size; l.energy = power; l.color = colour; o = bpy.data.objects.new("a", l); scene.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    area((-5.5, -4.6, 6.9), (-4.5, 0, 3.6), .5, 330, (1, .66, .44)); area((6.5, -4.6, 6.9), (4.5, 0, 3.6), .5, 330, (1, .58, .50)); area((0, -13, 3), (0, 0, 6), 9, 420, (.85, .35, .72)); area((3, -22, 26), (0, 0, 9), 6, 1500, (.42, .46, 1)); area((-14, 3, 8), (-4.5, 5, 9), 4, 260, (.95, .55, .55)); area((14, 3, 8), (4.5, 5, 9), 4, 260, (.7, .5, .95))


def ground_plane(scene): # the wet street throws light back up
    o = mesh([(-20, -16, 0), (20, -16, 0), (20, 0, 0), (-20, 0, 0)], [(0, 1, 2, 3)], material("street", (.07, .065, .09), .35)); return o


def render_settings(scene, samples):
    scene.render.engine = "CYCLES"; scene.cycles.device = "CPU"; scene.cycles.samples = samples; scene.cycles.use_denoising = True; scene.cycles.max_bounces = 5; scene.cycles.sample_clamp_indirect = 6; scene.render.threads_mode = "FIXED"; scene.render.threads = 4
    scene.view_settings.view_transform = "Standard"


def make(name, out, preview):
    bpy.ops.wm.read_factory_settings(use_empty=True); mats.clear(); font.__dict__.pop("sign", None); scene = bpy.context.scene
    building(name); parts = [o for o in scene.objects if o.type == "MESH"]; lights(scene); floor = ground_plane(scene); render_settings(scene, 48 if preview else 28)
    if preview:
        cam = bpy.data.cameras.new("c"); cam.lens = 26; c = bpy.data.objects.new("c", cam); scene.collection.objects.link(c); c.location = (-6.5, -13.5, 2.4); c.rotation_euler = (Vector((.6, 0, 7.6)) - c.location).to_track_quat("-Z", "Y").to_euler(); scene.camera = c
        scene.render.resolution_x, scene.render.resolution_y = 640, 800; scene.render.filepath = str(out / f"{name}.png"); bpy.ops.render.render(write_still=True); return
    bake(name, out, parts, scene)


def bake(name, out, parts, scene, size=2048):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts: o.select_set(True)
    ob = parts[0]; bpy.context.view_layer.objects.active = ob; bpy.ops.object.join(); ob.name = name
    me = ob.data; me.uv_layers.new(name="uv"); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0); bpy.ops.object.mode_set(mode="OBJECT")
    # sides and roof are hardly seen: a third of the texture size for them
    uv = me.uv_layers["uv"].data
    for p in me.polygons:
        n, c = p.normal, p.center; small = n.y > .5 or (abs(c.x) > W / 2 - .01 and abs(n.x) > .9) or c.y > .6 and n.z > .5
        if small:
            for i in p.loop_indices: uv[i].uv = uv[i].uv * .3
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(margin=.0012, rotate=True, scale=True); bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new(name, size, size, float_buffer=False)
    for s in ob.material_slots: t = s.material.node_tree; n = t.nodes.new("ShaderNodeTexImage"); n.image = img; t.nodes.active = n; [setattr(q, "select", q == n) for q in t.nodes]
    scene.render.bake.margin = 3; bpy.ops.object.bake(type="COMBINED")
    img.filepath_raw = str(out / f"{name}.png"); img.file_format = "PNG"; img.save()
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; n = t.nodes.new("ShaderNodeTexImage"); n.image = img; b = t.nodes["Principled BSDF"]; t.links.new(n.outputs[0], b.inputs["Base Color"]); b.inputs["Roughness"].default_value = 1
    me.materials.clear(); me.materials.append(m)
    for p in me.polygons: p.material_index = 0; p.use_smooth = False
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out / f"{name}.glb"), use_selection=True, export_normals=False, export_image_format="NONE", export_yup=True); img.file_format = "WEBP"; img.save(filepath=str(out / f"{name}.webp"), quality=80)
    print(name, len(me.polygons), "triangles", (out / f"{name}.glb").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]; out = Path(args[0]); out.mkdir(parents=True, exist_ok=True); font.path = Path(args[1])
    for name in args[2:] or TYPES: make(name, out, "--preview" in sys.argv)
