"""Exports the character alone, for a real-time renderer such as three.js.

    blender -b narrator.blend --python export_glb.py -- narrator.glb

Keeps the rig and every face shape as a morph target; leaves out the forest,
lights and camera, and the skin hidden under the clothes.
"""

import sys

import bmesh
import bpy
import numpy as np

output_path = sys.argv[sys.argv.index("--") + 1]
objects = bpy.data.objects


def positions(key, count):
    values = np.empty(count * 3)
    key.data.foreach_get("co", values)
    return values.reshape(-1, 3)


for item in list(bpy.data.collections["Set"].objects):
    objects.remove(item)

skin = objects["Skin"]
covered = skin.vertex_groups["covered"].index
mesh = bmesh.new()
mesh.from_mesh(skin.data)
weights = mesh.verts.layers.deform.active
hidden = [v for v in mesh.verts if covered in v[weights]]
bmesh.ops.delete(mesh, geom=hidden, context="VERTS")
mesh.to_mesh(skin.data)
mesh.free()

for item in [o for o in objects if o.type == "MESH"]:
    # Subdivision, thickness and masks are for offline renders only
    for modifier in list(item.modifiers):
        if modifier.type != "ARMATURE":
            item.modifiers.remove(modifier)

    keys = item.data.shape_keys
    if keys and item is not skin:
        # Drop the shapes that barely move this part, and sub-0.4 mm noise
        count = len(item.data.vertices)
        rest = positions(keys.key_blocks[0], count)
        for key in list(keys.key_blocks)[1:]:
            offset = positions(key, count) - rest
            distance = np.linalg.norm(offset, axis=1)
            if distance.max() < 0.0015:
                item.shape_key_remove(key)
                continue
            offset[distance < 0.0004] = 0
            key.data.foreach_set("co", (rest + offset).ravel())

tunic = objects["Tunic"]
bpy.context.view_layer.objects.active = tunic
tunic.modifiers.new("Decimate", "DECIMATE").ratio = 0.3
bpy.ops.object.modifier_move_to_index(modifier="Decimate", index=0)
bpy.ops.object.modifier_apply(modifier="Decimate")

for material in bpy.data.materials:
    material.use_backface_culling = False

bpy.ops.export_scene.gltf(
    filepath=output_path,
    export_format="GLB",
    export_animations=False,
    export_morph_normal=False,
    export_try_sparse_sk=True,
    export_vertex_color="MATERIAL",
    export_image_format="WEBP",
    export_image_quality=88,
    export_lights=True,
)
