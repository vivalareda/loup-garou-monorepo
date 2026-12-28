"""Exports where the trees of his forest are, so that the TV can paint another sky.

    blender -b narrator.blend --python export_sky.py -- ../../apps/tv/web/trees.png

Black is sky, and trees get brighter as they get closer.
"""
import sys

import bpy

out = sys.argv[sys.argv.index("--") + 1]
scene = bpy.context.scene
near = {"Firs 1": 1.0, "Firs 2": 0.6, "Firs 3": 0.35, "Firs 4": 0.18}

for thing in scene.objects:
    if thing.type == "LIGHT":
        thing.hide_render = True
    if thing.type != "MESH":
        continue
    if thing.name not in near and thing.name != "Sky":
        thing.hide_render = True
        continue
    flat = bpy.data.materials.new("Flat " + thing.name)
    flat.use_nodes = True
    nodes = flat.node_tree.nodes
    nodes.clear()
    light = nodes.new("ShaderNodeEmission")
    light.inputs["Color"].default_value = (*[near.get(thing.name, 0)] * 3, 1)
    output = nodes.new("ShaderNodeOutputMaterial")
    flat.node_tree.links.new(light.outputs[0], output.inputs["Surface"])
    thing.data.materials.clear()
    thing.data.materials.append(flat)

scene.use_nodes = False
scene.world = None
scene.render.use_compositing = False
scene.render.dither_intensity = 0
scene.cycles.samples = 24
scene.cycles.use_denoising = False
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "BW"
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
