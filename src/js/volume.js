// The sound buttons of the games (Maiakart, Maia-squive): one for the music and one for the
// effects (sounds and voices). A tap opens a slider above the button (a big thumb, made for
// a finger); at 0 the button gets the red cross. The levels are kept for the next game.
// Use: const volume = BeyzoneVolume.create({ icons, onMusic: (level) => …, onEffects: (level) => … });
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

    // a music note, white (the icon of the effects is the speaker of the other apps)
    const NOTE = '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="#fff" d="M9 3v11.6A3.5 3.5 0 1 0 11 18V7.6l8-1.8V12a3.5 3.5 0 1 0 2 3.2V2z"/></svg>';

    const note = () => {
        const span = h("span", { class: "kk__note" });
        span.innerHTML = NOTE;
        return span;
    };

    const create = ({ icons, onMusic, onEffects }) => {
        const levels = stored();
        const closers = [];

        const part = ({ key, name, picture, apply }) => {
            const button = h("button", {
                type: "button",
                class: "kk__tool",
                "aria-label": name,
                "aria-expanded": "false",
                "aria-pressed": String(levels[key] === 0),
            }, picture, h("span", { class: "kk__cross", "aria-hidden": "true" }));
            const slider = h("input", {
                type: "range", min: "0", max: "100", step: "5", "aria-label": `Volume : ${name.toLowerCase()}`,
            });
            slider.value = String(Math.round(levels[key] * 100));
            const value = h("output", { class: "kk__percent" }, `${slider.value} %`);
            const popup = h("div", { class: "kk__vol", hidden: true }, h("span", {}, name), slider, value);
            const wrap = h("div", { class: "kk__voice" }, button, popup);

            const set = (level) => {
                levels[key] = clamp(level);
                button.setAttribute("aria-pressed", String(levels[key] === 0));
                value.textContent = `${Math.round(levels[key] * 100)} %`;
                keep(levels);
                apply(levels[key]);
            };
            slider.addEventListener("input", () => set(Number(slider.value) / 100));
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
                key: "music", name: "Musique", apply: onMusic,
                picture: note(),
            }),
            part({
                key: "effects", name: "Effets", apply: onEffects,
                picture: h("img", { src: `${icons}volume.ico`, alt: "", draggable: "false" }),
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

    window.BeyzoneVolume = { create };
})();
