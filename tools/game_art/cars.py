"""The cars of the game, modelled in Blender: a small hatchback, a taxi saloon and a minibus.

    python cars.py OUT [--preview] [names...]

x is forwards, z is up, the middle of the car is at 0. Material names tell the game what a part is:
paint (coloured in the game), glass, dark, tyre, rim, chrome, front (head lights), rear (tail lights), plate, sign, stripe.
"""
import math, sys
from pathlib import Path
import bpy
from mathutils import Vector

L = 4.4
# one row per cross-section, from the back to the front: x, half width, sill, shoulder (belt) height, roof height, half width of the roof
CARS = {
    "hatch": dict(width=1.86, wheel=.335, axles=(-1.32, 1.30), glass=(1, 7), rows=[
        (-2.10, .74, .42, .84, .90, .60), (-2.02, .83, .30, .96, 1.02, .68), (-1.72, .90, .24, 1.00, 1.45, .62), (-1.30, .93, .22, .99, 1.52, .63), (-.45, .93, .21, .96, 1.55, .64), (.30, .93, .21, .94, 1.50, .63), (.62, .93, .21, .93, 1.36, .62), (1.12, .92, .22, .92, .97, .70), (1.62, .89, .24, .85, .88, .66), (2.02, .80, .28, .72, .75, .60), (2.16, .66, .36, .62, .64, .50)]),
    "sedan": dict(width=1.84, wheel=.325, axles=(-1.32, 1.34), glass=(3, 8), rows=[
        (-2.20, .70, .42, .84, .87, .56), (-2.12, .83, .30, .94, .97, .66), (-1.70, .90, .24, .98, 1.01, .70), (-1.42, .92, .22, .98, 1.06, .68), (-.86, .92, .21, .96, 1.40, .60), (-.30, .92, .21, .95, 1.45, .61), (.28, .92, .21, .93, 1.40, .60), (.62, .92, .21, .92, 1.26, .61), (1.06, .91, .22, .91, .95, .70), (1.64, .88, .24, .84, .87, .66), (2.06, .79, .28, .70, .73, .58), (2.20, .64, .36, .60, .62, .48)]),
    "van": dict(width=1.9, wheel=.345, axles=(-1.36, 1.38), glass=(1, 9), rows=[
        (-2.20, .82, .36, 1.12, 1.90, .70), (-2.14, .90, .28, 1.13, 1.98, .76), (-1.70, .94, .24, 1.12, 2.04, .80), (-.90, .95, .22, 1.12, 2.06, .81), (0.0, .95, .22, 1.12, 2.06, .81), (.70, .95, .22, 1.10, 2.02, .79), (1.10, .94, .22, 1.08, 1.90, .77), (1.42, .93, .22, 1.06, 1.55, .77), (1.78, .92, .24, 1.02, 1.08, .74), (2.08, .84, .28, .84, .88, .66), (2.20, .72, .36, .68, .71, .56)]),
}


def mat(name, colour, rough, metal=0., emit=0., coat=0.):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal; b.inputs["Coat Weight"].default_value = coat
    if emit: b.inputs["Emission Color"].default_value = (*colour, 1); b.inputs["Emission Strength"].default_value = emit
    return m


def materials(paint):
    mat("paint", paint, .28, .25, coat=1); mat("glass", (.010, .010, .018), .04, .0); mat("dark", (.012, .012, .016), .55); mat("tyre", (.014, .014, .016), .85); mat("rim", (.55, .55, .60), .28, .9)
    mat("chrome", (.75, .75, .8), .15, 1); mat("front", (1, .93, .80), .2, 0, 5); mat("rear", (1, .02, .04), .2, 0, 3); mat("plate", (.80, .80, .82), .5); mat("sign", (1, .92, .72), .4, 0, 2.5); mat("stripe", (.92, .92, .95), .3)


def obj(name, v, f, m):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.materials.append(bpy.data.materials[m]); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o


def smooth(o):
    for p in o.data.polygons: p.use_smooth = True


