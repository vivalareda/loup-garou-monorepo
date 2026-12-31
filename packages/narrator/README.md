# The narrator

An old storyteller with a lantern, made in Blender 4.5. He narrates games on the
TV (`apps/tv`).

- `narrator.blend` - the character at rest, with the forest, lights and camera
- `narrator.glb` (not in git, made by `export_glb.py`) - the character alone, for a real-time renderer (three.js)
- `audio/` - the recording of every clip the game plays, as `<moment>/<clip>.mp3`;
  the dashboard and the TV app ship them, the local server checks they all exist
- `clips/` - what he does in a clip, and the text of every clip

## Making him say another clip

```bash
# 1. When each sound is said (needs uv and ffmpeg)
./lipsync.py voice.mp3 "Le texte exact, en français." clips/x.cues.json

# 2. Where he looks, leans and gestures: copy and edit an acting file.
#    {"beats": []} works too, he then only blinks, breathes and sways

# 3. Animate, then render
blender -b narrator.blend --python perform.py -- \
  clips/x.cues.json clips/x.acting.json voice.mp3 x.blend
```

After changing `narrator.blend`, export him again:

```bash
blender -b narrator.blend --python export_glb.py -- narrator.glb
```

## Face and rig

- Mouth shapes: the 15 `viseme_*` shape keys (Oculus names)
- Expressions: the 52 ARKit shapes (`jawOpen`, `eyeBlinkLeft`, ...)
- Bones: spine to head, both arms, both eyes, and the lantern. three.js drops
  the dot in names: `hand.R` becomes `handR`
- Beard, brows, teeth and tongue have their own copies of the shapes that move
  them: set a shape on every mesh that has it

## On a TV

[`apps/tv`](../../apps/tv) is a small Android TV app that narrates a game: type the room's code with
the remote and he says each line as the game asks for it, live with three.js. In
between he looks around. He takes over from the dashboard if it was narrating.

```sh
pnpm --filter tv build:apk   # needs a JDK and the Android tools in ~/Android/Sdk
adb connect <tv>:5555 && adb -s <tv>:5555 install -r apps/tv/build/narrator.apk
```

It joins the games of the server in `apps/tv/.env` (see `.env.example`).

While he narrates, up/down move the lips 20 ms later or earlier and Back twice
leaves the game. In the background the app leaves the game too, which then goes
on without a voice until it is opened again. After an hour with nothing to say it
quits the room, so that a TV left on doesn't keep it alive on the server.

The recordings are inside the app: build and install it again when they change.

- `export_tv.py` writes the optimized TV model (`apps/tv/web/narrator.glb`, ~40.6k tris,
  Cycles-baked albedo/AO/micro-bump textures, dense tapered-ribbon hair, split
  static/morphing skin & beard) and the 720p forest backdrop
- `./lipsync.py --all audio clips/texts.json ../../apps/tv/web/lipsync`
  lip-syncs every clip; run it again when a recording or its text changes
- `apps/tv/src/paint.js` uses a hybrid shader (full 6-term lighting per vertex on
  textured surfaces + per-pixel specular on eyes) holding ~59 fps at 960p and a
  locked 60 fps at 840p on the Sony BRAVIA (Mali-G52)

### Conjuring things on the TV

Each clip has its own acting file, `clips/<role>-<clip>.acting.json`, and
`apps/tv/build.sh` puts them in the app. Without one he improvises. Besides the
beats, some things only exist on the TV and `perform.py` ignores them:

- in a beat, `"palm": 1` turns his right palm up and `"flame": -0.6` dims the
  lantern
- `"effects": [{ "name", "cues", "lingers" }]` conjures things from
  `apps/tv/src/effects`. The cues are the seconds of the clip they follow. An effect that
  `lingers` stays after its clip. The next clip carries on with it by naming it,
  or clears it by leaving it out: the wolves watch until
  `werewolves/fall-asleep`
- the `reveal` effect turns over the cards of the dead. The game sends whose they
  are, and the `roles` of the acting file only serve to film it
  (`ROLES=SEER,WITCH`). `day/scapegoat-pays` and `day/idiot-is-pardoned` are
  always about the same card: the game sends none, and their acting files name
  it. Without a `burn` cue, the card stays whole: its player lives. Faces are in
  `card-faces.jpg`, or in a file of their own that `FACES` names
  (`apps/tv/src/effects/reveal.js`)
- `"sky": [{ "at", "over", "sun", "stars" }]` moves the sky, from night
  (`"sun": 0`) to day. It stays there for the next clips
- `"sounds": [{ "name", "at", "volume" }]` plays things from `sounds/` over his
  voice. One in a clip at most, and none in most of them: more was too much

Never show more than the voice says: everybody can see the TV.

`export_sky.py` renders the mask of the trees (`apps/tv/web/trees.png`) that
puts the sun, the stars and the wolves behind the forest.

Film clips as the TV shows them (needs chromium and ffmpeg):

```sh
pnpm --filter tv run preview lovers/wake-up /tmp/lovers.mp4
pnpm --filter tv run preview lovers/wake-up /tmp/still.jpg 2.4 6.5   # stills
pnpm --filter tv run preview werewolves/wake-up+werewolves/fall-asleep /tmp/turn.mp4
```

## Credits

Head and hands start from the MakeHuman base mesh, and the skin, eye, teeth and
tongue textures from its system assets, both CC0. The face shapes are the CC0
MakeHuman packs `faceunits01` and `visemes02`, by Mika Suominen. The sound
effects in `sounds/` were made with ElevenLabs, but for `card-turn` and
`heart-breaks`, which are synthesized.
