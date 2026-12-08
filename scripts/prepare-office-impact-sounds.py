"""Bake the office material sprite. Run with Python 3 and ffmpeg; pass a source cache directory.

The small CC0 source downloads are cached outside the project. Nothing is fetched in-game.
"""
import array
import hashlib
import math
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from collections import namedtuple
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RATE = 44100
GAP = .06

# name, upstream source, SHA-256
SOURCES = {
    "breaking.zip": ("https://opengameart.org/sites/default/files/sfx_breaking_and_falling.zip",
                     "e6ee04d91c5f4d30cfda1260d2c9d1faf96fda36319287215fbd07bcb1a80451"),
    "paper.zip": ("https://opengameart.org/sites/default/files/RPGsounds_Kenney.zip",
                  "3ae398ad63e293f9c450bda22d5d81c3af69c74df66fc1400f33c012c0bbc231"),
    "shatter.wav": ("https://opengameart.org/sites/default/files/glass_breaking.wav",
                    "37d29069c885afe3f7ca639293fa679fb6511a6a1e54316f0e403e4493f502b3"),
    "snap.mp3": ("https://cdn.freesound.org/previews/869/869580_19115375-hq.mp3",
                 "85bb48ac613009ac78383db31cd45ef0369158874acde0cb0fa4be3303ea329f"),
    "snaps.mp3": ("https://cdn.freesound.org/previews/669/669657_8154780-hq.mp3",
                  "e7ff07e8fad5e007068edf82cb7898d881f195db9ad84fab3ca5b55b8b306dbf"),
    "drywall.mp3": ("https://cdn.freesound.org/previews/827/827432_6753194-hq.mp3",
                    "d4c3155ee4adc221668c59849704498d2ceb1140520a9bb8ac6949b832e7fdb5"),
    "tear.mp3": ("https://cdn.freesound.org/previews/343/343098_6114721-hq.mp3",
                 "61a0a4451a5434b01e849713eaa6c06f7bc881479885ca92fc5b29a9058cf11c"),
}

# Each row is one independent take. A layer can be delayed, mixed more quietly, or pitched.
Layer = namedtuple("Layer", "sound gain delay pitch start length lowpass", defaults=(1, 0, 1, 0, None, 18000))
L = Layer
TAKES = {
    "plaster": {
        "knock": (.42, [
            [L("drywall", start=1.77, length=.40, lowpass=1900), L("rock_hit_01", .27, pitch=.85)],
            [L("drywall", start=4.43, length=.42, lowpass=2600), L("hit_03", .29, pitch=.87)],
            [L("drywall", start=7.66, length=.43, lowpass=2300), L("wood_hit_01", .22, pitch=.78)],
        ]),
        "fracture": (1.12, [
            [L("drywall", start=3.21, length=.97), L("rock_breaking_01", .63, .018), L("rock_breaking_03", .28, .098)],
            [L("drywall", start=5.61, length=.94), L("rock_breaking_02", .66, .028)],
            [L("drywall", start=9.59, length=.91), L("rock_breaking_03", .56, .045), L("rock_falling_04", .27, .18)],
        ]),
    },
    "wood": {
        "knock": (.42, [[L("wood_hit_01")], [L("wood_hit_02")], [L("wood_hit_03")]]),
        "fracture": (.82, [
            [L("wood_hit_03", .6, pitch=.85), L("wood_breaking_03", 1, .008), L("wood_falling_01", .43, .130)],
            [L("wood_breaking_01", 1), L("wood_hit_02", .56, pitch=.77), L("wood_breaking_04", .53, .09)],
            [L("wood_breaking_02"), L("wood_falling_02", .56, .08), L("wood_breaking_03", .34, .19)],
        ]),
    },
    "glass": {
        "knock": (.50, [[L("glass_hit_01")], [L("glass_hit_02")], [L("glass_falling_03", pitch=1.13)]]),
        "fracture": (1.32, [
            [L("shatter"), L("hit_05", .38, lowpass=1900)],
            [L("glass_breaking_04"), L("glass_falling_02", .45, .11), L("hit_08", .48, lowpass=1800)],
            [L("glass_breaking_06"), L("glass_falling_04", .51, .07), L("hit_05", .36, pitch=.80, lowpass=1900)],
        ]),
    },
    "metal": {
        "knock": (.57, [[L("metal_hit_01")], [L("metal_hit_02")], [L("metal_hit_04")]]),
        "fracture": (1.08, [
            [L("metal_hit_02", .8, pitch=.78), L("metal_falling_02"), L("metal_falling_05", .42, .14)],
            [L("metal_hit_04", pitch=.75), L("metal_falling_01", .92, .035), L("metal_hit_06", .45, .09)],
            [L("metal_falling_04", .91, pitch=.75), L("metal_hit_05", .65), L("metal_falling_03", .52, .11)],
        ]),
    },
    "plastic": {
        "knock": (.35, [
            [L("hit_05", pitch=1.21, lowpass=6800)],
            [L("hit_08", pitch=1.29, lowpass=5800)],
            [L("hit_04", pitch=1.13, lowpass=7200)],
        ]),
        "fracture": (.78, [
            [L("snap", .97), L("hit_04", .63, pitch=.85, lowpass=2600), L("snap", .36, .13, 1.24)],
            [L("snaps", start=1.75, length=.47), L("hit_08", .62, pitch=.85), L("snap", .33, .17)],
            [L("snaps", start=6.60, length=.49), L("hit_05", .62, pitch=.81), L("snaps", .39, .12, 1.14, 1.75, .40)],
        ]),
    },
    "paper": {
        "knock": (.37, [[L("bookPlace1")], [L("bookPlace2")], [L("bookPlace3")]]),
        "fracture": (.64, [
            [L("tear", start=.19, length=.56), L("bookFlip3", .35, .065)],
            [L("bookFlip3", .56), L("tear", .88, .015, 1.24, .24, .44)],
            [L("tear", pitch=.88, start=.26, length=.46), L("bookFlip2", .41, .095, 1.13)],
        ]),
    },
}