def shell(k, level=2):
    """The body: rings of points lofted along the car, then smoothed. Rows between belt and roof become the windows."""
    def ring(x, w, sill, belt, roof, rw):
        side = [(w * .82, sill), (w * .985, sill + (belt - sill) * .18), (w, sill + (belt - sill) * .52), (w * .985, sill + (belt - sill) * .80), (w * .955, belt)]
        h = roof - belt; side += [(w * .955 + (rw - w * .955) * .10 if h > .2 else w * .93, belt + min(.02, h * .3)), (rw + (w * .955 - rw) * .12, roof - max(.0, h * .10)), (rw * .86, roof - h * .012), (rw * .45, roof + .012), (0, roof + .018)]
        return [(x, y, z) for y, z in side]
    rows = [ring(*r) for r in k["rows"]]; n = len(rows[0]); v, f, tag = [], [], []
    for r in rows: v += r + [(x, -y, z) for x, y, z in r[:-1]]
    m = 2 * n - 1; left = lambda i, j: i * m + j; right = lambda i, j: i * m + (j if j == n - 1 else n + j)
    for i in range(len(rows) - 1):
        for j in range(n - 1): f.append((left(i, j), left(i, j + 1), left(i + 1, j + 1), left(i + 1, j))); tag.append((i, j)); f.append((right(i, j), right(i + 1, j), right(i + 1, j + 1), right(i, j + 1))); tag.append((i, j))
        f.append((left(i, 0), left(i + 1, 0), right(i + 1, 0), right(i, 0))); tag.append((i, -1))
    for i in (0, len(rows) - 1): # close the ends with quads
        for j in range(n - 1):
            q = (left(i, j), right(i, j), right(i, j + 1), left(i, j + 1)) if j < n - 2 else (left(i, j), right(i, j), left(i, n - 1)); f.append(q if i == 0 else q[::-1]); tag.append((-1, j))
    o = obj("body", v, f, "paint"); g0, g1 = k["glass"]; o.data.materials.append(bpy.data.materials["glass"]); o.data.materials.append(bpy.data.materials["dark"])
    rowsof = k["rows"]; steep = lambda i: abs(rowsof[i + 1][4] - rowsof[i][4]) > .11 and max(rowsof[i][4] - rowsof[i][3], rowsof[i + 1][4] - rowsof[i + 1][3]) > .25
    for p, (i, j) in zip(o.data.polygons, tag):
        tall = i >= 0 and min(rowsof[i][4] - rowsof[i][3], rowsof[i + 1][4] - rowsof[i + 1][3]) > .25
        if i >= 0 and g0 <= i < g1 and ((j == 5 and (tall or steep(i))) or (j in (7, 8) and steep(i))): p.material_index = 1
        if j == -1 or j == 0 and i >= 0: p.material_index = 2
    e = o.data.attributes.new("crease_edge", "FLOAT", "EDGE") # keep the window edges and the belt line sharp
    for ed in o.data.edges:
        a, b = ed.vertices; fs = [p for p in o.data.polygons if a in p.vertices and b in p.vertices]
        if len({p.material_index for p in fs}) > 1: e.data[ed.index].value = .55
    s = o.modifiers.new("s", "SUBSURF"); s.levels = s.render_levels = level; smooth(o); return o


def apply(o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)


def cylinder(x, y, z, r, h, m, n=28, bevel=0.):
    bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=h, location=(x, y, z), rotation=(math.pi / 2, 0, 0)); o = bpy.context.object; o.data.materials.append(bpy.data.materials[m])
    if bevel: b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 2; apply(o)
    smooth(o); return o


