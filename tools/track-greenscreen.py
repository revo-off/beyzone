"""Follows the green screen of the editable GIFs, for the Gif Maker.

usage:  python tools/track-greenscreen.py [ids] [--preview <folder>]
needs:  pip install pillow numpy

Reads ressources/editable/catalog.json and writes, for each entry,
ressources/editable/tracks/<id>.json:
  key       colour of the green screen
  original  the same GIF without green screen (used by the "transparent" option)
  size      reference width/height of the zone, in GIF pixels
  shape     outline of the zone, in 0..1 coordinates of that reference rectangle
  start     first frame showing the green screen: imported animations begin there
  frames    one [centerX, centerY, width, height, angle] per frame, null = no zone
Without ids: the whole catalog. Normally run by update-resources.bat.
--preview also saves one picture per GIF with the tracked rectangle drawn on it.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageSequence

FOLDER = Path(__file__).resolve().parent.parent / "ressources" / "editable"
ANGLES = [math.radians(a / 2) for a in range(-60, 61)]  # -30..30 degrees


def greenness(rgb):
    return rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2])


def main_blobs(mask):
    """Keeps the biggest connected area (and big pieces cut off by an object)."""
    seen = np.zeros(mask.shape, bool)
    blobs = []
    height, width = mask.shape
    for y, x in zip(*np.nonzero(mask)):
        if seen[y, x]:
            continue
        stack, blob = [(y, x)], []
        seen[y, x] = True
        while stack:
            cy, cx = stack.pop()
            blob.append((cx, cy))
            for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                if 0 <= ny < height and 0 <= nx < width and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        blobs.append(blob)
    if not blobs:
        return None
    biggest = max(len(b) for b in blobs)
    if biggest < 12:
        return None
    return np.array([p for b in blobs if len(b) >= biggest * .2 for p in b], float)


def rotate(points, angle):
    """Coordinates of the points in axes turned by `angle`."""
    c, s = math.cos(angle), math.sin(angle)
    return np.stack([points[:, 0] * c + points[:, 1] * s, points[:, 1] * c - points[:, 0] * s], 1)


def unrotate(u, v, angle):
    c, s = math.cos(angle), math.sin(angle)
    return u * c - v * s, u * s + v * c


def corners(points):
    """The 4 corners of every pixel, so extents include the full pixels."""
    return np.concatenate([points + d for d in ((0, 0), (1, 0), (0, 1), (1, 1))])


def smallest_rect(points):
    best = None
    for angle in ANGLES:
        r = rotate(points, angle)
        low, high = r.min(0), r.max(0)
        area = np.prod(high - low)
        if best is None or area < best[0]:
            best = (area, angle, low, high)
    _, angle, low, high = best
    cx, cy = unrotate(*((low + high) / 2), angle)
    return [cx, cy, high[0] - low[0], high[1] - low[1], angle]


def convex_hull(points):
    pts = sorted(set(map(tuple, points)))

    def half(seq):
        out = []
        for p in seq:
            while len(out) >= 2 and ((out[-1][0] - out[-2][0]) * (p[1] - out[-2][1])
                                     - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0])) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]

    return np.array(half(pts) + half(reversed(pts)), float)


def median_filter(values, size):
    """Median of each value and its neighbours (size odd), the ends repeated."""
    half = size // 2
    padded = np.concatenate([np.repeat(values[:1], half, 0), values, np.repeat(values[-1:], half, 0)])
    return np.stack([np.median(padded[i:i + size], 0) for i in range(len(values))])


def gauss_filter(values, sigma):
    """Gaussian smoothing of a series (one row per frame), the ends repeated."""
    half = int(math.ceil(sigma * 3))
    kernel = np.exp(-0.5 * (np.arange(-half, half + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    padded = np.concatenate([np.repeat(values[:1], half, 0), values, np.repeat(values[-1:], half, 0)])
    return np.stack([(padded[i:i + len(kernel)] * kernel[:, None]).sum(0) for i in range(len(values))])


def steady(rects, points, ref_w, ref_h):
    """Makes the zone steady. Fitting the smallest rectangle on each frame alone makes it shake, and
    turn suddenly when the zone is a round shape (any angle fits almost as well). So: the angle is
    smoothed over the frames (a median to drop the jumps, then a soft average), each rectangle is
    fitted again with that angle, then its centre and size are smoothed too.
    rects: one [cx, cy, w, h, angle] per frame (None = no zone). points: the green pixels of the
    frames whose zone is entirely in the picture (None otherwise)."""
    out = list(rects)
    i = 0
    while i < len(out):
        if out[i] is None:
            i += 1
            continue
        j = i
        while j < len(out) and out[j] is not None:
            j += 1
        run = list(range(i, j))  # the frames i..j-1 have a zone
        if len(run) >= 3:
            angles = np.array([[out[k][4]] for k in run])
            angles = gauss_filter(median_filter(angles, 7), 2.5)
            fitted = []
            for n, k in enumerate(run):
                angle = float(angles[n][0])
                cx, cy, w, h, _ = out[k]
                if points[k] is not None:
                    r = rotate(corners(points[k]), angle)
                    low, high = r.min(0), r.max(0)
                    cx, cy = unrotate(*((low + high) / 2), angle)
                    scale = max((high[0] - low[0]) / ref_w, (high[1] - low[1]) / ref_h)
                    w, h = ref_w * scale, ref_h * scale
                fitted.append([cx, cy, w, h])
            soft = gauss_filter(median_filter(np.array(fitted), 3), 1.3)
            for n, k in enumerate(run):
                out[k] = [*map(float, soft[n]), float(angles[n][0])]
        i = j
    return out


def track(entry):
    gif = Image.open(FOLDER / entry["file"])
    width, height = gif.size
    frames = [np.array(f.convert("RGB"), int) for f in ImageSequence.Iterator(gif)]
    stop = entry.get("stopFrame", len(frames))

    # 1. green pixels of each frame
    found = []
    for i, rgb in enumerate(frames):
        mask = (greenness(rgb) > 90) & (rgb[..., 1] > 150)
        found.append(main_blobs(mask) if i < stop else None)

    def clipped(points):
        """Which image borders the zone touches: left, top, right, bottom."""
        low, high = points.min(0), points.max(0)
        return low[0] <= 1, low[1] <= 1, high[0] >= width - 2, high[1] >= height - 2

    # 2. reference frame: the biggest zone that is entirely inside the picture
    candidates = [i for i, p in enumerate(found) if p is not None and not any(clipped(p))]
    if not candidates:
        candidates = [i for i, p in enumerate(found) if p is not None]
    if not candidates:
        raise SystemExit(f"{entry['file']}: no green screen found")
    ref = max(candidates, key=lambda i: len(found[i]))
    ref_rect = smallest_rect(corners(found[ref]))
    ref_w, ref_h = ref_rect[2], ref_rect[3]

    key_pixels = frames[ref][found[ref][:, 1].astype(int), found[ref][:, 0].astype(int)]
    key = [int(v) for v in np.median(key_pixels, 0)]

    # 3. one rectangle per frame, always with the reference proportions
    rects, previous = [], None
    whole = []  # the green pixels of the frames whose zone is entirely in the picture
    for i, points in enumerate(found):
        rect = None
        whole.append(points if points is not None and not any(clipped(points)) else None)
        if points is None:
            # fading out: still faintly green where it was just before
            if previous and i < stop:
                cx, cy, w, h, _ = previous
                x0, x1 = int(max(cx - w / 3, 0)), int(min(cx + w / 3, width))
                y0, y1 = int(max(cy - h / 3, 0)), int(min(cy + h / 3, height))
                area = greenness(frames[i][y0:y1, x0:x1])
                if area.size and np.mean(area > 25) > .5:
                    rect = previous
        else:
            sides = clipped(points)
            if not any(sides):
                cx, cy, w, h, angle = smallest_rect(corners(points))
                scale = max(w / ref_w, h / ref_h)
                rect = [cx, cy, ref_w * scale, ref_h * scale, angle]
            else:
                # Partly out of the picture: keep the last size (grow it if the
                # visible part is bigger) and stick to the edges that are visible
                base = previous or ref_rect
                angle = base[4]
                r = rotate(corners(points), angle)
                low, high = r.min(0), r.max(0)
                scale = max(1, (high[0] - low[0]) / base[2], (high[1] - low[1]) / base[3])
                size = (base[2] * scale, base[3] * scale)
                centre = []
                for axis, (cut_low, cut_high) in enumerate(((sides[0], sides[2]), (sides[1], sides[3]))):
                    if cut_high and not cut_low:
                        centre.append(low[axis] + size[axis] / 2)
                    elif cut_low and not cut_high:
                        centre.append(high[axis] - size[axis] / 2)
                    else:
                        centre.append((low[axis] + high[axis]) / 2)
                cx, cy = unrotate(*centre, angle)
                rect = [cx, cy, size[0], size[1], angle]
        rects.append(rect)
        previous = rect or previous

    # 3b. steady zone (no shaking, no sudden turns)
    rects = steady(rects, whole, ref_w, ref_h)

    # 4. outline of the zone, for the drawing canvas of the app
    hull = rotate(convex_hull(corners(found[ref])), ref_rect[4])
    centre = rotate(np.array([ref_rect[:2]]), ref_rect[4])[0]
    shape = (hull - centre) / (ref_w, ref_h) + .5

    original = entry["name"] + ".gif"
    start = next(i for i, r in enumerate(rects) if r)
    return {
        "key": key,
        "start": start,
        "original": original if original != entry["file"] and (FOLDER / original).exists() else None,
        "size": [round(float(ref_w), 1), round(float(ref_h), 1)],
        "shape": [[round(float(x), 3), round(float(y), 3)] for x, y in shape],
        "frames": [r and [round(float(v), 3 if n == 4 else 1) for n, v in enumerate(r)] for r in rects],
    }


def preview(entry, data, folder):
    gif = Image.open(FOLDER / entry["file"])
    frames = [f.convert("RGB") for f in ImageSequence.Iterator(gif)]
    shown = [i for i, r in enumerate(data["frames"]) if r]
    cols, rows = 6, 4
    sheet = Image.new("RGB", (cols * 200, rows * 200))
    for n in range(cols * rows):
        i = shown[round(n * (len(shown) - 1) / (cols * rows - 1))]
        picture = frames[i].copy()
        draw = ImageDraw.Draw(picture)
        cx, cy, w, h, angle = data["frames"][i]
        pts = [unrotate(du * w / 2, dv * h / 2, angle) for du, dv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        draw.polygon([(cx + x, cy + y) for x, y in pts], outline=(255, 0, 255))
        draw.text((4, 4), str(i), fill="white", stroke_width=2, stroke_fill="black")
        sheet.paste(picture.resize((200, 200)), ((n % cols) * 200, (n // cols) * 200))
    sheet.save(Path(folder) / f"{entry['id']}.png")


def run():
    catalog = json.loads((FOLDER / "catalog.json").read_text(encoding="utf-8"))
    (FOLDER / "tracks").mkdir(exist_ok=True)
    args = sys.argv[1:]
    if "--preview" in args:
        del args[args.index("--preview"):][:2]
    for entry in (e for e in catalog if not args or e["id"] in args):
        data = track(entry)
        out = FOLDER / "tracks" / f"{entry['id']}.json"
        out.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        tracked = sum(1 for r in data["frames"] if r)
        print(f"{entry['id']}: zone on {tracked}/{len(data['frames'])} frames from frame {data['start']}, "
              f"size {data['size']}, original: {data['original']}")
        if "--preview" in sys.argv:
            preview(entry, data, sys.argv[sys.argv.index("--preview") + 1])


run()