def read_sources(cache):
    cache.mkdir(parents=True, exist_ok=True)
    samples = {}
    for name, (url, digest) in SOURCES.items():
        path = cache / name
        if not path.exists():
            request = urllib.request.Request(url, headers={"User-Agent": "office-foley/1"})
            with urllib.request.urlopen(request, timeout=45) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f"Unexpected download for {name}")
            path.write_bytes(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Source checksum mismatch for {path}")
        if path.suffix == ".zip":
            with zipfile.ZipFile(path) as archive:
                for item in archive.namelist():
                    if item.lower().endswith(".ogg"):
                        samples[Path(item).stem.removeprefix("bfh1_")] = archive.read(item)
        else:
            samples[path.stem] = path.read_bytes()
    return samples


def bake(cache):
    samples = read_sources(cache)

    @lru_cache(maxsize=None)
    def decode(name, pitch, lowpass):
        filters = f"highpass=f=38,lowpass=f={lowpass},asetrate={round(RATE * pitch)},aresample={RATE}"
        result = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-af",
                                 f"aresample={RATE},{filters}", "-ac", "1", "-f", "f32le", "pipe:1"],
                                input=samples[name], stdout=subprocess.PIPE, check=True)
        return array.array("f", result.stdout)

    def render(layers, duration):
        output = [0.] * round(duration * RATE)
        for sound, gain, delay, pitch, start, length, lowpass in layers:
            data = decode(sound, pitch, lowpass)
            first = round(start * RATE / pitch)
            end = len(data) if length is None else first + round(length * RATE / pitch)
            data = data[first:end]
            peak = max(map(abs, data))
            onset = next(i for i, sample in enumerate(data) if abs(sample) > peak * .032)
            data = data[max(0, onset - round(.002 * RATE)):]
            offset = round(delay * RATE)
            for i, sample in enumerate(data[:len(output) - offset]):
                output[offset + i] += gain * sample / peak
        # Preserve the strike and its recorded decay. Only taper the last 40ms where a take is clipped.
        peak = max(map(abs, output))
        return array.array("f", (.89 * math.tanh(1.12 * sample / peak) / math.tanh(1.12) *
                                 min(1., (i + 1) / 24, (len(output) - i - 1) / (.040 * RATE))
                                 for i, sample in enumerate(output)))

    bank = array.array("f")
    manifest = ["// Generated by scripts/prepare-office-impact-sounds.py.",
                "export const OFFICE_MATERIAL_CUES = {"]
    for material, groups in TAKES.items():
        manifest.append(f"  {material}: {{")
        for kind, (duration, takes) in groups.items():
            offsets = []
            for layers in takes:
                offsets.append(f"{len(bank) / RATE:.3f}")
                bank.extend(render(layers, duration))
                bank.extend([0.] * round(RATE * GAP))
            manifest.append(f"    {kind}: {{ offsets: [{', '.join(offsets)}], duration: {duration} }},")
        manifest.append("  },")
    manifest.append("} as const;")
    filename = ROOT / "public/audio/office-impacts.m4a"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
                    "-i", "pipe:0", "-c:a", "aac", "-b:a", "104k", "-movflags", "+faststart", str(filename)],
                   input=bank.tobytes(), check=True)
    (ROOT / "components/jobs/breakout/office-material-cues.ts").write_text("\n".join(manifest) + "\n")


if __name__ == "__main__":
    cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / "office-material-sources"
    bake(cache)