def wheels(k, body, far=False):
    r = k["wheel"]; w = k["width"] / 2
    for x in k["axles"]:
        for s in (1, -1):
            cut = cylinder(x, s * (w - .05), r, r * 1.17, .5, "dark", 14 if far else 32); b = body.modifiers.new("cut", "BOOLEAN"); b.operation = "DIFFERENCE"; b.object = cut; b.solver = "EXACT"; b.material_mode = "TRANSFER"; apply(body); bpy.data.objects.remove(cut)
            y = s * (w - .115); cylinder(x, y, r, r, .20, "tyre", 14 if far else 28, 0 if far else .03); cylinder(x, y + s * .088, r, r * .66, .03, "rim" if far else "dark", 10 if far else 24)
            if far: continue
            bpy.ops.mesh.primitive_torus_add(location=(x, y + s * .10, r), rotation=(math.pi / 2, 0, 0), major_radius=r * .68, minor_radius=.016, major_segments=28, minor_segments=6); o = bpy.context.object; o.data.materials.append(bpy.data.materials["rim"]); smooth(o)
            cylinder(x, y + s * .105, r, r * .17, .03, "rim", 14)
            for i in range(5): # spokes
                a = 2 * math.pi * i / 5 + .3; c, d = math.cos(a), math.sin(a); p, q = -d, c; v = []
                for t, h in ((r * .12, .045), (r * .68, .028)):
                    for e in (h, -h):
                        for yy in (y + s * .118, y + s * .085): v.append((x + c * t + p * e, yy, r + d * t + q * e))
                obj("spoke", v, [(0, 2, 6, 4) if s < 0 else (0, 4, 6, 2), (0, 1, 5, 4), (2, 3, 7, 6)], "rim")


def stick(name, pts, width, m, body, off=.004, side=None):
    """A thin strip laid on the body along the given points: seams, stripes, handles. Every point is thrown onto the surface."""
    dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); out = []
    fine = []
    for a, b in zip(pts, pts[1:]):
        n = max(1, int((Vector(b) - Vector(a)).length / .07)); fine += [Vector(a).lerp(Vector(b), i / n) for i in range(n)]
    fine.append(Vector(pts[-1]))
    for p in fine:
        d = Vector((0, 0, -1)) if side is None else Vector(side); ok, loc, nor, _ = ev.ray_cast(p - d * 2, d)
        if ok: out.append((loc + nor * off, nor))
    v, f = [], []
    for i, (p, n) in enumerate(out):
        t = (out[min(i + 1, len(out) - 1)][0] - out[max(i - 1, 0)][0]).normalized(); c = t.cross(n).normalized() * width / 2; v += [p + c, p - c]
        if i: f.append((2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i))
    o = obj(name, [tuple(q) for q in v], f, m); o.data.update()
    if f and o.data.polygons[0].normal.dot(out[0][1]) < 0: o.data.flip_normals()
    return o


def patch(cx, cz, w, h, m, body, direction, slant=0., n=6, off=.006, bulge=.0, cy=0., square=False):
    """A lamp or plate: a rounded rectangle thrown onto the nose or tail."""
    dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); v, f, idx = [], [], {}
    for i in range(n + 1):
        for j in range(n + 1):
            u, t = i / n * 2 - 1, j / n * 2 - 1; y = cy + u * w / 2; z = cz + t * h / 2 * (1 if square else 1 - .35 * abs(u) ** 4) + slant * u
            ok, loc, nor, _ = ev.ray_cast(Vector((-direction * -4, y, z)), Vector((-direction, 0, 0)))
            if ok: idx[i, j] = len(v); v.append(tuple(loc + nor * (off + bulge * (1 - u * u) * (1 - t * t))))
    for i in range(n):
        for j in range(n):
            q = [idx.get(k) for k in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
            if None not in q: f.append(q if direction > 0 else q[::-1])
    o = obj("patch", v, f, m); smooth(o); return o


def lettering(z, body, direction):
    c = bpy.data.curves.new("n", "FONT"); c.body = "34 PARK 34"; c.size = .088; c.align_x = "CENTER"; c.align_y = "CENTER"; c.resolution_u = 1; t = bpy.data.objects.new("n", c); bpy.context.collection.objects.link(t); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t); dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg)
    for v in me.vertices:
        y = v.co.x * (1 if direction < 0 else -1) * -1; ok, loc, nor, _ = ev.ray_cast(Vector((direction * 4, y, z + v.co.y)), Vector((-direction, 0, 0))); v.co = loc + nor * .017 if ok else (0, 0, 0)
    me.materials.clear(); me.materials.append(bpy.data.materials["dark"]); o = bpy.data.objects.new("n", me); bpy.context.collection.objects.link(o)
    if me.polygons[0].normal.x * direction < 0: me.flip_normals()


