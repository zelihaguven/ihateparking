"""Cut the game's sounds out of real recordings.

    python tools/game_art/sounds.py RECORDINGS game/sound

All recordings are CC0 clips of FSD50K (Fonseca et al., 2022). RECORDINGS holds them as <id>.wav, from
https://huggingface.co/datasets/Fhrozen/FSD50k. Needs numpy and ffmpeg. Prints the length of every loop
for the table in game/sound.js.
"""

import subprocess
import sys
from pathlib import Path

import numpy as np

SR = 44100
SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])


def read(clip, start=0.0, end=None):
    wave = subprocess.run(["ffmpeg", "-v", "error", "-i", str(SRC / f"{clip}.wav"), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(wave, np.float32).astype(np.float64)
    return x[int(start * SR) : None if end is None else int(end * SR)]


def band(x, low=0, high=SR):
    f = np.fft.rfftfreq(len(x), 1 / SR)
    keep = 1 / (1 + (low / np.maximum(f, 1e-3)) ** 4) / (1 + (f / high) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * keep, len(x))


def thin(x, below=130, db=-14):
    """Turn the lowest tones down: small speakers cannot play them and headphones only boom."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * (1 - (1 - 10 ** (db / 20)) / (1 + (f / below) ** 4)), len(x))


def level(x, db):
    """The same loudness to the ear (A-weighting) for everything, and no sample above -1 dB."""
    f = np.fft.rfftfreq(len(x), 1 / SR) ** 2
    ear = 1.26 * 12194**2 * f**2 / ((f + 20.6**2) * np.sqrt((f + 107.7**2) * (f + 737.9**2)) * (f + 12194**2))
    x = x * 10 ** (db / 20) / np.sqrt(np.mean(np.fft.irfft(np.fft.rfft(x) * ear, len(x)) ** 2))
    return np.tanh(x / 0.89) * 0.89


def edges(x, fade_in=0.004, fade_out=0.05):
    a, b = int(fade_in * SR), int(fade_out * SR)
    x = x.copy()
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b) ** 2
    return x


def save(name, x, rate):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-b:a", rate, str(OUT / f"{name}.mp3")], input=x.astype(np.float32).tobytes(), check=True)


def loop(name, x, seconds, fade, rate="80k", near=None):
    """Blend the end into the start. With `near` the length moves by up to that much, to where the two fit best."""
    n, f = int(seconds * SR), int(fade * SR)
    if near:
        tries = range(n - int(near * SR), min(n + int(near * SR), len(x) - f))
        n = max(tries, key=lambda k: np.corrcoef(x[:f:3], x[k : k + f : 3])[0, 1])
    t = np.linspace(0, np.pi / 2, f)
    up, down = (np.sin(t) ** 2, np.cos(t) ** 2) if near else (np.sin(t), np.cos(t))  # alike waves add up, noises do not
    y = np.concatenate([x[:f] * up + x[n : n + f] * down, x[f:n]])
    pad = int(0.1 * SR)  # the player loops inside the file, away from the silence that MP3 adds
    save(name, np.concatenate([y[-pad:], y, y[: 2 * pad]]), rate)
    print(f"{name}: {len(y) / SR:.4f} s, end meets start: {np.corrcoef(x[:f], x[n:n + f])[0, 1]:.2f}")


def even(x, window=0.25):
    """Take slow swells out of a recording that has to loop."""
    n = int(window * SR)
    loud = np.sqrt(np.convolve(x**2, np.ones(n) / n, "same"))
    return x / np.maximum(loud, loud.max() * 0.05)


OUT.mkdir(parents=True, exist_ok=True)
# one engine at three speeds: 27.9, 67 and 85 strokes a second
loop("idle", level(thin(read(401552)), -24), 2.6, 0.2, near=0.2)
loop("mid", level(thin(level(read(401555), -24) + level(read(401547), -26)), -22), 2.4, 0.2, near=0.2)
loop("high", level(thin(even(read(401551), 0.4)), -21), 1.7, 0.2, near=0.1)
save("start", edges(level(thin(read(401558)), -22), 0.01, 0.9), "80k")
loop("road", level(thin(even(read(362938, 1, 11))), -24), 6, 1)
loop("skid", level(band(read(426021, 0.25, 1.35), 350), -19), 0.85, 0.2)
save("pass", edges(level(band(read(237338, 18.1, 20.1), 60), -18), 0.5, 0.8), "80k")
crash = read(420356, 0, 1.3)
hit = read(426021, 1.38, 2.9)[: len(crash)]
save("crash", edges(level(crash / np.abs(crash).max() + 0.8 * hit / np.abs(hit).max(), -15), 0.001, 0.7), "96k")
loop("city", level(band(read(212146, 1, 19), 70), -27), 16, 1.5, "64k")
loop("rain", level(level(band(read(369492, 0, 13), 250), -20) + level(band(read(420469, 12, 25), 180), -24), -24), 10, 1.5)
loop("wiper", level(band(read(50903), 60), -26), 7.8, 0.3, "64k", near=0.3)
save("handbrake", edges(level(read(200974, 0.15, 1.12), -20), 0.004, 0.1), "80k")
save("lock", edges(level(band(read(396137, 5.72, 6.25), 400), -21), 0.004, 0.2), "80k")
save("meow", edges(level(read(110010), -18), 0.02, 0.05), "64k")
for name, clip, a, b in [("horn1", 331542, 5.75, 7.75), ("horn2", 125520, 4.4, 5.7), ("horn3", 431841, 1.82, 2.6)]:
    x = read(clip, a, b)
    save(name, edges(level(band(x, 200), -18), 0.004, 0.12), "80k")
