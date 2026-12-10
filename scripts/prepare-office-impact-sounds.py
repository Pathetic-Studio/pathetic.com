"""Bake the office material sprite. Run with Python 3 and ffmpeg; pass a source cache directory.

The small CC0 source downloads are cached outside the project. Nothing is fetched in-game.
"""
import array
import hashlib
import math
import random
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
    "arc.mp3": ("https://cdn.freesound.org/previews/367/367456_6750383-hq.mp3",
                "3cb2d2d48db42f1b5fb579cf2a81077edc9a9dabf03b10029375cc5a1a94e813"),
    "flash.mp3": ("https://cdn.freesound.org/previews/367/367451_6750383-hq.mp3",
                  "987635b267df3c275a9ac55cdbad0d8d2592764828a351d04f8a404f9f6a2475"),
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
    "bonks.mp3": ("https://cdn.freesound.org/previews/851/851249_13695398-hq.mp3",
                  "6e8f5be74c4877a50e4ac7e5f68fee80b1a040bb97e79c4b8a1e603f691a147a"),
    "wings.mp3": ("https://cdn.freesound.org/previews/611/611106_1629501-hq.mp3",
                  "bc9472a915106bbfcd15f6e977bfc3fac1fa770639e23a20559f1ed43bb5b7b0"),
    "coo.mp3": ("https://cdn.freesound.org/previews/649/649390_1629501-hq.mp3",
                "8df78072e788a125b98392081f72db84785e762aad621aaa46193c9e7a9bceed"),
    "desk.mp3": ("https://cdn.freesound.org/previews/443/443289_5025395-hq.mp3",
                 "ecf6800003413788122555a84b649ba80544cac75a93a5caa4e0fb5f056bbbc4"),
    "cushion.mp3": ("https://cdn.freesound.org/previews/593/593948_723858-hq.mp3",
                    "52bd5aeca8084a47d90102b8dfcff09bc2a5451cc045532272122c2c09ad03f4"),
    "splinter.mp3": ("https://cdn.freesound.org/previews/400/400645_706234-hq.mp3",
                     "dfd30c5b5513e24fe2c2a059cabcef525695d5ca26f37174802a0b9320f76900"),
    "rodent.mp3": ("https://cdn.freesound.org/previews/727/727114_15781963-hq.mp3",
                   "db10383e2a84c1018c5ee89a42ab5b2b562e5fc54a517dff5c1cacc994851ad4"),
    "slap.mp3": ("https://cdn.freesound.org/previews/570/570787_9111351-hq.mp3",
                 "fa9b50b984506bdeb54012421070933bde8c96e2c9596ad48bbdc143274521e6"),
    "splat.mp3": ("https://cdn.freesound.org/previews/495/495118_2723982-hq.mp3",
                  "626d0a6691406d7a3ccab18db7fb54beaefd2e3b0969975757a99a61182d510f"),
    "tomato.mp3": ("https://cdn.freesound.org/previews/271/271666_5158123-hq.mp3",
                   "8feb83dfab5fd71c7002fb8c7777a7e4c80d1e6b2b96a99ffc52e32a173101db"),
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
        "knock": (.42, [[L("desk", start=start, length=.40)] for start in (7.39, 14.42, 17.45)]),
        "fracture": (.82, [
            [L("desk", start=14.42, length=.35), L("splinter", .85, .018, .97, 69.99, .67)],
            [L("desk", start=5.11, length=.32), L("splinter", .91, .025, 1.02, 72.12, .68)],
            [L("desk", start=8.46, length=.34), L("splinter", .88, .020, .94, 57.93, .69)],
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
    "casing": {
        # Short knocks taken from different parts of a hollow injection-moulded bin.
        "knock": (.40, [[L("bonks", pitch=pitch, start=start, length=.33)]
                        for start, pitch in ((3.40, .92), (4.23, .86), (5.12, 1.02))]),
        "fracture": (.63, [
            [L("bonks", start=3.40, length=.34, pitch=.94), L("snap", .70, .024), L("bonks", .30, .16, 1.21, 1.1, .24)],
            [L("bonks", start=4.25, length=.34, pitch=.84), L("snaps", .64, .038, 1.14, 1.75, .32), L("snap", .22, .22, 1.31)],
            [L("bonks", start=5.13, length=.38), L("snaps", .68, .015, 1.02, 6.6, .40), L("bonks", .26, .18, 1.17, 3.4, .27)],
        ]),
    },
    "partition": {
        # A padded core takes most of the blow. The rail rattles briefly as the frame opens.
        "knock": (.40, [[L("cushion", start=start, length=.30, pitch=.94, lowpass=3700),
                         L("desk", .20, .01, .85, 8.46, .30, 1150)] for start in (1.35, 3.69, 6.99)]),
        "fracture": (.76, [
            [L("cushion", start=1.35, length=.32), L("tear", .56, .035, .77, .20, .37, 2900), L("metal_falling_02", .18, .12, .89, length=.40, lowpass=3200)],
            [L("cushion", start=3.69, length=.34), L("tear", .49, .022, .89, .27, .42, 3100), L("metal_falling_05", .21, .11, .89, length=.42, lowpass=3500)],
            [L("cushion", start=6.99, length=.30), L("tear", .60, .027, .79, .32, .35, 2850), L("metal_falling_01", .18, .15, .84, length=.40, lowpass=3200)],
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
        highpass = 1450 if name == "rodent" else 38
        filters = f"highpass=f={highpass},lowpass=f={lowpass},asetrate={round(RATE * pitch)},aresample={RATE}"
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
    # The squeak follows the initial glass transient. The teleport starts with a
    # fast rising whine, then the arc sputters out. Both use the existing mixer.
    def discharge(duration):
        rng = random.Random(1284)
        pcm = array.array("f")
        phase = 0.
        crackles = (.102, .123, .168, .211, .266, .338)
        for i in range(round(duration * RATE)):
            t = i / RATE
            charge = min(1., t / .102)
            frequency = 350 * (5.8 ** charge) * math.exp(-9 * max(0., t - .109))
            phase += math.tau * frequency / RATE
            tone = math.sin(phase) + .28 * math.sin(phase * 2)
            whine = .22 * charge ** 1.8 * math.exp(-18 * max(0., t - .102)) * tone
            sparks = sum(math.exp(-128 * (t - at)) for at in crackles if t >= at)
            arc = sparks * (.58 * rng.uniform(-1, 1) + .20 * math.sin(phase * .5))
            pcm.append(math.tanh(1.55 * (whine + arc)) * min(1., (duration - t) / .045))
        return pcm

    manifest.append("\nexport const CRT_RAT_CUES = {")
    for kind, sample in (
        ("reveal", render([L("rodent", delay=.12, start=4.49, length=.78, lowpass=9200)], .90)),
        ("teleport", discharge(.46)),
    ):
        manifest.append(f"  {kind}: {{ offsets: [{len(bank) / RATE:.3f}], duration: {len(sample) / RATE:.2f} }},")
        bank.extend(sample)
        bank.extend([0.] * round(RATE * GAP))
    manifest.append("} as const;")
    filename = ROOT / "public/audio/office-impacts.m4a"
    manifest.append("\nexport const PIZZA_CUES = {")
    for kind, duration, takes in (
        ("pepperoni", .19, [
            [L("splat", pitch=1.46, start=.07, length=.18), L("tomato", .22, .014, 1.40, .084, .12)],
            [L("slap", pitch=1.40, start=.55, length=.18), L("splat", .37, .006, 1.49, .09, .12)],
            [L("splat", pitch=1.61, start=.074, length=.21), L("tomato", .29, .011, 1.31, .12, .13)],
        ]),
        ("slice", .44, [
            [L("slap", 1, 0, .88, .55, .36, 5700), L("splat", .60, .013, .78, .07, .29), L("tomato", .47, .040, .88, .061, .32)],
            [L("splat", 1, 0, .76, .07, .36, 5850), L("slap", .75, .014, .83, .55, .24), L("tomato", .39, .041, .94, .068, .32)],
            [L("slap", 1, 0, .81, .55, .33, 5500), L("tomato", .60, .020, .88, .042, .33), L("splat", .49, .012, .83, .08, .28)],
        ]),
    ):
        offsets = []
        for layers in takes:
            offsets.append(f"{len(bank) / RATE:.3f}")
            bank.extend(render(layers, duration))
            bank.extend([0.] * round(RATE * GAP))
        manifest.append(f"  {kind}: {{ offsets: [{', '.join(offsets)}], duration: {duration} }},")
    manifest.append("} as const;")
    # The lab flash strikes once. Under it, two passes from a recorded Jacob's
    # ladder swell and hiss out of phase, over a low transformer and short arcing spits.
    beam_length, ignition = 4.4, .24
    manifest.append(f"\nexport const STAR_BEAM_CUE = {{ offset: {len(bank) / RATE:.3f}, ignition: {ignition}, duration: {beam_length} }} as const;")
    slow = decode("arc", .78, 7800)[round(3.3 * RATE):]
    bright = decode("arc", 1.24, 10500)[round(5.4 * RATE):]
    flash = render([L("flash", start=.045, length=.16, lowpass=9700)], .16)
    loop = array.array("f")
    sparks = random.Random(367456)
    next_spark = 0
    ring_phase = ring_hz = ring_level = hiss = 0.
    for i in range(round(beam_length * RATE)):
        t = i / RATE
        if i >= next_spark:
            next_spark = i + round(RATE * sparks.uniform(.029, .139))
            ring_hz = sparks.uniform(1100, 2700)
            ring_level = sparks.uniform(.15, .38)
            ring_phase = 0.
        ring_phase += math.tau * ring_hz / RATE
        ring_hz *= .99965
        ring_level *= .9962
        hiss += .59 * (sparks.uniform(-1, 1) - hiss)
        spit = ring_level * (.59 * math.sin(ring_phase) + .95 * hiss)
        phase = math.tau * 83 * t + .36 * math.sin(math.tau * 3.7 * t)
        transformer = .10 * math.tanh(2.8 * math.sin(phase)) + .057 * math.sin(phase * 2)
        current = 3.65 * slow[i] + 2.35 * bright[i] + transformer + spit
        strike = flash[i] if i < len(flash) else 0.
        loop.append(.91 * math.tanh(current * 1.32 + .96 * strike))
    # Land precisely on the source just before the sustain loop starts. The
    # overlapping segment contains no ignition transient, even after AAC decoding.
    overlap = round(.058 * RATE)
    entry = round(ignition * RATE)
    for i in range(overlap):
        mix = .5 - .5 * math.cos(math.pi * i / (overlap - 1))
        loop[-overlap + i] = (1 - mix) * loop[-overlap + i] + mix * loop[entry - overlap + i]
    bank.extend(loop)
    bank.extend(loop[entry:entry + round(.025 * RATE)])
    bank.extend([0.] * round(RATE * GAP))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
                    "-i", "pipe:0", "-c:a", "aac", "-b:a", "104k", "-movflags", "+faststart", str(filename)],
                   input=bank.tobytes(), check=True)
    (ROOT / "components/jobs/breakout/office-material-cues.ts").write_text("\n".join(manifest) + "\n")

    # Two complete calls from the same pigeon, with a little feather noise as it passes.
    bird = array.array("f")
    for duration, layers in (
        (1.55, [L("coo", delay=.12, start=0, length=1.00, lowpass=5300),
                L("wings", .13, start=.04, length=1.50, lowpass=6400)]),
        (1.55, [L("coo", delay=.18, start=2.93, length=1.20, lowpass=5300),
                L("wings", .11, pitch=.95, start=.16, length=1.42, lowpass=5900)]),
        (.41, [L("bookPlace2", pitch=.88, lowpass=2300), L("cloth4", .64, .009, 1.20), L("wings", .22, .050, 1.08, .44, .21)]),
        (.41, [L("bookClose", pitch=.89, lowpass=2600), L("clothBelt", .60, .014, 1.12), L("wings", .28, .043, 1.08, .63, .23)]),
    ):
        bird.extend(render(layers, duration))
        bird.extend([0.] * round(RATE * GAP))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
                    "-i", "pipe:0", "-ar", "32000", "-c:a", "aac", "-b:a", "80k", "-movflags", "+faststart",
                    str(ROOT / "public/audio/breakout-pigeon.m4a")], input=bird.tobytes(), check=True)


if __name__ == "__main__":
    cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / "office-material-sources"
    bake(cache)
