// "Gif Effect" app of the start menu. Three steps: import a picture or a GIF,
// apply effects (previewed live), get the result.
// Applied in this order: flip, mirror, distortions, colour filter, overlay.
(() => {
    "use strict";

    const engine = window.BeyzoneGif;
    const ui = window.BeyzoneUI;
    const { h, button } = ui;

    const MAX_SIDE = 480; // of the result: light enough to compute and to share
    const RAIN = "../ressources/overlays/rain.gif"; // relative to index.html
    const FRAME_STEP = 40; // ms, frame rate of an animation with an overlay
    const MAX_FRAMES = 150;

    const TRANSFORMS = [
        ["flipV", "Flip vertical"],
        ["flipH", "Flip horizontal"],
        ["mirrorV", "Miroir vertical"],
        ["mirrorH", "Miroir horizontal"],
    ];
    const FILTERS = [
        [null, "Aucun"],
        ["monochrome", "Monochrome"],
        ["sepia", "Sépia"],
        ["negative", "Négatif"],
        ["colorize", "Colorier"],
    ];
    const DISTORTIONS = [
        ["swirl", "Tourbillon"],
        ["implode", "Implosion"],
        ["wave", "Vague"],
    ];

    const initial = () => ({
        flipV: false,
        flipH: false,
        mirrorV: false,
        mirrorH: false,
        filter: null,
        color: "#ff40a0",
        strength: 1,
        swirl: { on: false, amount: 0.5 },
        implode: { on: false, amount: 0.5 },
        wave: { on: false, amount: 0.5 },
        rain: false,
    });

    // ---------- Geometry ----------
    // For each pixel of the result, where to read in the source. Computed once
    // per settings change, then reused for every frame. null = nothing moves.
    const buildMap = (width, height, fx) => {
        const moves = TRANSFORMS.some(([id]) => fx[id]) || DISTORTIONS.some(([id]) => fx[id].on);
        if (!moves) return null;
        const map = new Float32Array(width * height * 2);
        const cx = width / 2;
        const cy = height / 2;
        const swirlRadius = Math.max(width, height) / 2;
        const implodeRadius = Math.min(width, height) / 2;

        for (let row = 0, n = 0; row < height; row++) {
            for (let column = 0; column < width; column++) {
                // walked backwards: distortions first, flips last
                let x = column + 0.5;
                let y = row + 0.5;
                if (fx.wave.on) {
                    y += fx.wave.amount * height * 0.09 * Math.sin((x / width) * Math.PI * 6);
                }
                if (fx.implode.on) {
                    const dx = x - cx;
                    const dy = y - cy;
                    const r = Math.hypot(dx, dy);
                    if (r > 0 && r < implodeRadius) {
                        const scale = Math.sin((Math.PI * r) / (2 * implodeRadius)) ** -fx.implode.amount;
                        x = cx + dx * scale;
                        y = cy + dy * scale;
                    }
                }
                if (fx.swirl.on) {
                    const dx = x - cx;
                    const dy = y - cy;
                    const r = Math.hypot(dx, dy);
                    if (r < swirlRadius) {
                        const angle = fx.swirl.amount * Math.PI * 2 * (1 - r / swirlRadius) ** 2;
                        const cos = Math.cos(angle);
                        const sin = Math.sin(angle);
                        x = cx + dx * cos - dy * sin;
                        y = cy + dx * sin + dy * cos;
                    }
                }
                if (fx.mirrorH && x > cx) x = width - x; // left half copied to the right
                if (fx.mirrorV && y > cy) y = height - y; // top half copied below
                if (fx.flipH) x = width - x;
                if (fx.flipV) y = height - y;
                map[n++] = Math.min(width - 1, Math.max(0, x - 0.5));
                map[n++] = Math.min(height - 1, Math.max(0, y - 0.5));
            }
        }
        return map;
    };

    // Bilinear reading of the source through the map
    const remap = (source, map, width, height) => {
        const out = new Uint8ClampedArray(source.length);
        for (let n = 0, p = 0; p < out.length; n += 2, p += 4) {
            const x = map[n];
            const y = map[n + 1];
            const x0 = x | 0;
            const y0 = y | 0;
            const x1 = Math.min(width - 1, x0 + 1);
            const y1 = Math.min(height - 1, y0 + 1);
            const fx = x - x0;
            const fy = y - y0;
            const a = (y0 * width + x0) * 4;
            const b = (y0 * width + x1) * 4;
            const c = (y1 * width + x0) * 4;
            const d = (y1 * width + x1) * 4;
            for (let k = 0; k < 4; k++) {
                out[p + k] =
                    (source[a + k] * (1 - fx) + source[b + k] * fx) * (1 - fy) +
                    (source[c + k] * (1 - fx) + source[d + k] * fx) * fy;
            }
        }
        return out;
    };

    // ---------- Colour filters (in place) ----------
    const recolour = (data, fx) => {
        if (!fx.filter) return;
        const tint = ui.rgb(fx.color);
        for (let p = 0; p < data.length; p += 4) {
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            if (fx.filter === "negative") {
                data[p] = 255 - r;
                data[p + 1] = 255 - g;
                data[p + 2] = 255 - b;
            } else if (fx.filter === "sepia") {
                data[p] = r * 0.393 + g * 0.769 + b * 0.189;
                data[p + 1] = r * 0.349 + g * 0.686 + b * 0.168;
                data[p + 2] = r * 0.272 + g * 0.534 + b * 0.131;
            } else {
                const light = r * 0.299 + g * 0.587 + b * 0.114;
                if (fx.filter === "monochrome") {
                    data[p] = data[p + 1] = data[p + 2] = light;
                } else {
                    // colorize: black stays black, white stays white
                    const t = light / 255;
                    for (let k = 0; k < 3; k++) {
                        const colour = t < 0.5 ? tint[k] * t * 2 : tint[k] + (255 - tint[k]) * (t * 2 - 1);
                        data[p + k] += (colour - data[p + k]) * fx.strength;
                    }
                }
            }
        }
    };

    function mount(container) {
        const shell = ui.shell(container, ["Image", "Effets", "Résultat"], "Gif Effect");
        const { say, fail, show } = shell;

        let source = null; // media of the imported file
        let sourceName = "image";
        let seeThrough = false; // the file has transparent pixels
        let rain = null;
        let fx = initial();
        let tab = "transform";
        let work = null; // canvas where the frames are computed
        let map; // undefined = to compute again

        // Draws the result at a given time into `work`
        const render = (time) => {
            const { width, height } = work;
            const ctx = work.getContext("2d", { willReadFrequently: true });
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(source.at(time), 0, 0);
            const image = ctx.getImageData(0, 0, width, height);
            if (map === undefined) map = buildMap(width, height, fx);
            const data = map ? remap(image.data, map, width, height) : image.data;
            recolour(data, fx);
            ctx.putImageData(new ImageData(data, width, height), 0, 0);
            if (fx.rain && rain) {
                const drop = rain.at(time);
                const scale = Math.max(width / drop.width, height / drop.height); // covers
                ctx.drawImage(drop, (width - drop.width * scale) / 2, (height - drop.height * scale) / 2,
                    drop.width * scale, drop.height * scale);
            }
            return work;
        };

        // Frames of the exported GIF
        const timeline = () => {
            if (!fx.rain) return { delays: source.delays, times: source.starts };
            // still picture: the animation is the rain's
            if (!source.animated) return { delays: rain.delays, times: rain.starts };
            const count = Math.min(MAX_FRAMES, Math.max(1, Math.round(source.duration / FRAME_STEP)));
            const delay = source.duration / count;
            return {
                delays: Array(count).fill(Math.round(delay)),
                times: Array.from({ length: count }, (_, i) => i * delay),
            };
        };

        // ---------- Step 1: import ----------
        const importStep = () => {
            const input = ui.fileInput(async (file) => {
                if (file.size > ui.MAX_FILE) return say("Fichier trop lourd (25 Mo maximum).");
                say("Chargement…");
                let loaded;
                try {
                    loaded = await engine.loadMedia(file, MAX_SIDE);
                } catch (error) {
                    return fail("Impossible de lire cette image.", error);
                }
                if (!current()) return;
                source = loaded;
                sourceName = file.name.replace(/\.[^.]*$/, "") || "image";
                work = engine.canvasOf(source.width, source.height);
                map = undefined;
                seeThrough = source.frames.some((frame) => {
                    const { data } = frame.getContext("2d").getImageData(0, 0, frame.width, frame.height);
                    for (let p = 3; p < data.length; p += 4) if (data[p] < 128) return true;
                    return false;
                });
                editStep();
            });
            const current = show(
                0,
                h(
                    "div",
                    { class: "gm__choices" },
                    h("button", { type: "button", class: "gm__choice", onclick: () => input.click() },
                        h("strong", {}, "Importer une image ou un GIF"),
                        h("span", {}, "Depuis ton téléphone ou ton PC")),
                    input
                ),
                source && h("div", { class: "gm__bar" }, button("Retour aux effets", () => editStep()))
            );
        };

        // ---------- Step 2: effects ----------
        const editStep = () => {
            const view = h("canvas", {
                class: "gm__canvas gm__canvas--fit",
                width: source.width,
                height: source.height,
                style: `--ratio:${source.width / source.height}`,
                "aria-label": "Aperçu",
            });
            const panel = h("div", { class: "gm__panel" });
            let drawn = ""; // what the preview shows
            let settings = 0;
            const changed = (geometry = false) => {
                if (geometry) map = undefined;
                settings++;
            };

            const toggle = (label, pressed, onClick) => button(label, onClick, { "aria-pressed": String(pressed) });
            const percent = (v) => `${Math.round(v * 100)} %`;
            const panels = {
                transform: () => [
                    h("div", { class: "gm__options" }, TRANSFORMS.map(([id, label]) =>
                        toggle(label, fx[id], () => {
                            fx[id] = !fx[id];
                            changed(true);
                            openTab(tab);
                        })
                    )),
                ],
                filters: () => [
                    h("div", { class: "gm__options" }, FILTERS.map(([id, label]) =>
                        toggle(label, fx.filter === id, () => {
                            fx.filter = id;
                            changed();
                            openTab(tab);
                        })
                    )),
                    ...(fx.filter === "colorize"
                        ? [
                              ui.swatches(fx.color, (color) => { fx.color = color; changed(); }),
                              ui.slider("Intensité", {
                                  min: 0.1, max: 1, step: 0.05, value: fx.strength, text: percent,
                                  onInput: (v) => { fx.strength = v; changed(); },
                              }),
                          ]
                        : []),
                ],
                distort: () => [
                    h("div", { class: "gm__options" }, DISTORTIONS.map(([id, label]) =>
                        toggle(label, fx[id].on, () => {
                            fx[id].on = !fx[id].on;
                            changed(true);
                            openTab(tab);
                        })
                    )),
                    ...DISTORTIONS.filter(([id]) => fx[id].on).map(([id, label]) =>
                        ui.slider(label, {
                            min: 0.05, max: 1, step: 0.05, value: fx[id].amount, text: percent,
                            onInput: (v) => { fx[id].amount = v; changed(true); },
                        })
                    ),
                ],
                overlay: () => [
                    h("div", { class: "gm__options" }, toggle("Pluie", fx.rain, async () => {
                        if (!fx.rain && !rain) {
                            say("Chargement de la pluie…");
                            try {
                                rain = await engine.loadMedia(RAIN, MAX_SIDE);
                            } catch (error) {
                                return fail("Impossible de charger la pluie.", error);
                            }
                            if (!current()) return;
                            say();
                        }
                        fx.rain = !fx.rain;
                        changed();
                        openTab(tab);
                    })),
                ],
            };

            const TABS = [["transform", "Transformation"], ["filters", "Filtres"], ["distort", "Distorsion"], ["overlay", "Overlay"]];
            const tabs = TABS.map(([id, label]) =>
                h("button", { type: "button", class: "gm__tab", onclick: () => openTab(id) }, label)
            );
            const openTab = (id) => {
                tab = id;
                tabs.forEach((item, i) => item.setAttribute("aria-pressed", String(TABS[i][0] === id)));
                panel.replaceChildren(...panels[id]());
            };

            const current = show(
                1,
                h(
                    "div",
                    { class: "gm__editor" },
                    h("div", { class: "gm__stage" }, view),
                    h("div", { class: "gm__tools" }, h("div", { class: "gm__tabs" }, tabs), panel)
                ),
                h(
                    "div",
                    { class: "gm__bar" },
                    button("Retour", importStep),
                    button("Réinitialiser", () => {
                        fx = initial();
                        changed(true);
                        openTab(tab);
                    }),
                    button("Créer le GIF", () => resultStep(), { class: "xp-win-btn--default" })
                )
            );
            openTab(tab);

            let frames = [];
            shell.animate((now) => {
                // redraw only when a setting or a frame changed (spares phones)
                const next = [source.at(now), fx.rain && rain.at(now)];
                const key = String(settings);
                if (key === drawn && next[0] === frames[0] && next[1] === frames[1]) return;
                drawn = key;
                frames = next;
                const ctx = view.getContext("2d");
                ctx.clearRect(0, 0, view.width, view.height);
                ctx.drawImage(render(now), 0, 0);
            });
        };

        // ---------- Step 3: result ----------
        const resultStep = () => {
            const { delays, times } = timeline();
            const { width, height } = source;
            shell.result({
                name: `${sourceName}-effet.gif`,
                width,
                height,
                onEdit: editStep,
                onNew: () => {
                    source = null;
                    fx = initial();
                    tab = "transform";
                    importStep();
                },
                encode: (options) =>
                    engine.encodeGif(
                        { width, height, delays, alpha: seeThrough },
                        (i) => render(times[i]).getContext("2d").getImageData(0, 0, width, height),
                        options
                    ),
            });
        };

        importStep();
        return shell.destroy;
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Gif Effect": mount };
})();
