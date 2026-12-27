// The sound buttons of the games (Maiakart, Maia-squive): one for the music and one for the
// effects (sounds and voices). A tap opens a slider above the button (a big thumb, made for
// a finger); at 0 the button gets the red cross. The levels are kept for the next game.
// Use: const volume = BeyzoneVolume.create({ onMusic: (level) => …, onEffects: (level) => … });
//      tools.append(...volume.nodes); volume.sync() once the sound of the game exists;
//      volume.destroy() when the game is closed. level: 0..1
(() => {
    "use strict";

    const KEY = "beyzone.volume";
    const clamp = (value) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1);

    const stored = () => {
        try {
            const value = JSON.parse(localStorage.getItem(KEY));
            return { music: clamp(value?.music ?? 1), effects: clamp(value?.effects ?? 1) };
        } catch {
            return { music: 1, effects: 1 };
        }
    };
    const keep = (levels) => {
        try {
            localStorage.setItem(KEY, JSON.stringify(levels));
        } catch {}
    };

    const h = (tag, props = {}, ...children) => {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (value == null || value === false) continue;
            if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value === true ? "" : value);
        }
        node.append(...children.flat().filter((c) => c != null && c !== false));
        return node;
    };

    // The icons of the game buttons: pixel art on a grid of 12 x 12 ("X" = a dark pixel)
    const PIXELS = {
        music: [
            "............",
            "............",
            "...XXXXXXX..",
            "...XXXXXXX..",
            "...XX...XX..",
            "...XX...XX..",
            "...XX...XX..",
            ".XXXX.XXXX..",
            ".XXXX.XXXX..",
            "..XX...XX...",
            "............",
            "............",
        ],
        effects: [
            "............",
            "............",
            ".....X......",
            "....XX...X..",
            "XXXXXX....X.",
            "XXXXXX..X.X.",
            "XXXXXX..X.X.",
            "XXXXXX....X.",
            "....XX...X..",
            ".....X......",
            "............",
            "............",
        ],
        // Maia-squive on a phone: a fingerprint (touch: move by sliding) and the arrow keys
        touch: [
            "...XXXXXX...",
            "..XX....XX..",
            ".XX.XXXX.XX.",
            ".X.XX..XX.X.",
            "XX.X.XX.X.XX",
            "X..X.XX.X..X",
            "X.XX.XX.XX.X",
            "X.X..XX..X.X",
            "X.X.XX...X.X",
            "..X.X....X..",
            "..X.X..X.X..",
            "....X..X....",
        ],
        arrows: [
            ".....XX.....",
            "....XXXX....",
            "...X.XX.X...",
            ".....XX.....",
            ".X...XX...X.",
            "XXXXXXXXXXXX",
            "XXXXXXXXXXXX",
            ".X...XX...X.",
            ".....XX.....",
            "...X.XX.X...",
            "....XXXX....",
            ".....XX.....",
        ],
        restart: [
            "............",
            "....XXXXXX..",
            "..XXX....XX.",
            ".XX.......XX",
            ".XX.....XXXX",
            ".XX......XX.",
            ".XX.......X.",
            ".XX.........",
            "..XXX....XX.",
            "....XXXXXX..",
            "............",
            "............",
        ],
    };
    const SVG = "http://www.w3.org/2000/svg";
    const icon = (name) => {
        const svg = document.createElementNS(SVG, "svg");
        svg.setAttribute("viewBox", "0 0 12 12");
        svg.setAttribute("class", "kk__pixels");
        svg.setAttribute("shape-rendering", "crispEdges");
        svg.setAttribute("aria-hidden", "true");
        PIXELS[name].forEach((row, y) => {
            for (const run of row.matchAll(/X+/g)) {
                const rect = document.createElementNS(SVG, "rect");
                rect.setAttribute("x", run.index);
                rect.setAttribute("y", y);
                rect.setAttribute("width", run[0].length);
                rect.setAttribute("height", 1);
                svg.append(rect);
            }
        });
        return svg;
    };

    const create = ({ onMusic, onEffects }) => {
        const levels = stored();
        const closers = [];

        const part = ({ key, name, picture, apply, tone }) => {
            const button = h("button", {
                type: "button",
                class: `kk__tool kk__tool--${tone}`,
                "aria-label": name,
                "aria-expanded": "false",
                "aria-pressed": String(levels[key] === 0),
            }, picture, h("span", { class: "kk__cross", "aria-hidden": "true" }));
            const slider = h("input", {
                type: "range", min: "0", max: "100", step: "5", class: "kk__slider",
                "aria-label": `Volume : ${name.toLowerCase()}`,
            });
            slider.value = String(Math.round(levels[key] * 100));
            // the arrow keys drive the game: the slider does not take them (touch or mouse only)
            slider.addEventListener("keydown", (event) => {
                if (event.key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown"].includes(event.key)) event.preventDefault();
            });
            // the mute button, beside the slider: a tap cuts, another gives the level back
            let before = levels[key] || 1;
            const mute = h("button", {
                type: "button",
                class: `kk__mute kk__tool--${tone}`,
                "aria-label": `Couper : ${name.toLowerCase()}`,
                "aria-pressed": String(levels[key] === 0),
            }, icon(tone), h("span", { class: "kk__cross", "aria-hidden": "true" }));
            mute.addEventListener("click", () => {
                if (levels[key] === 0) set(before);
                else {
                    before = levels[key];
                    set(0);
                }
                slider.value = String(Math.round(levels[key] * 100));
                mute.blur(); // (a space or an enter would press it again)
            });
            const value = h("output", { class: "kk__percent" }, `${slider.value} %`);
            const popup = h("div", { class: "kk__vol", hidden: true }, mute, slider, value);
            const wrap = h("div", { class: "kk__voice" }, button, popup);

            const set = (level) => {
                levels[key] = clamp(level);
                button.setAttribute("aria-pressed", String(levels[key] === 0));
                mute.setAttribute("aria-pressed", String(levels[key] === 0));
                value.textContent = `${Math.round(levels[key] * 100)} %`;
                keep(levels);
                apply(levels[key]);
            };
            slider.addEventListener("input", () => {
                if (levels[key] > 0) before = levels[key];
                set(Number(slider.value) / 100);
            });
            const close = () => {
                popup.hidden = true;
                button.setAttribute("aria-expanded", "false");
            };
            closers.push(close);
            button.addEventListener("click", () => {
                const open = popup.hidden;
                closers.forEach((fn) => fn()); // one slider at a time
                popup.hidden = !open;
                button.setAttribute("aria-expanded", String(open));
            });
            return { wrap, sync: () => apply(levels[key]) };
        };

        const parts = [
            part({
                key: "music", name: "Musique", apply: onMusic, tone: "music",
                picture: icon("music"),
            }),
            part({
                key: "effects", name: "Effets", apply: onEffects, tone: "effects",
                picture: icon("effects"),
            }),
        ];
        const nodes = parts.map((one) => one.wrap);
        // a tap elsewhere shuts the slider
        const outside = (event) => {
            if (!nodes.some((node) => node.contains(event.target))) closers.forEach((fn) => fn());
        };
        document.addEventListener("pointerdown", outside);
        return {
            nodes,
            // gives the levels of the last time to the game (once its sound is ready)
            sync: () => parts.forEach((one) => one.sync()),
            destroy: () => document.removeEventListener("pointerdown", outside),
        };
    };

    window.BeyzoneVolume = { create, icon };
})();