def details(name, k, body, far=False):
    lettering = (lambda *a: None) if far else globals()['lettering']
    w = k["width"] / 2; r = k["rows"]; nose, tail = r[-1], r[0]; belt = r[len(r) // 2][3]
    van = name == "van"; fz = .66 if not van else .74; tz = .80 if not van else .98
    for s in (1, -1):
        patch(0, fz, .34, .17, "front", body, 1, slant=.03 * s, bulge=.012, cy=s * .55); patch(0, tz, .34 if not van else .20, .20 if not van else .40, "dark", body, -1, bulge=.010, cy=s * (.58 if not van else .70)); [patch(0, tz + dz, .30 if not van else .15, h, "rear", body, -1, off=.014, bulge=.012, cy=s * (.58 if not van else .70)) for dz, h in (((.055, .05), (-.045, .035)) if not van else ((.08, .16), (-.12, .08)))]; patch(0, .40, .22, .07, "front" if name == "hatch" else "chrome", body, 1, cy=s * .52)
    patch(0, fz - .02, .62, .10, "dark", body, 1); patch(0, .40, .80, .12, "dark", body, 1); patch(0, .52, .46, .11, "plate", body, 1, off=.012, n=2, square=True); lettering(.52, body, 1); patch(0, tz - .10 if not van else .62, .46, .11, "plate", body, -1, off=.012, n=2, square=True); lettering(tz - .10 if not van else .62, body, -1)
    patch(0, .43, 1.30, .17, "dark", body, -1, n=10, square=True); patch(0, .40, 1.0, .05, "chrome", body, -1, n=8, off=.014, square=True)
    if van: patch(0, 1.52, 1.30, .52, "glass", body, -1, n=8, off=.008); patch(0, 1.10, .012, .95, "dark", body, -1, n=8, square=True)
    else:
        patch(0, tz + .015, .84, .022, "rear", body, -1, n=8, off=.010, square=True); patch(0, tz - .19, 1.20, .012, "dark", body, -1, n=8, square=True)
    doors = [(-.40, .60)] if name == "hatch" else [(-1.05, -.22), (-.18, .66)] if name == "sedan" else [(-.95, .30), (.36, 1.18)]
    for s in (1, -1):
        d = (0, -s, 0)
        for a, b in doors:
            stick("seam", [(a, 0, belt - .02), (a - .02, 0, .34), (b - .06, 0, .34), (b, 0, belt - .03)], .012, "dark", body, side=d); stick("handle", [(a + .10, 0, belt - .10), (a + .27, 0, belt - .10)], .032, "chrome" if name != "hatch" else "stripe", body, off=.018, side=d)
        # pillars between the windows
        for x in ([.18 if False else -.42] if name == "hatch" else [-.20] if name == "sedan" else [-.92, .33]): stick("pillar", [(x, 0, belt + .03), (x - .03, 0, k["rows"][4][4] - .06)], .075, "paint" if van else "dark", body, side=d, off=.006)
        stick("sill", [(k["axles"][0] + .42, 0, .30), (k["axles"][1] - .42, 0, .30)], .05, "dark", body, side=d)
        x = .74 if not van else 1.22; z = belt + .10; bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, location=(x, s * (w + .085), z)); m = bpy.context.object; m.scale = (.075, .11, .075) if not van else (.07, .10, .13); m.data.materials.append(bpy.data.materials["paint"]); smooth(m)
        obj("arm", [(x - .02, s * (w - .07), z - .05), (x + .04, s * (w - .07), z - .05), (x + .04, s * (w + .05), z - .02), (x - .02, s * (w + .05), z - .02)], [(0, 1, 2, 3), (3, 2, 1, 0)], "dark")
    if name == "hatch":
        patch(0, 1.36, .40, .022, "rear", body, -1, off=.012, square=True)
        for y in (-.22, .22): stick("stripe", [(1.02 + .9, y, 0), (1.06, y, 0)], .20, "stripe", body, off=.005); stick("stripe", [(.40, y, 0), (-1.45, y, 0)], .20, "stripe", body, off=.005)
        stick("seam", [(1.10, -.62, 0), (1.10, .62, 0)], .012, "dark", body); v = [(-1.62, -.56, 1.50), (-1.62, .56, 1.50), (-1.98, .54, 1.47), (-1.98, -.54, 1.47), (-1.62, -.56, 1.47), (-1.62, .56, 1.47), (-1.98, .54, 1.45), (-1.98, -.54, 1.45)]; obj("spoiler", v, [(0, 1, 2, 3), (7, 6, 5, 4), (3, 2, 6, 7), (0, 3, 7, 4), (2, 1, 5, 6)], "paint")
    if name == "sedan": # the light on the roof is a part of its own: only taxis have it
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-.05, 0, 1.56)); o = bpy.context.object; o.scale = (.20, .62, .15); o.data.materials.append(bpy.data.materials["sign"]); b = o.modifiers.new("b", "BEVEL"); b.width = .03; b.segments = 2; bpy.ops.object.transform_apply(scale=True, location=False); apply(o)


