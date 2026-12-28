#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "numpy", "torch", "transformers", "huggingface-hub",
#   "phonemizer-fork", "espeakng-loader",
# ]
# [tool.uv.sources]
# torch = { index = "pytorch-cpu" }
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
# ///
"""Turns a French narration clip and its text into timed mouth shapes.

    ./lipsync.py clip.mp3 "Les ombres s'allongent..." out.json
    ./lipsync.py --all ../../apps/dashboard/public/audio clips/texts.json ../../apps/tv/web/lipsync

espeak-ng turns the text into phonemes, which are then force-aligned against
the recording by a phoneme recogniser: the timing comes from the voice itself.
Needs ffmpeg. The first run downloads the recogniser (1.3 GB).

Output: {duration, text, score, cues, env}
  cues   one per phoneme: t/end (seconds), p (phoneme), v (mouth shape, the
         `viseme_<v>` shape key), w (how far to open, from the loudness)
  env    loudness every 40 ms, about 0 to 1.3
  score  mean log-probability of the alignment. Around -0.4 is good; far
         below that, the text probably doesn't match the recording.
"""

import argparse
import functools
import json
import os
import subprocess
import sys

import espeakng_loader
import numpy as np
import torch
from huggingface_hub import hf_hub_download
from phonemizer.backend import EspeakBackend
from phonemizer.backend.espeak.wrapper import EspeakWrapper
from phonemizer.separator import Separator
from transformers import AutoFeatureExtractor, Wav2Vec2ForCTC

MODEL = "facebook/wav2vec2-lv-60-espeak-cv-ft"
RATE = 16_000

PHONEMES_BY_VISEME = {
    "PP": "p b m",
    "FF": "f v",
    "SS": "s z",
    "CH": "ʃ ʒ tʃ dʒ",
    "DD": "t d",
    "nn": "n ɲ l",
    "kk": "k ɡ g ŋ",
    "RR": "ʁ r ʀ",
    "aa": "a ɑ ɑ̃ aː",
    "E": "ɛ e ɛ̃ œ̃ eː ɛː",
    "I": "i j iː",
    "O": "ɔ o ɔ̃ oː ɔː ø œ ə øː",
    "U": "u y w ɥ uː yː",
}
VISEME = {p: v for v, ps in PHONEMES_BY_VISEME.items() for p in ps.split()}
VOWELS = {"aa", "E", "I", "O", "U"}
# espeak symbols the recogniser spells differently
SAME_SOUND = {"ɡ": "g", "œ̃": "ɛ̃", "ʀ": "ʁ", "ɥ": "y"}


