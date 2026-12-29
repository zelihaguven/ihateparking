"""Seamless ground textures for the game: asphalt and pavement (colour, and height turned into normals + roughness), and where it is wet.

    python ground.py OUT        needs numpy and pillow
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

N = 1024
rng = np.random.default_rng(4)


def noise(lo, hi, fall=1.0):
    """Noise with waves between lo and hi per tile; it repeats without a seam."""
    f = np.hypot(*np.meshgrid(np.fft.fftfreq(N, 1 / N), np.fft.fftfreq(N, 1 / N))); a = np.where((f >= lo) & (f <= hi), 1 / np.maximum(f, 1) ** fall, 0)
    x = np.fft.ifft2(np.fft.fft2(rng.normal(size=(N, N))) * a).real; return (x - x.mean()) / x.std()


def save(out, name, colour, height, rough, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength; dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(dx)]); n /= np.linalg.norm(n, axis=2, keepdims=True); px = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    px(colour).resize((512, 512), Image.LANCZOS).save(out / f"{name}.webp", quality=80); px(n / 2 + .5).save(out / f"{name}_n.webp", quality=82)
    px(np.dstack([np.zeros_like(rough), rough, np.zeros_like(rough)])).resize((512, 512), Image.LANCZOS).save(out / f"{name}_r.webp", quality=80)


def asphalt(out):
    grain = noise(90, 420, .2); patchy = noise(1, 9, 1.2); cracks = np.abs(noise(2, 40, 1.35)); crack = np.clip(1 - cracks / .025, 0, 1) * (noise(1, 4) > .35)
    v = .115 + .016 * grain + .012 * patchy - .06 * crack; colour = np.dstack([v * .97, v * .97, v * 1.07]); save(out, "asphalt", colour, grain * .5 - crack * 3, np.clip(.62 + .06 * grain - .05 * patchy, 0, 1), .16)


def pavement(out):
    """Granite slabs, 8 x 16 to a tile, every other row moved half a slab."""
    y, x = np.mgrid[0:N, 0:N] / N; rows, cols = 16, 8; r = np.floor(y * rows); u = (x * cols + (r % 2) * .5) % cols; c = np.floor(u); fx, fy = u % 1, (y * rows) % 1
    edge = np.minimum(np.minimum(fx, 1 - fx) * 2, np.minimum(fy, 1 - fy)); joint = np.clip(1 - edge / .035, 0, 1); tone = rng.normal(size=(rows, cols))[r.astype(int), c.astype(int)]; tilt = rng.normal(size=(rows, cols))[r.astype(int), c.astype(int)]
    grain = noise(60, 420, .3); dirt = noise(1, 12, 1.1); v = .30 + .035 * tone + .018 * grain + .02 * dirt; v = v * (1 - .65 * joint)
    save(out, "pavement", np.dstack([v, v * .97, v * 1.02]), grain * .25 - joint * 5 + tilt * (fx - .5) * 1.5, np.clip(.60 + .05 * grain + .05 * tone, 0, 1), .14)


def cobble(out):
    """Small granite cubes, 28 x 28 to a tile, every row moved half a stone and worn round."""
    y, x = np.mgrid[0:N, 0:N] / N; k = 28; wobble = noise(2, 14, .6) * .06; r = np.floor(y * k) % k; u = (x * k + (r % 2) * .5 + wobble) % k; c = np.floor(u) % k; fx, fy = u % 1, (y * k) % 1; at = (r.astype(int), c.astype(int))
    edge = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy)); joint = np.clip(1 - edge / .09, 0, 1); round_ = np.sqrt(np.clip(edge / .32, 0, 1)); tone = rng.normal(size=(k, k))[at]; low = rng.normal(size=(k, k))[at]; grain = noise(90, 420, .3); dirt = noise(1, 9, 1.1)
    v = (.17 + .028 * tone + .012 * grain + .014 * dirt) * (1 - .6 * joint); save(out, "cobble", np.dstack([v, v * .97, v * 1.04]), round_ * 7 + low * .5 + grain * .2, np.clip(.50 + .05 * tone + .3 * joint, 0, 1), .13)


def water(out):
    h = noise(3, 60, 1.5); save(out, 'water', np.full((N, N, 3), .5), h, np.full((N, N), .3), 2.6); (out / 'water.webp').unlink(); (out / 'water_r.webp').unlink()


def wet(out):
    a = noise(1, 7, 1.0) + .22 * noise(6, 40, 1.0); Image.fromarray((np.clip(.5 + a * .27, 0, 1) * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(out / "wet.webp", quality=80)


if __name__ == "__main__":
    out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); asphalt(out); pavement(out); water(out); wet(out); cobble(out)
