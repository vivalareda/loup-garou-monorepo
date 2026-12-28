"""Exports an optimized, high-detail TV version of the narrator, and his forest.

    blender -b narrator.blend --python export_tv.py -- ../../apps/tv/web

Bakes Cycles high-poly normals (Subsurf + procedural wool/linen/skin bump) and
soft ambient occlusion into 1024px textures, converts the beard and brows into
dense round-shaded tapered ribbons, splits non-morphing skin/beard regions so
morph targets only touch moving vertices, and keeps the brass buttons smooth.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np

folder = sys.argv[sys.argv.index("--") + 1]
objects, scene = bpy.data.objects, bpy.context.scene
random = np.random.default_rng(5)

FACE = """jawOpen mouthPucker mouthPress mouthUpperUp mouthSmile mouthFrown eyeBlink
eyeSquint eyeWide eyeLookUp cheekSquint browInnerUp browOuterUp browDown""".split()
SPOKEN = "PP FF SS CH DD nn kk RR aa E I O U".split()
KEPT = {"viseme_" + v for v in SPOKEN} | {f + s for f in FACE for s in ("", "Left", "Right")}
RINGS, SIDES = 7, 5  # how the hair tufts of narrator.blend are built

device = bpy.context.preferences.addons["cycles"].preferences
device.compute_device_type = "OPTIX"
device.get_devices()
for d in device.devices:
    d.use = d.type != "CPU"
scene.render.engine = "CYCLES"
scene.cycles.device = "GPU"
scene.cycles.use_denoising = False

# ---- 1. Forest backdrop (render once; keep existing 1080p render to avoid Cycles bake state issues)

character = bpy.data.collections["Narrator"]
forest_path = folder + "/forest.jpg"
if not os.path.exists(forest_path):
    character.hide_render = True
    scene.cycles.samples = 64
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 92
    scene.render.filepath = forest_path
    bpy.ops.render.render(write_still=True)
    character.hide_render = False
for item in list(bpy.data.collections["Set"].objects):
    objects.remove(item)


def values(data, name, width):
    result = np.empty(len(data) * width, dtype=np.float32)
    data.foreach_get(name, result)
    return result.reshape(-1, width)


def select(*items):
    bpy.ops.object.select_all(action="DESELECT")
    for item in items:
        item.select_set(True)
    bpy.context.view_layer.objects.active = items[0]


def duplicate_hp(name, keep_subsurf=True):
    """Creates a high-poly baking source copy, hidden from normal renders."""
    src = objects[name]
    copy = src.copy()
    copy.data = src.data.copy()
    copy.name = name + "_HP"
    scene.collection.objects.link(copy)
    for mod in list(copy.modifiers):
        if mod.type == "SOLIDIFY" or mod.type == "MASK":
            copy.modifiers.remove(mod)
        elif mod.type == "SUBSURF" and not keep_subsurf:
            copy.modifiers.remove(mod)
    copy.hide_render = True
    return copy


# Create high-poly copies BEFORE stripping modifiers / decimating
cape_hp = duplicate_hp("Cape", keep_subsurf=True)
tunic_hp = duplicate_hp("Tunic", keep_subsurf=False)
skin_hp = duplicate_hp("Skin", keep_subsurf=True)
hp_objects = [cape_hp, tunic_hp, skin_hp]

# ---- 2. Prune modifiers & unused shape keys on character meshes

for item in [o for o in character.objects if o.type == "MESH"]:
    for modifier in list(item.modifiers):
        if modifier.type != "ARMATURE":
            item.modifiers.remove(modifier)
    keys = item.data.shape_keys
    if keys:
        base_co = values(keys.key_blocks[0].data, "co", 3)
        for key in list(keys.key_blocks)[1:]:
            moved = np.abs(values(key.data, "co", 3) - base_co)
            if key.name not in KEPT or moved.max() < 0.0015:
                item.shape_key_remove(key)

# Delete hidden skin under clothes
skin = objects["Skin"]
covered = skin.vertex_groups["covered"].index
mesh = bmesh.new()
mesh.from_mesh(skin.data)
weights = mesh.verts.layers.deform.active
bmesh.ops.delete(mesh, geom=[v for v in mesh.verts if covered in v[weights]], context="VERTS")
mesh.to_mesh(skin.data)
mesh.free()


# ---- 3. Convert Beard and Brows into dense, round-shaded tapered ribbons


def build_hair_ribbons(name, share, width_scale, split_static=False):
    """Builds camera-oriented tapered ribbons (7 verts, 5 tris per tuft) with
    cylindrical cross-normals so flat ribbons shade like 3D strands."""
    old = objects[name]
    keys = old.data.shape_keys.key_blocks
    base_all = values(keys[0].data, "co", 3)
    n_tufts = len(old.data.vertices) // (RINGS * SIDES)
    base_tufts = base_all.reshape(n_tufts, RINGS, SIDES, 3)
    col_all = values(old.data.color_attributes["Col"].data, "color", 4).reshape(n_tufts, RINGS, SIDES, 4)

    keep_mask = random.random(n_tufts) < share
    kept_indices = np.flatnonzero(keep_mask)

    # Measure per-tuft morph movement to split static vs moving tufts
    tuft_move = np.zeros(n_tufts, dtype=np.float32)
    key_deltas = []
    for k in keys[1:]:
        co = values(k.data, "co", 3).reshape(n_tufts, RINGS, SIDES, 3)
        delta_centers = co.mean(axis=2) - base_tufts.mean(axis=2)  # (n_tufts, RINGS, 3)
        key_deltas.append((k.name, delta_centers))
        tuft_move = np.maximum(tuft_move, np.linalg.norm(delta_centers, axis=-1).max(axis=1))

    groups = []
    if split_static:
        moving = kept_indices[tuft_move[kept_indices] > 0.001]
        static = kept_indices[tuft_move[kept_indices] <= 0.001]
        groups.append((name + "Face", moving, True))
        if len(static) > 0:
            groups.append((name + "Static", static, False))
    else:
        groups.append((name, kept_indices, True))

    rings_pick = [0, 2, 4, 6]  # 3 quad rings + 1 sharp tip vertex
    view_dir = np.array([0.0, -1.0, 0.0], dtype=np.float32)
    old_name = old.name
    old.name = old_name + "_old"
    created = []

    for out_name, indices, with_morphs in groups:
        m = len(indices)
        pts = base_tufts[indices]  # (m, 7, 5, 3)
        centers = pts.mean(axis=2)  # (m, 7, 3)
        radii = np.linalg.norm(pts - centers[:, :, None, :], axis=-1).mean(axis=2)  # (m, 7)
        ring_cols = col_all[indices].mean(axis=2)  # (m, 7, 4)

        # Build 7 vertices per tuft: (L0, R0, L1, R1, L2, R2, Tip)
        verts = np.zeros((m, 7, 3), dtype=np.float32)
        norms = np.zeros((m, 7, 3), dtype=np.float32)
        cols = np.ones((m, 7, 4), dtype=np.float32)
        faces = []

        root_shade = [0.78, 0.90, 0.97, 1.0]
        for ti in range(m):
            c = centers[ti]
            r_arr = radii[ti]
            col_arr = ring_cols[ti]
            for ri, r_src in enumerate(rings_pick):
                if r_src < RINGS - 1:
                    tang = c[min(r_src + 2, RINGS - 1)] - c[r_src]
                else:
                    tang = c[RINGS - 1] - c[RINGS - 3]
                t_len = np.linalg.norm(tang)
                tang = tang / t_len if t_len > 1e-6 else np.array([0.0, 0.0, -1.0], dtype=np.float32)

                side = np.cross(view_dir, tang)
                s_len = np.linalg.norm(side)
                if s_len < 1e-4:
                    side = np.array([1.0, 0.0, 0.0], dtype=np.float32)
                else:
                    side = side / s_len

                front = np.cross(tang, side)
                f_len = np.linalg.norm(front)
                front = front / f_len if f_len > 1e-6 else view_dir

                if ri < 3:
                    half_w = max(r_arr[r_src] * width_scale, 0.0008)
                    verts[ti, ri * 2] = c[r_src] - side * half_w
                    verts[ti, ri * 2 + 1] = c[r_src] + side * half_w
                    # Round-shaded cylindrical cross normals
                    nl = front * 0.85 - side * 0.52
                    nr = front * 0.85 + side * 0.52
                    norms[ti, ri * 2] = nl / np.linalg.norm(nl)
                    norms[ti, ri * 2 + 1] = nr / np.linalg.norm(nr)
                    shade_col = col_arr[r_src].copy()
                    shade_col[:3] *= root_shade[ri]
                    cols[ti, ri * 2] = shade_col
                    cols[ti, ri * 2 + 1] = shade_col
                else:
                    verts[ti, 6] = c[r_src]
                    norms[ti, 6] = front
                    cols[ti, 6] = col_arr[r_src]

            base_v = ti * 7
            # Quad 0->1, Quad 1->2, Tri 2->Tip (winding faces +front toward camera)
            faces.append([base_v + 0, base_v + 2, base_v + 3, base_v + 1])
            faces.append([base_v + 2, base_v + 4, base_v + 5, base_v + 3])
            faces.append([base_v + 4, base_v + 6, base_v + 5])

        data = bpy.data.meshes.new(out_name)
        data.from_pydata(verts.reshape(-1, 3).tolist(), [], faces)
        data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
        data.normals_split_custom_set_from_vertices(norms.reshape(-1, 3).tolist())
        data.color_attributes.new("Col", "FLOAT_COLOR", "POINT").data.foreach_set("color", cols.ravel())
        data.materials.append(old.data.materials[0])

        new = bpy.data.objects.new(out_name, data)
        character.objects.link(new)
        if with_morphs:
            basis = new.shape_key_add(name="Basis", from_mix=False)
            basis.data.foreach_set("co", verts.reshape(-1, 3).ravel())
            for k_name, delta_centers in key_deltas:
                d_sel = delta_centers[indices]  # (m, 7, 3)
                if np.abs(d_sel).max() < 0.0015:
                    continue
                k_verts = verts.copy()
                for ri, r_src in enumerate(rings_pick):
                    if ri < 3:
                        k_verts[:, ri * 2] += d_sel[:, r_src]
                        k_verts[:, ri * 2 + 1] += d_sel[:, r_src]
                    else:
                        k_verts[:, 6] += d_sel[:, r_src]
                sk = new.shape_key_add(name=k_name, from_mix=False)
                sk.data.foreach_set("co", k_verts.reshape(-1, 3).ravel())
                sk.value = 0.0

        new.vertex_groups.new(name="head").add(range(len(data.vertices)), 1.0, "REPLACE")
        new.parent = old.parent
        new.modifiers.new("Rig", "ARMATURE").object = objects["Rig"]
        created.append(new)

    objects.remove(old)
    return created


build_hair_ribbons("Beard", share=0.90, width_scale=1.22, split_static=True)
build_hair_ribbons("Brows", share=1.00, width_scale=1.20, split_static=False)

# ---- 4. Decimate clothing & teeth (keep Buttons round and smooth!)

for name, ratio in {
    "Tunic": 0.08,
    "Cape": 0.30,
    "Braid": 0.24,
    "Pendant": 0.65,
    "Placket": 0.35,
}.items():
    item = objects[name]
    select(item)
    item.modifiers.new("Decimate", "DECIMATE").ratio = ratio
    bpy.ops.object.modifier_move_to_index(modifier="Decimate", index=0)
    bpy.ops.object.modifier_apply(modifier="Decimate")

# Decimate Teeth cleanly (7,120 -> ~850 tris) while preserving morph targets via nearest-vertex transfer
teeth_old = objects["Teeth"]
teeth_old.name = "Teeth_old"
teeth_keys = teeth_old.data.shape_keys.key_blocks
teeth_base = values(teeth_keys[0].data, "co", 3)
teeth_deltas = [(k.name, values(k.data, "co", 3) - teeth_base) for k in teeth_keys[1:]]

teeth_new = teeth_old.copy()
teeth_new.data = teeth_old.data.copy()
teeth_new.name = "Teeth"
character.objects.link(teeth_new)
teeth_new.shape_key_clear()
select(teeth_new)
teeth_new.modifiers.new("Decimate", "DECIMATE").ratio = 0.12
bpy.ops.object.modifier_move_to_index(modifier="Decimate", index=0)
bpy.ops.object.modifier_apply(modifier="Decimate")

new_co = values(teeth_new.data.vertices, "co", 3)
# Nearest vertex on original Teeth for each decimated vertex
dists = np.sum((new_co[:, None, :] - teeth_base[None, :, :]) ** 2, axis=-1)
nearest = np.argmin(dists, axis=1)
basis = teeth_new.shape_key_add(name="Basis", from_mix=False)
basis.data.foreach_set("co", new_co.ravel())
for k_name, delta in teeth_deltas:
    sk = teeth_new.shape_key_add(name=k_name, from_mix=False)
    sk.data.foreach_set("co", (new_co + delta[nearest]).ravel())
    sk.value = 0.0
objects.remove(teeth_old)

# ---- 5. UV unwrap Cape and Tunic for texture baking

for name in ("Cape", "Tunic"):
    item = objects[name]
    select(item)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.025)
    bpy.ops.object.mode_set(mode="OBJECT")

# ---- 6. Bake Cycles Albedo × AO and High-Poly Normal Maps for Skin, Cape, Tunic


def bake_pass(obj, bake_type, size, is_data=False, hp_obj=None, samples=64, margin=12, float_buf=False, cage=0.02, max_dist=0.05):
    img = bpy.data.images.new(f"{obj.name}_{bake_type}", size, size, alpha=False, float_buffer=float_buf)
    img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
    mat = obj.data.materials[0]
    nt = mat.node_tree
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    for n in nt.nodes:
        n.select = False
    tex_node.select = True
    nt.nodes.active = tex_node

    scene.cycles.samples = samples
    scene.render.bake.margin = margin
    scene.render.bake.margin_type = "EXTEND"

    if hp_obj is not None:
        hp_obj.hide_render = False
        scene.render.bake.use_selected_to_active = True
        scene.render.bake.cage_extrusion = cage
        scene.render.bake.max_ray_distance = max_dist
        bpy.ops.object.select_all(action="DESELECT")
        hp_obj.select_set(True)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
    else:
        scene.render.bake.use_selected_to_active = False
        select(obj)

    if bake_type == "BASE_COLOR":
        # Bake exact unlit linear Base Color via temporary Emission node (immune to Subsurface/Metallic)
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        orig_surface = out.inputs["Surface"].links[0].from_socket
        emit = nt.nodes.new("ShaderNodeEmission")
        if bsdf.inputs["Base Color"].is_linked:
            nt.links.new(bsdf.inputs["Base Color"].links[0].from_socket, emit.inputs["Color"])
        else:
            emit.inputs["Color"].default_value = bsdf.inputs["Base Color"].default_value
        nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
        bpy.ops.object.bake(type="EMIT")
        nt.links.new(orig_surface, out.inputs["Surface"])
        nt.nodes.remove(emit)
    elif bake_type == "AO":
        bpy.ops.object.bake(type="AO")
    elif bake_type == "NORMAL":
        scene.render.bake.normal_space = "TANGENT"
        bpy.ops.object.bake(type="NORMAL")

    if hp_obj is not None:
        hp_obj.hide_render = True
    nt.nodes.remove(tex_node)
    return img


scene.world.light_settings.distance = 0.42

baked_configs = [
    # (name, hp, size, warm_shadow_floor, ao_gamma, cage, max_dist)
    ("Skin", skin_hp, 1024, np.array([0.32, 0.17, 0.12], dtype=np.float32), 0.78, 0.003, 0.010),
    ("Cape", cape_hp, 512, np.array([0.15, 0.08, 0.08], dtype=np.float32), 0.95, 0.020, 0.050),
    ("Tunic", tunic_hp, 512, np.array([0.14, 0.16, 0.18], dtype=np.float32), 0.95, 0.020, 0.050),
]

for name, hp, size, floor, gamma, cage, max_dist in baked_configs:
    obj = objects[name]
    print(f"Baking {name} ({size}px)...")
    diff_img = bake_pass(obj, "BASE_COLOR", size, is_data=True, samples=4, margin=12, float_buf=True)
    ao_img = bake_pass(obj, "AO", size, is_data=True, samples=96, margin=12, float_buf=True)
    norm_img = bake_pass(obj, "NORMAL", size, is_data=True, hp_obj=hp, samples=32, margin=12, cage=cage, max_dist=max_dist)

    # Both diff_img and ao_img are linear 32-bit float buffers: multiply in linear,
    # fold subtle high-poly bump/pore micro-relief from norm_img directly into albedo
    # so the TV gets wool/linen/pore texture detail with zero runtime normal-map cost!
    lin = np.array(diff_img.pixels[:], dtype=np.float32).reshape(-1, 4)
    ao_px = np.array(ao_img.pixels[:], dtype=np.float32).reshape(-1, 4)[:, :1]
    nrm_px = np.array(norm_img.pixels[:], dtype=np.float32).reshape(-1, 4)[:, :2] * 2.0 - 1.0
    relief = np.clip(1.0 + 0.18 * (nrm_px[:, 0:1] * 0.6 + nrm_px[:, 1:2] * 0.8), 0.86, 1.14)
    ao_curve = np.clip(ao_px, 0.0, 1.0) ** gamma
    shade = floor[None, :] + (1.0 - floor[None, :]) * ao_curve
    rgb_lin = np.clip(lin[:, :3] * shade * relief, 0.0, 1.0)
    srgb = np.where(rgb_lin <= 0.0031308, rgb_lin * 12.92, 1.055 * (rgb_lin ** (1.0 / 2.4)) - 0.055)
    out_px = np.ones((size * size, 4), dtype=np.float32)
    out_px[:, :3] = np.clip(srgb, 0.0, 1.0)

    albedo_img = bpy.data.images.new(f"{name.lower()}_albedo", size, size, alpha=False)
    albedo_img.colorspace_settings.name = "sRGB"
    albedo_img.pixels.foreach_set(out_px.ravel())
    albedo_img.pack()

    bpy.data.images.remove(diff_img)
    bpy.data.images.remove(ao_img)
    bpy.data.images.remove(norm_img)

    # Rebuild clean glTF-friendly material using baked albedo (with AO + micro-bump baked in)
    mat = obj.data.materials[0]
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    for n in list(nt.nodes):
        if n not in (bsdf, out):
            nt.nodes.remove(n)

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = albedo_img
    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    # Remove vertex color attribute so glTF doesn't multiply it again
    for ca in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(ca)

# Remove temporary HP baking objects
for hp in hp_objects:
    objects.remove(hp)

# ---- 7. Bake Cycles AO into vertex colors for hair, metals, mouth, eyes

scene.render.bake.use_selected_to_active = False
scene.cycles.samples = 96
scene.world.light_settings.distance = 0.35
ao_vertex_targets = {
    "BeardFace": 0.20,
    "BeardStatic": 0.20,
    "Brows": 0.22,
    "Buttons": 0.35,
    "Pendant": 0.35,
    "Braid": 0.32,
    "Placket": 0.28,
    "Teeth": 0.0,
    "Tongue": 0.0,
    "Eyes": 0.65,
}
for name, floor in ao_vertex_targets.items():
    if name not in objects:
        continue
    item = objects[name]
    colors = item.data.color_attributes
    if "Col" not in colors:
        white = colors.new("Col", "FLOAT_COLOR", "POINT")
        white.data.foreach_set("color", np.ones(len(item.data.vertices) * 4, dtype=np.float32))
    if name in ("Teeth", "Tongue"):
        shade = np.full((len(item.data.vertices), 1), 0.55, dtype=np.float32)
    else:
        baked = colors.new("Shade", "FLOAT_COLOR", "POINT")
        colors.active_color = baked
        select(item)
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        shade = values(colors["Shade"].data, "color", 4)[:, :1]
        colors.remove(colors["Shade"])
    paint = values(colors["Col"].data, "color", 4)
    paint[:, :3] *= floor + (1.0 - floor) * np.clip(shade, 0.0, 1.0) ** 0.85
    colors["Col"].data.foreach_set("color", paint.ravel())
    colors.active_color = colors["Col"]
    colors.render_color_index = 0

# ---- 8. Split Skin into SkinFace (morphs) and SkinBody (0 morphs!) with seamless normals

skin = objects["Skin"]
keys = skin.data.shape_keys.key_blocks
base_co = values(keys[0].data, "co", 3)
moved_v = np.zeros(len(skin.data.vertices), dtype=bool)
for k in keys[1:]:
    co = values(k.data, "co", 3)
    moved_v |= np.linalg.norm(co - base_co, axis=1) > 0.0005

# Capture exact smooth normals from the unified Skin mesh BEFORE splitting
unified_normals = values(skin.data.vertices, "normal", 3)
uv_layer = skin.data.uv_layers.active
vgroup_names = [g.name for g in skin.vertex_groups]

# Determine which polygons belong to SkinFace (any vertex moved by a morph)
face_poly_mask = np.array([any(moved_v[vi] for vi in p.vertices) for p in skin.data.polygons])


def build_skin_part(part_name, poly_indices, keep_morphs):
    src = skin.data
    used_verts = sorted({vi for pi in poly_indices for vi in src.polygons[pi].vertices})
    old_to_new = {old_i: new_i for new_i, old_i in enumerate(used_verts)}
    used_arr = np.array(used_verts, dtype=np.int32)

    new_verts = base_co[used_arr].tolist()
    new_polys = [[old_to_new[vi] for vi in src.polygons[pi].vertices] for pi in poly_indices]

    data = bpy.data.meshes.new(part_name)
    data.from_pydata(new_verts, [], new_polys)
    data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
    data.normals_split_custom_set_from_vertices(unified_normals[used_arr].tolist())

    # Copy UVs
    new_uv = data.uv_layers.new(name="UVMap")
    uv_vals = []
    for pi in poly_indices:
        poly = src.polygons[pi]
        for li in range(poly.loop_start, poly.loop_start + poly.loop_total):
            uv_vals.extend(uv_layer.data[li].uv)
    new_uv.data.foreach_set("uv", uv_vals)
    data.materials.append(src.materials[0])

    obj = bpy.data.objects.new(part_name, data)
    character.objects.link(obj)

    # Copy vertex groups & weights
    for vg_name in vgroup_names:
        obj.vertex_groups.new(name=vg_name)
    for new_i, old_i in enumerate(used_verts):
        for g in src.vertices[old_i].groups:
            if g.weight > 0.0:
                obj.vertex_groups[g.group].add([new_i], g.weight, "REPLACE")

    if keep_morphs:
        basis = obj.shape_key_add(name="Basis", from_mix=False)
        basis.data.foreach_set("co", base_co[used_arr].ravel())
        for k in keys[1:]:
            k_co = values(k.data, "co", 3)[used_arr]
            if np.abs(k_co - base_co[used_arr]).max() < 0.0015:
                continue
            sk = obj.shape_key_add(name=k.name, from_mix=False)
            sk.data.foreach_set("co", k_co.ravel())
            sk.value = 0.0

    obj.parent = skin.parent
    obj.modifiers.new("Rig", "ARMATURE").object = objects["Rig"]
    return obj


face_polys = np.flatnonzero(face_poly_mask).tolist()
body_polys = np.flatnonzero(~face_poly_mask).tolist()
build_skin_part("SkinFace", face_polys, keep_morphs=True)
skin_body = build_skin_part("SkinBody", body_polys, keep_morphs=False)
objects.remove(skin)

# Gently decimate static SkinBody (hands/neck) — 0 morphs, keeps clean silhouette while trimming ~3.8k tris
select(skin_body)
skin_body.modifiers.new("Decimate", "DECIMATE").ratio = 0.56
bpy.ops.object.modifier_move_to_index(modifier="Decimate", index=0)
bpy.ops.object.modifier_apply(modifier="Decimate")

# ---- 9. Backface culling & image sizing

double_sided = {"Wool", "Linen", "Glass"}
for mat in bpy.data.materials:
    mat.use_backface_culling = mat.name not in double_sided

# Shrink remaining unbaked textures (eyes/teeth/tongue) to 512px
for img in list(bpy.data.images):
    if img.name.endswith("_albedo") or img.name.endswith("_normal"):
        continue
    if img.size[0] > 512 and img.users > 0:
        img.scale(512, 512)

total_tris = 0
total_morph_verts = 0
for item in objects:
    if item.type == "MESH":
        item.data.calc_loop_triangles()
        tris = len(item.data.loop_triangles)
        verts = len(item.data.vertices)
        keys = item.data.shape_keys
        n_keys = len(keys.key_blocks) - 1 if keys else 0
        total_tris += tris
        if n_keys > 0:
            total_morph_verts += verts
        print(f"  {item.name:16s} tris={tris:6d} verts={verts:6d} morphs={n_keys:2d}")
print(f"TOTAL TRIANGLES={total_tris}  MORPH_VERTS={total_morph_verts}")

bpy.ops.export_scene.gltf(
    filepath=folder + "/narrator.glb",
    export_format="GLB",
    export_animations=False,
    export_morph_normal=False,
    export_try_sparse_sk=True,
    export_vertex_color="ACTIVE",
    export_image_format="WEBP",
    export_image_quality=90,
    export_lights=False,
)
