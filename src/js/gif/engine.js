// GIF engine: reads GIFs / images, puts the Gif Maker content in the green
// screen (positions computed by tools/track-greenscreen.py) and writes GIFs.
// No interface here, see ui.js, maker.js and effect.js.
(() => {
    "use strict";

    const DECODER = "https://cdn.jsdelivr.net/npm/gifuct-js@2.1.2/+esm";
    const ENCODER = "https://cdn.jsdelivr.net/npm/gifenc@1.0.3/+esm";
    const FOLDER = "../ressources/editable/"; // relative to index.html
    const MAX_FRAMES = 150; // imported animations are thinned out beyond this
    const OVERSCAN = 1.03; // content slightly bigger than the zone: no green rim

    const canvasOf = (width, height) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        return canvas;
    };
    const context = (canvas) => canvas.getContext("2d", { willReadFrequently: true });
    const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

    const download = async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url} : erreur ${response.status}`);
        return response;
    };

    // ---------- Media: still picture or animation ----------
    // { width, height, frames: [canvas], delays: [ms], starts: [ms], duration, at(ms) }
    const media = (frames, delays) => {
        const starts = [];
        let duration = 0;
        for (const delay of delays) {
            starts.push(duration);
            duration += delay;
        }
        return {
            width: frames[0].width,
            height: frames[0].height,
            frames,
            delays,
            starts,
            duration,
            animated: frames.length > 1,
            at(time) {
                const t = time % duration;
                let i = frames.length - 1;
                while (i > 0 && starts[i] > t) i--;
                return frames[i];
            },
        };
    };

    // maxSide shrinks the frames to save memory on phones
    const decodeGif = async (buffer, { maxSide = Infinity, maxFrames = Infinity } = {}) => {
        const module = await import(DECODER);
        const { parseGIF, decompressFrames } = module.parseGIF ? module : module.default;
        const gif = parseGIF(buffer);
        const images = gif.frames.filter((frame) => frame.image);
        const { width, height } = gif.lsd;
        const scale = Math.min(1, maxSide / Math.max(width, height));
        const step = Math.max(1, Math.ceil(images.length / maxFrames));

        const screen = canvasOf(width, height);
        const screenCtx = context(screen);
        const patch = canvasOf(1, 1);
        const frames = [];
        const delays = [];

        for (let i = 0; i < images.length; i++) {
            const [frame] = decompressFrames({ ...gif, frames: [images[i]] }, true);
            const { left, top, width: w, height: h } = frame.dims;
            const before = frame.disposalType === 3 ? screenCtx.getImageData(0, 0, width, height) : null;

            patch.width = w;
            patch.height = h;
            context(patch).putImageData(new ImageData(frame.patch, w, h), 0, 0);
            screenCtx.drawImage(patch, left, top);

            const delay = frame.delay || 100;
            if (i % step === 0) {
                const copy = canvasOf(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
                context(copy).drawImage(screen, 0, 0, copy.width, copy.height);
                frames.push(copy);
                delays.push(delay);
                if (frames.length % 10 === 0) await pause();
            } else {
                delays[delays.length - 1] += delay;
            }

            if (frame.disposalType === 2) screenCtx.clearRect(left, top, w, h);
            else if (before) screenCtx.putImageData(before, 0, 0);
        }
        if (!frames.length) throw new Error("GIF vide ou illisible");
        return media(frames, delays);
    };

    const decodeStill = async (blob, maxSide) => {
        const url = URL.createObjectURL(blob);
        try {
            const image = new Image();
            image.src = url;
            await image.decode();
            const width = image.naturalWidth || 512; // some SVG have no size
            const height = image.naturalHeight || 512;
            const scale = Math.min(1, maxSide / Math.max(width, height));
            const canvas = canvasOf(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
            context(canvas).drawImage(image, 0, 0, canvas.width, canvas.height);
            return media([canvas], [1000]);
        } finally {
            URL.revokeObjectURL(url);
        }
    };

    // Any picture the browser can open (a File or a URL). Checks the content,
    // not the extension: horse.png is really a WebP.
    const loadMedia = async (source, maxSide = 600) => {
        const blob = typeof source === "string" ? await (await download(source)).blob() : source;
        const head = await blob.slice(0, 3).text();
        return head === "GIF"
            ? decodeGif(await blob.arrayBuffer(), { maxSide, maxFrames: MAX_FRAMES })
            : decodeStill(blob, maxSide);
    };

    // ---------- Catalog and scenes ----------
    const loadCatalog = async () => (await download(`${FOLDER}catalog.json`)).json();

    // Green amount of each pixel (0..255 = how much of the pixel is screen),
    // only around the tracked rectangle so other greens are left alone
    const keyMask = (pixels, width, height, rect, key) => {
        const [cx, cy, w, h, angle] = rect;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const strength = key[1] - Math.max(key[0], key[2]);
        const low = 30;
        const range = Math.max(1, strength - low - 25);
        const EDGE = 5; // width of the blurred rim around the screen
        const core = new Uint8Array(width * height);
        for (let n = 0, p = 0; n < core.length; n++, p += 4) {
            core[n] = pixels[p + 1] - Math.max(pixels[p], pixels[p + 2]) > 90 ? 1 : 0;
        }
        const nearCore = (x, y) => {
            for (let v = Math.max(0, y - EDGE); v <= Math.min(height - 1, y + EDGE); v++) {
                for (let u = Math.max(0, x - EDGE); u <= Math.min(width - 1, x + EDGE); u++) {
                    if (core[v * width + u]) return true;
                }
            }
            return false;
        };
        const mask = new Uint8Array(width * height);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const dx = x + 0.5 - cx;
                const dy = y + 0.5 - cy;
                if (Math.abs(dx * cos + dy * sin) > w / 2 + 6) continue;
                if (Math.abs(dy * cos - dx * sin) > h / 2 + 6) continue;
                const p = (y * width + x) * 4;
                const green = pixels[p + 1] - Math.max(pixels[p], pixels[p + 2]);
                // On the blurred rim, green is mixed with skin or hair: measure
                // the tint against red AND blue there, or a green line stays.
                // Untinted pixels give 0, so they are never pushed to purple.
                let share = (green - low) / range;
                if (!core[y * width + x] && nearCore(x, y)) {
                    const tint = pixels[p + 1] - (pixels[p] + pixels[p + 2]) / 2;
                    share = tint / (key[1] - (key[0] + key[2]) / 2);
                }
                const amount = Math.min(1, Math.max(0, share));
                mask[y * width + x] = Math.round(amount * 255);
            }
        }
        return mask;
    };

    const OUTLINE = 4; // px: reach of the white glow around a cloud
    const OUTLINE_ALPHA = 0.55; // how white it is, at the very edge
    const CLOUD_FADE = 11; // px: how far the white goes into the picture of the player
    const CLOUD_ALPHA = 0.92; // how white the edge of the cloud is, inside

    const loadScene = async (entry, transparent) => {
        const track = await (await download(`${FOLDER}tracks/${entry.id}.json`)).json();
        const read = async (file) => decodeGif(await (await download(FOLDER + file)).arrayBuffer());

        const screen = await read(entry.file);
        const original = transparent && track.original ? await read(track.original) : null;
        const { width, height } = screen;
        const pixels = screen.frames.map((frame) => context(frame).getImageData(0, 0, width, height).data);
        const masks = pixels.map((data, i) =>
            track.frames[i] ? keyMask(data, width, height, track.frames[i], track.key) : null
        );

        // when the green screen shows up and goes away, in ms
        const first = track.start;
        const last = track.frames.reduce((found, rect, i) => (rect ? i : found), first);
        const zoneStart = screen.starts[first];
        const zoneDuration = screen.starts[last] + screen.delays[last] - zoneStart;

        const warp = canvasOf(width, height);
        const warpCtx = context(warp);

        // Frame i of the result. content: canvas drawn by the user, background:
        // [r, g, b] shown where the content is empty (null = see through)
        const compose = (i, content, background) => {
            // the original has its own frame rate: match it by time
            const base = original
                ? context(original.at(screen.starts[i] + screen.delays[i] / 2)).getImageData(0, 0, width, height).data
                : pixels[i];
            const out = new Uint8ClampedArray(base);
            const screenPixels = pixels[i];
            // The white dots of the bubble (its tail) are not in the GIF without green screen: with the
            // see-through option they are taken from the green screen one (the content comes over them)
            if (original) {
                for (let p = 0; p < out.length; p += 4) {
                    const white = Math.min(screenPixels[p], screenPixels[p + 1], screenPixels[p + 2]);
                    if (white > 215 && Math.min(base[p], base[p + 1], base[p + 2]) < white - 40) {
                        out[p] = screenPixels[p];
                        out[p + 1] = screenPixels[p + 1];
                        out[p + 2] = screenPixels[p + 2];
                        out[p + 3] = 255;
                    }
                }
            }
            const rect = track.frames[i];
            if (!rect) return new ImageData(out, width, height);

            const [cx, cy, w, h, angle] = rect;
            warpCtx.setTransform(1, 0, 0, 1, 0, 0);
            warpCtx.clearRect(0, 0, width, height);
            warpCtx.imageSmoothingQuality = "high";
            warpCtx.translate(cx, cy);
            warpCtx.rotate(angle);
            warpCtx.drawImage(content, (-w * OVERSCAN) / 2, (-h * OVERSCAN) / 2, w * OVERSCAN, h * OVERSCAN);
            const user = warpCtx.getImageData(0, 0, width, height).data;

            const mask = masks[i];
            for (let n = 0; n < mask.length; n++) {
                if (!mask[n]) continue;
                const p = n * 4;
                const amount = mask[n] / 255;
                const alpha = user[p + 3] / 255;
                for (let c = 0; c < 3; c++) {
                    if (original) {
                        out[p + c] = base[p + c] + amount * alpha * (user[p + c] - base[p + c]);
                    } else {
                        // swaps the green part of the pixel for the content
                        const back = background ? background[c] : 255;
                        const colour = user[p + c] * alpha + back * (1 - alpha);
                        out[p + c] = screenPixels[p + c] + amount * (colour - track.key[c]);
                    }
                }
            }
            // A dream cloud (entry.outline in catalog.json): the edge of the cloud fades into white,
            // eating into the picture of the player, and a light glow goes a bit beyond it
            if (entry.outline) {
                // distance (px) of each pixel of the cloud to its edge: two passes, over the picture
                const far = 1e4;
                const dist = new Float32Array(mask.length);
                for (let n = 0; n < dist.length; n++) dist[n] = mask[n] >= 128 ? far : 0;
                const relax = (n, m, cost) => {
                    if (dist[m] + cost < dist[n]) dist[n] = dist[m] + cost;
                };
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        const n = y * width + x;
                        if (x > 0) relax(n, n - 1, 1);
                        if (y > 0) relax(n, n - width, 1);
                        if (x > 0 && y > 0) relax(n, n - width - 1, 1.414);
                        if (x < width - 1 && y > 0) relax(n, n - width + 1, 1.414);
                    }
                }
                for (let y = height - 1; y >= 0; y--) {
                    for (let x = width - 1; x >= 0; x--) {
                        const n = y * width + x;
                        if (x < width - 1) relax(n, n + 1, 1);
                        if (y < height - 1) relax(n, n + width, 1);
                        if (x < width - 1 && y < height - 1) relax(n, n + width + 1, 1.414);
                        if (x > 0 && y < height - 1) relax(n, n + width - 1, 1.414);
                    }
                }
                const halo = new Float32Array(mask.length);
                for (let n = 0; n < mask.length; n++) {
                    if (mask[n] < 128) continue;
                    const x0 = n % width;
                    const y0 = (n - x0) / width;
                    for (let dy = -OUTLINE; dy <= OUTLINE; dy++) {
                        for (let dx = -OUTLINE; dx <= OUTLINE; dx++) {
                            const x = x0 + dx;
                            const y = y0 + dy;
                            if (x < 0 || y < 0 || x >= width || y >= height) continue;
                            const strength = OUTLINE_ALPHA * (1 - Math.hypot(dx, dy) / (OUTLINE + 1));
                            if (strength > halo[y * width + x]) halo[y * width + x] = strength;
                        }
                    }
                }
                for (let n = 0; n < halo.length; n++) {
                    const inside = mask[n] / 255;
                    // white inside: strongest at the edge, gone CLOUD_FADE px further in
                    const fade = Math.max(0, 1 - dist[n] / CLOUD_FADE);
                    const amount = Math.min(1, halo[n] * (1 - inside) + CLOUD_ALPHA * fade * fade * inside);
                    if (amount <= 0) continue;
                    const p = n * 4;
                    for (let c = 0; c < 3; c++) out[p + c] += amount * (255 - out[p + c]);
                    out[p + 3] = 255;
                }
            }
            return new ImageData(out, width, height);
        };

        return {
            width,
            height,
            delays: screen.delays,
            starts: screen.starts,
            duration: screen.duration,
            zoneStart,
            zoneDuration,
            count: screen.frames.length,
            shape: track.shape,
            size: track.size,
            seeThrough: Boolean(original),
            compose,
        };
    };

    // ---------- Encoding ----------
    // render(i) must return the ImageData of frame i.
    // alpha: keep the see-through pixels (otherwise frames are taken as opaque)
    const encodeGif = async ({ width, height, delays, alpha = false }, render, { onProgress, cancelled }) => {
        const module = await import(ENCODER);
        const { GIFEncoder, quantize, applyPalette } = module.GIFEncoder ? module : module.default;
        const gif = GIFEncoder();
        let previous = null;

        for (let i = 0; i < delays.length; i++) {
            if (cancelled()) return null;
            const { data } = render(i);
            const palette = quantize(data, 255);
            const index = applyPalette(data, palette);
            // Pixels identical to the previous frame are left transparent:
            // much lighter file
            const hole = palette.length;
            if (alpha) {
                for (let n = 0; n < index.length; n++) if (data[n * 4 + 3] < 128) index[n] = hole;
            } else if (previous) {
                for (let n = 0, p = 0; n < index.length; n++, p += 4) {
                    if (data[p] === previous[p] && data[p + 1] === previous[p + 1] && data[p + 2] === previous[p + 2]) {
                        index[n] = hole;
                    }
                }
            }
            gif.writeFrame(index, width, height, {
                palette: [...palette, [0, 0, 0]],
                delay: delays[i],
                transparent: alpha || Boolean(previous),
                transparentIndex: hole,
                dispose: alpha ? 2 : 1, // 2: clear before the next frame
            });
            if (!alpha) previous = data;
            onProgress((i + 1) / delays.length);
            if (i % 3 === 0) await pause();
        }
        gif.finish();
        return new Blob([gif.bytes()], { type: "image/gif" });
    };

    window.BeyzoneGif = { FOLDER, canvasOf, loadCatalog, loadScene, loadMedia, encodeGif };
})();
