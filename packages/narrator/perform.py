"""Animates the narrator over one voice clip.

    blender -b narrator.blend --python perform.py -- \
        clips/x.cues.json clips/x.acting.json voice.mp3 out.blend

The cues come from lipsync.py. The acting file says where to look, lean,
gesture and smile, as beats: {from, to} in seconds of the clip, plus any of
  gaze [right, up]  head [down, tilt, turn]  (degrees, seen by the viewer)
  lean, gesture, lantern, lids  (0 to 1)
  in, out  (seconds to ease, default .4 and .5)
  any face shape key, e.g. browDown, mouthSmile (both sides at once)
Blinks, breathing, sway and emphasis on loud syllables are added on top.
"""

import json
import sys

import bpy
import numpy as np
from mathutils import Quaternion

FPS = 30
RATE = 240  # curves are computed at this rate, then sampled per frame
LEAD, TAIL = 0.4, 0.9  # silence before and after the voice

VOWELS = {"aa", "E", "I", "O", "U"}
# How far each mouth shape goes at full strength
REACH = {
    "PP": 1.0, "FF": 1.0, "SS": 0.75, "CH": 1.0, "DD": 0.60, "nn": 0.60,
    "kk": 0.45, "RR": 0.40, "aa": 1.0, "E": 0.95, "I": 0.95, "O": 1.1, "U": 1.15,
}

cues_path, acting_path, voice_path, output_path = sys.argv[sys.argv.index("--") + 1 :]
speech = json.load(open(cues_path))
beats = json.load(open(acting_path))["beats"]

objects, scene = bpy.data.objects, bpy.context.scene
face_keys = objects["Skin"].data.shape_keys.key_blocks

length = LEAD + speech["duration"] + TAIL
frame_count = int(length * FPS)
T = np.arange(0, length, 1 / RATE)
voice_time = T - LEAD


# ---- curve helpers