def make(name, out, preview, far=False):
    bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene; k = CARS[name]; materials({"hatch": (.85, .03, .22), "sedan": (.02, .42, .46), "van": (.55, .60, .72)}[name])
    body = shell(k, 1 if far else 2); apply(body); details(name, k, body, far); wheels(k, body, far)
    parts = [o for o in scene.objects if o.type == "MESH"]
    if preview:
        w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.10, .08, .26, 1)
        for loc, size, power, c in (((3, -5, 5), 3, 500, (1, .75, .6)), ((-4, 5, 4), 2, 400, (.8, .4, 1)), ((-5, -4, 3), 2, 300, (1, .4, .7)), ((0, 0, 7), 4, 300, (.7, .75, 1))):
            l = bpy.data.lights.new("a", "AREA"); l.size = size; l.energy = power; l.color = c; o = bpy.data.objects.new("a", l); scene.collection.objects.link(o); o.location = loc; o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        materials_ground = mat("ground", (.03, .03, .04), .25); obj("ground", [(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [(0, 1, 2, 3)], "ground")
        scene.render.engine = "CYCLES"; scene.cycles.samples = 40; scene.cycles.use_denoising = True; scene.render.resolution_x, scene.render.resolution_y = 640, 400
        for i, loc in enumerate(((-6.2, -3.6, 2.5), (5.6, -4.2, 1.7))):
            cam = bpy.data.cameras.new("c"); cam.lens = 50; c = bpy.data.objects.new("c", cam); scene.collection.objects.link(c); c.location = loc; c.rotation_euler = (Vector((0, 0, .65)) - c.location).to_track_quat("-Z", "Y").to_euler(); scene.camera = c; scene.render.filepath = str(out / f"{name}{i}.png"); bpy.ops.render.render(write_still=True)
        return
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = body; bpy.ops.object.join(); body.name = name + ("_far" if far else ""); name = body.name; n = sum(len(p.vertices) - 2 for p in body.data.polygons)
    bpy.ops.export_scene.gltf(filepath=str(out / f"{name}.glb"), use_selection=True, export_texcoords=False, export_yup=True); print(name, n, "triangles", (out / f"{name}.glb").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]; out = Path(args[0]); out.mkdir(parents=True, exist_ok=True)
    for name in args[1:] or CARS:
        make(name, out, "--preview" in sys.argv)
        if "--preview" not in sys.argv: make(name, out, False, True)