def read_audio(path):
    command = ["ffmpeg", "-v", "error", "-i", path]
    command += ["-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"]
    raw = subprocess.run(command, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def phonemes_of(text):
    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    backend = EspeakBackend(
        "fr-fr", with_stress=False, language_switch="remove-flags"
    )
    separator = Separator(phone=" ", word=" | ", syllable="")
    spoken = backend.phonemize([text], separator=separator)[0]
    return [p for p in spoken.replace("-", " ").split() if p != "|"]


@functools.cache
def recogniser():
    return (
        AutoFeatureExtractor.from_pretrained(MODEL),
        Wav2Vec2ForCTC.from_pretrained(MODEL).eval(),
    )


def log_probabilities(audio):
    extractor, model = recogniser()
    inputs = extractor(audio, sampling_rate=RATE, return_tensors="pt")
    with torch.no_grad():
        return torch.log_softmax(model(inputs.input_values).logits[0], -1).numpy()


def align(log_probs, tokens, blank):
    """CTC forced alignment: the (first, last + 1) frame of every token."""
    states = [blank]
    for token in tokens:
        states += [token, blank]

    frames, count = len(log_probs), len(states)
    score = np.full((frames, count), -1e9)
    came_from = np.zeros((frames, count), int)
    score[0, :2] = log_probs[0, states[:2]]

    for t in range(1, frames):
        for s in range(count):
            options = [(score[t - 1, s], s)]
            if s > 0:
                options.append((score[t - 1, s - 1], s - 1))
            # The blank between two different phonemes may be skipped
            if s > 1 and states[s] != blank and states[s] != states[s - 2]:
                options.append((score[t - 1, s - 2], s - 2))
            best = max(options)
            score[t, s] = best[0] + log_probs[t, states[s]]
            came_from[t, s] = best[1]

    s = count - 1 if score[-1, -1] > score[-1, -2] else count - 2
    path = [s]
    for t in range(frames - 1, 0, -1):
        s = came_from[t, s]
        path.append(s)
    path = np.array(path[::-1])

    spans = []
    for i in range(len(tokens)):
        at = np.flatnonzero(path == 2 * i + 1)
        spans.append((at[0], at[-1] + 1))
    return spans


def track(audio, text, vocabulary):
    """The mouth shapes of one clip, as described at the top of this file."""
    duration = len(audio) / RATE

    phonemes, tokens = [], []
    for phoneme in phonemes_of(text):
        symbol = phoneme if phoneme in vocabulary else SAME_SOUND.get(phoneme, phoneme[0])
        if symbol not in vocabulary:
            print(f"skipped unknown phoneme {phoneme}", file=sys.stderr)
            continue
        phonemes.append(phoneme)
        tokens.append(vocabulary[symbol])

    log_probs = log_probabilities(audio)
    frame = duration / len(log_probs)
    spans = align(log_probs, tokens, vocabulary["<pad>"])
    score = np.mean([log_probs[a:b, t].max() for (a, b), t in zip(spans, tokens)])

    # 20 ms steps, relative to the clip's own loud passages
    power = np.convolve(audio**2, np.ones(1600) / 1600, "same")
    loudness = np.sqrt(np.maximum(power, 0))[::320]
    loudness = np.clip(loudness / np.percentile(loudness, 92), 0, 1.3)

    cues = []
    for i, phoneme in enumerate(phonemes):
        start, stop = spans[i][0] * frame, spans[i][1] * frame
        following = spans[i + 1][0] * frame if i + 1 < len(spans) else stop + 0.12
        viseme = VISEME.get(phoneme, "sil")
        end = min(following, start + (0.22 if viseme in VOWELS else 0.11))
        window = loudness[int(start * 50) : max(int(start * 50) + 1, int(end * 50))]
        loud = float(window.max()) if len(window) else 0
        cues.append({
            "t": round(start, 3),
            "end": round(end, 3),
            "p": phoneme,
            "v": viseme,
            "w": round(min(1.15, 0.55 + 0.55 * loud), 2),
        })

    return {
        "duration": round(duration, 3),
        "text": text,
        "score": round(float(score), 2),
        "cues": cues,
        "env": [round(float(x), 2) for x in loudness[::2]],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("clip", help="a recording, or a folder of them with --all")
    parser.add_argument("text", help="exactly what is said, or a JSON of {clip: text}")
    parser.add_argument("output", help="the .json to write, or a folder with --all")
    parser.add_argument("--all", action="store_true", help="every clip of the JSON")
    args = parser.parse_args()

    vocabulary = json.load(open(hf_hub_download(MODEL, "vocab.json")))
    jobs = [(args.clip, args.text, args.output)]
    if args.all:
        jobs = [
            (f"{args.clip}/{name}.mp3", text, f"{args.output}/{name}.json")
            for name, text in json.load(open(args.text)).items()
        ]

    for clip, text, output in jobs:
        result = track(read_audio(clip), text, vocabulary)
        os.makedirs(os.path.dirname(output) or ".", exist_ok=True)
        with open(output, "w") as file:
            json.dump(result, file, ensure_ascii=False)
        print(f"{result['score']:.2f}  {len(result['cues'])} mouth shapes  {clip}", flush=True)


if __name__ == "__main__":
    main()