def ease(start, end, x):
    t = np.clip((x - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def smooth(values, seconds):
    n = max(1, int(seconds * RATE))
    kernel = np.hanning(n + 2)[1:-1]
    padded = np.pad(values, n, "edge")
    return np.convolve(padded, kernel / kernel.sum(), "same")[n:-n]


def sway(hz, seed):
    """Slow, never quite repeating motion between about -1 and 1."""
    return sum(
        np.sin(2 * np.pi * hz * m * T + seed * 7.3 * m + m) / m for m in (1, 1.7, 2.9)
    ) / 2.1


def window(start, end, fade_in, fade_out):
    rising = ease(start - fade_in, start, voice_time)
    return np.minimum(rising, 1 - ease(end, end + fade_out, voice_time))


env_time = np.arange(len(speech["env"])) * 0.04
loudness = smooth(np.interp(voice_time, env_time, speech["env"], 0, 0), 0.09)

shapes = {}


def add_shape(names, values):
    for name in names:
        shapes[name] = shapes.get(name, 0) + values


def both(name):
    return [name + "Left", name + "Right"]


# ---- mouth: each shape is reached just before its sound is heard

mouth = {viseme: np.zeros(len(T)) for viseme in REACH}

for cue in speech["cues"]:
    viseme = cue["v"]
    if viseme not in mouth:
        continue
    vowel = viseme in VOWELS
    start, end = cue["t"] - 0.02, cue["end"] - 0.02
    before, after = (0.075, 0.09) if vowel else (0.06, 0.055)
    shape = np.minimum(
        ease(start - before, start + 0.015, voice_time),
        1 - ease(end - 0.01, end + after, voice_time),
    )
    strength = REACH[viseme] * (cue["w"] if vowel else 1)
    mouth[viseme] = np.maximum(mouth[viseme], strength * shape)

# Lips that must touch (p, b, m, f, v) win over the vowels around them
closed = np.maximum(mouth["PP"], 0.85 * mouth["FF"])
consonants = np.maximum.reduce([mouth[v] for v in ("SS", "CH", "DD", "nn")])
for viseme in VOWELS:
    mouth[viseme] *= (1 - 0.96 * closed) * (1 - 0.35 * consonants)
for viseme in ("SS", "DD", "nn", "kk", "RR"):
    mouth[viseme] *= 1 - 0.9 * closed

share = 1 / np.maximum(1, sum(mouth.values()) / 1.12)
for viseme, values in mouth.items():
    add_shape(["viseme_" + viseme], smooth(values * share, 0.045))

jaw = 0.30 * mouth["aa"] + 0.16 * mouth["O"] + 0.13 * mouth["E"] + 0.05 * mouth["I"]
add_shape(["jawOpen"], smooth(jaw * share * (0.55 + 0.55 * loudness), 0.06))
add_shape(["mouthPucker"], smooth(0.30 * mouth["U"] + 0.12 * mouth["CH"], 0.06))
add_shape(both("mouthPress"), smooth(0.35 * mouth["PP"], 0.04))
teeth = 0.26 * mouth["aa"] + 0.30 * mouth["E"] + 0.22 * mouth["I"] + 0.25 * mouth["SS"]
add_shape(both("mouthUpperUp"), smooth(teeth * share, 0.06))

# ---- acting

pace = smooth(loudness, 0.55)
stress = smooth(np.maximum(0, smooth(loudness, 0.12) - pace), 0.12)

add_shape(["browInnerUp"], 0.12 + 0.55 * stress + 0.10 * pace)
add_shape(["browOuterUpLeft"], 0.10 + 0.45 * stress + 0.10 * ease(0.2, 0.6, sway(0.11, 3)))
add_shape(["browOuterUpRight"], 0.06 + 0.30 * stress)
add_shape(both("eyeSquint"), 0.22 + 0.10 * pace)
add_shape(both("mouthSmile"), np.full(len(T), 0.10))
add_shape(both("cheekSquint"), 0.08 * pace)

gaze, head = np.zeros((2, len(T))), np.zeros((3, len(T)))
moves = {name: np.zeros(len(T)) for name in ("lean", "gesture", "lantern", "lids")}

for beat in beats:
    weight = window(beat["from"], beat["to"], beat.get("in", 0.4), beat.get("out", 0.5))
    for name, value in beat.items():
        if name in ("from", "to", "in", "out", "palm", "flame"):  # the last two: TV only
            continue
        if name == "gaze":
            gaze += np.array(value)[:, None] * weight
        elif name == "head":
            head += np.array(value)[:, None] * weight
        elif name in moves:
            moves[name] += value * weight
        elif name in face_keys:
            add_shape([name], value * weight)
        elif name + "Left" in face_keys:
            add_shape(both(name), value * weight)
        else:
            raise SystemExit(f"{acting_path}: unknown move {name}")

random = np.random.default_rng(11)
blink = np.zeros(len(T))
at = 0.9
while at < length - 0.3:
    blink = np.maximum(blink, np.minimum(ease(at, at + 0.07, T), 1 - ease(at + 0.10, at + 0.24, T)))
    at += random.uniform(1.9, 4.6)

darts = np.zeros((2, len(T)))
at = 0
while at < length:
    darts[:, T >= at] = random.normal(0, (1.6, 1.0))[:, None]
    at += random.uniform(0.5, 1.7)

look_x, look_up = (smooth(g + smooth(d, 0.05), 0.08) for g, d in zip(gaze, darts))
lids = np.maximum(moves["lids"], blink)
add_shape(both("eyeBlink"), np.maximum(lids, 0.10 + np.clip(-look_up / 60, 0, 0.3)))
add_shape(both("eyeLookUp"), np.clip(look_up / 28, 0, 1))

# ---- write the curves

frames = np.arange(1, frame_count + 1)


def per_frame(values):
    return np.interp((frames - 1) / FPS, T, values)


def new_action(owner, name):
    animation = owner.animation_data_create()
    action = bpy.data.actions.new(name)
    animation.action = action
    animation.action_slot = action.slots.new(owner.id_type, name)
    return action


def write(action, path, values, index=0):
    curve = action.fcurves.new(path, index=index)
    curve.keyframe_points.add(frame_count)
    points = np.stack([frames, values], 1).ravel().astype(np.float32)
    curve.keyframe_points.foreach_set("co", points)
    curve.update()


for name in ("Skin", "Beard", "Brows", "Teeth", "Tongue"):
    keys = objects[name].data.shape_keys
    action = new_action(keys, "Talk " + name)
    for shape, values in shapes.items():
        if shape in keys.key_blocks:
            keys.key_blocks[shape].slider_max = 1.2
            write(action, f'key_blocks["{shape}"].value', per_frame(np.clip(values, 0, 1.15)))

rig = objects["Rig"]
body = new_action(rig, "Perform")
STILL = np.zeros(len(T))


def turn(bone, nod, tilt, yaw):
    """Rotates a bone around the world's axes, in degrees."""
    rest = rig.data.bones[bone].matrix_local.to_quaternion()
    rig.pose.bones[bone].rotation_mode = "QUATERNION"
    result = []
    for x, y, z in np.radians([per_frame(nod), per_frame(tilt), per_frame(yaw)]).T:
        world = Quaternion((0, 0, 1), z) @ Quaternion((1, 0, 0), x) @ Quaternion((0, 1, 0), y)
        local = np.array(rest.inverted() @ world @ rest)
        # q and -q are the same rotation: stay on the same side
        result.append(-local if result and local @ result[-1] < 0 else local)
    for i, values in enumerate(np.array(result).T):
        write(body, f'pose.bones["{bone}"].rotation_quaternion', values, i)


breath = np.sin(2 * np.pi * T / 3.6)
accent = stress * (1 + 0.3 * sway(0.4, 2))
lean, gesture = smooth(moves["lean"], 0.25), smooth(moves["gesture"], 0.2)
raised = smooth(moves["lantern"], 0.3)
nod, tilt, yaw = (smooth(h, 0.2) for h in head)

turn("spine", 0.5 * breath + 3 * lean + 0.5 * sway(0.09, 1), 0.5 * sway(0.07, 2), sway(0.08, 3))
turn("chest", -0.6 * breath + 3 * lean, 0.4 * sway(0.06, 5), 1.2 * sway(0.07, 8))
turn(
    "neck",
    1.5 * lean - 0.6 * breath + 0.8 * sway(0.17, 4) + 3.5 * accent,
    sway(0.13, 6) + 0.4 * tilt,
    0.45 * yaw + 1.2 * sway(0.11, 7),
)
turn(
    "head",
    nod + 4.5 * accent + 1.2 * sway(0.21, 9) - 1.5 * lean,
    0.6 * tilt + 1.8 * sway(0.15, 10),
    0.55 * yaw + 2.2 * sway(0.12, 12),
)
turn(
    "upperarm.R",
    -9 * gesture - 3 * accent + 1.2 * sway(0.13, 13),
    3 * gesture + sway(0.1, 14),
    -5 * gesture + 1.5 * sway(0.12, 15),
)
turn(
    "forearm.R",
    -9 * gesture - 7 * accent + 2 * sway(0.16, 16),
    2 * sway(0.2, 17),
    -9 * gesture + 3 * sway(0.14, 18),
)
turn(
    "hand.R",
    7 * gesture - 9 * smooth(accent, 0.2) + 3 * sway(0.22, 19),
    8 * gesture + 4 * sway(0.19, 20),
    -6 * gesture + 3 * sway(0.17, 21),
)

shoulder, elbow = sway(0.10, 22) - 5 * raised, sway(0.13, 23) - 7 * raised
turn("upperarm.L", shoulder, STILL, 0.8 * sway(0.09, 24))
turn("forearm.L", elbow, STILL, STILL)
turn("hand.L", 12 * raised - 0.6 * (shoulder + elbow), STILL, STILL)
# The lantern hangs from the hand: it stays upright and lags behind
drag = 0.12 * smooth(np.gradient(elbow + shoulder, 1 / RATE), 0.5)
swing = 2.6 * np.sin(2 * np.pi * 0.62 * T) * (0.6 + 0.4 * sway(0.07, 3))
turn(
    "lantern",
    swing + drag - 0.35 * (shoulder + elbow) - 2.7 * raised,
    2.2 * np.sin(2 * np.pi * 0.57 * T + 1),
    3 * sway(0.1, 2),
)
for side in "LR":
    turn("eye." + side, -look_up, STILL, look_x)

flame = objects["Lantern light"].data
flicker = flame.energy * (1 + 0.10 * sway(2.3, 3) + 0.07 * sway(5.1, 8))
write(new_action(flame, "Flicker"), "energy", per_frame(flicker))

# ---- camera: a slow push towards the face

camera = scene.camera
push = ease(0, length - 1.5, T)
distance, height = 2.95 - 0.50 * push, 1.56 + 0.05 * push
pitch = np.pi / 2 + np.arctan2(1.535 + 0.055 * push - height, distance)
move = new_action(camera, "Push in")
write(move, "location", per_frame(0.02 * (1 - push)), 0)
write(move, "location", per_frame(-distance), 1)
write(move, "location", per_frame(height), 2)
write(move, "rotation_euler", per_frame(pitch), 0)
write(new_action(camera.data, "Focus"), "dof.focus_distance", per_frame(distance - 0.16))

scene.frame_start, scene.frame_end = 1, frame_count
scene.render.fps = FPS
voice = bpy.data.sounds.load(voice_path)
voice.pack()
strips = scene.sequence_editor_create().sequences
strips.new_sound("Voice", voice_path, 1, round(1 + LEAD * FPS)).sound = voice

bpy.ops.wm.save_as_mainfile(filepath=output_path)
print(f"{frame_count} frames")
