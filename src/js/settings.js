// The settings of the Start menu: the colour of the UI (a colour wheel) and the level of the main music.
// The colour: the blue of the UI (the burgundy of the Christmas mode) is turned into the chosen hue by rewriting the
// colours of the stylesheets of the desktop (a <style> added at the end of the page); nothing chosen = the page as is.
// The levels share the key of the game sliders (beyzone.volume). Styles in css/settings.css.
// Use: BeyzoneSettings.open()
(() => {
    "use strict";

    const THEME_KEY = "beyzone.theme";
    const VOLUME_KEY = "beyzone.volume";
    const BEFORE_KEY = "beyzone.musicBefore";
    const SHEETS = /\/(desktop|scrollbar|achievements|profile|cards|shop|rank|xmas)\.css/; // the UI (not the games)
    const BLUE = 225;     // the hue of the blue of the UI
    const BURGUNDY = 345; // the one of the Christmas mode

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
    const read = (key, fallback) => {
        try {
            return JSON.parse(localStorage.getItem(key)) ?? fallback;
        } catch {
            return fallback;
        }
    };
    const write = (key, value) => {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {}
    };

    // ---------- Colour ----------
    const toHsl = (r, g, b) => {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const l = (max + min) / 2;
        const d = max - min;
        if (!d) return [0, 0, l];
        const s = d / (1 - Math.abs(2 * l - 1));
        const hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return [(hue * 60 + 360) % 360, s, l];
    };
    const toRgb = (hue, s, l) => {
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
        const m = l - c / 2;
        const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
        return [r, g, b].map((v) => Math.round((v + m) * 255));
    };
    // the new colour of one colour, or null when it is not part of the UI colours
    const turned = (r, g, b, hue, christmas) => {
        const [h0, s, l] = toHsl(r, g, b);
        if (s < (christmas ? 0.25 : 0.2) || l < 0.04 || l > 0.97) return null;
        let offset;
        if (christmas) {
            if (h0 > 15 && h0 < 320) return null;
            offset = ((h0 - BURGUNDY + 540) % 360) - 180;
        } else {
            if (h0 < 190 || h0 > 265) return null;
            offset = h0 - BLUE;
        }
        return toRgb((hue + offset + 360) % 360, s, l);
    };
    const recolor = (css, hue, christmas) => {
        const asRgb = (m, r, g, b, a) => {
            const out = turned(+r, +g, +b, hue, christmas);
            return out ? (a == null ? `rgb(${out.join(", ")})` : `rgba(${out.join(", ")}, ${a})`) : m;
        };
        return css
            .replace(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/gi, asRgb)
            .replace(/(?<=[\s:,(])#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b(?![\w-])/gi, (m, hex) => { // (hex colours stay as written inside the variables --x)
                const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
                const n = parseInt(full.slice(0, 6), 16);
                const out = turned(n >> 16, (n >> 8) & 255, n & 255, hue, christmas);
                return out ? "#" + out.map((v) => v.toString(16).padStart(2, "0")).join("") + full.slice(6) : m;
            })
            .replace(/%23([0-9a-f]{6})\b/gi, (m, hex) => {
                const n = parseInt(hex, 16);
                const out = turned(n >> 16, (n >> 8) & 255, n & 255, hue, christmas);
                return out ? "%23" + out.map((v) => v.toString(16).padStart(2, "0")).join("") : m;
            });
    };

    let sources = null; // the text of the stylesheets, fetched once
    const load = () =>
        (sources ||= Promise.all(
            [...document.querySelectorAll('link[rel="stylesheet"]')]
                .filter((link) => SHEETS.test(link.href))
                .map((link) => fetch(link.href).then((res) => res.text()).then((text) => ({ href: link.href, text })).catch(() => null))
        ).then((list) => list.filter(Boolean)));

    let style = null;
    let version = 0;
    const apply = async (hue) => {
        const mine = ++version;
        if (hue == null) {
            style?.remove();
            style = null;
            return;
        }
        const list = await load();
        if (mine !== version) return; // (a newer colour was chosen meanwhile)
        const out = [];
        for (const { href, text } of list) {
            const sheet = new CSSStyleSheet();
            try {
                sheet.replaceSync(text.replace(/@import[^;]+;/g, ""));
            } catch {
                continue;
            }
            for (const rule of sheet.cssRules) {
                const source = rule.cssText;
                const changed = recolor(source, hue, source.includes("is-xmas"));
                { // (every rule, in the same order: the ones of the other stylesheets keep their place against them)
                    out.push(changed.replace(/url\(\s*"?(?!data:|https?:|\/|#)([^")]+)"?\s*\)/g, (m, path) => `url("${new URL(path, href).href}")`));
                }
            }
        }
        if (!style) style = h("style", { id: "beyzone-theme" });
        style.textContent = out.join("\n");
        // right after the last stylesheet of the UI: it beats them, and the later ones (games, tomatoes, settings…) still beat it
        const links = [...document.querySelectorAll('link[rel="stylesheet"]')].filter((link) => SHEETS.test(link.href));
        (links[links.length - 1] || document.head.lastElementChild).after(style);
    };

    // ---------- Music ----------
    const levels = () => {
        const value = read(VOLUME_KEY, {});
        const music = Number(value?.music ?? 1);
        return { ...value, music: Number.isFinite(music) ? Math.max(0, Math.min(1, music)) : 1 };
    };
    const setMusic = (level) => {
        write(VOLUME_KEY, { ...levels(), music: level });
        window.BeyzoneXmas?.refreshMusic?.();
    };

    // ---------- The window ----------
    let dialog = null;
    const build = () => {
        const saved = read(THEME_KEY, null);
        let hue = Number.isFinite(saved?.hue) ? saved.hue : null;
        const christmas = () => window.BeyzoneXmas?.active();
        const shownHue = () => hue ?? (christmas() ? BURGUNDY : BLUE);

        const thumb = h("span", { class: "st__thumb" });
        const wheel = h("div", { class: "st__wheel", role: "slider", tabindex: "0", "aria-label": "Couleur de l'interface", "aria-valuemin": "0", "aria-valuemax": "359" }, thumb);
        const swatch = h("span", { class: "st__swatch" });
        const showHue = () => {
            const value = shownHue();
            const angle = (value * Math.PI) / 180;
            thumb.style.left = `${50 + Math.sin(angle) * 39}%`;
            thumb.style.top = `${50 - Math.cos(angle) * 39}%`;
            swatch.style.background = `hsl(${value}, 80%, 45%)`;
            wheel.setAttribute("aria-valuenow", String(Math.round(value)));
        };
        const choose = (value) => {
            hue = (Math.round(value) + 360) % 360;
            write(THEME_KEY, { hue });
            showHue();
            apply(hue);
        };
        const fromPointer = (event) => {
            const box = wheel.getBoundingClientRect();
            const dx = event.clientX - (box.left + box.width / 2);
            const dy = event.clientY - (box.top + box.height / 2);
            choose((Math.atan2(dx, -dy) * 180) / Math.PI);
        };
        let dragging = false;
        wheel.addEventListener("pointerdown", (event) => {
            dragging = true;
            wheel.setPointerCapture(event.pointerId);
            fromPointer(event);
        });
        wheel.addEventListener("pointermove", (event) => dragging && fromPointer(event));
        wheel.addEventListener("pointerup", () => (dragging = false));
        wheel.addEventListener("pointercancel", () => (dragging = false));
        wheel.addEventListener("keydown", (event) => {
            const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 5 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -5 : 0;
            if (!step) return;
            event.preventDefault();
            choose(shownHue() + step);
        });

        const reset = h("button", { type: "button", class: "xp-win-btn", onclick: () => {
            hue = null;
            try { localStorage.removeItem(THEME_KEY); } catch {}
            showHue();
            apply(null);
        } }, "Couleur d'origine");

        // music
        const slider = h("input", { type: "range", min: "0", max: "100", step: "1", "aria-label": "Volume de la musique" });
        const mute = h("input", { type: "checkbox", id: "st-mute" });
        const percent = h("output", { class: "st__percent" });
        const showMusic = () => {
            const { music } = levels();
            slider.value = String(Math.round(music * 100));
            percent.textContent = `${Math.round(music * 100)} %`;
            mute.checked = music === 0;
        };
        slider.addEventListener("input", () => {
            setMusic(Number(slider.value) / 100);
            showMusic();
        });
        mute.addEventListener("change", () => {
            if (mute.checked) {
                const { music } = levels();
                if (music > 0) write(BEFORE_KEY, music);
                setMusic(0);
            } else {
                const before = Number(read(BEFORE_KEY, 1));
                setMusic(before > 0 ? before : 1);
            }
            showMusic();
        });

        const close = () => dialog.close();
        dialog = h(
            "dialog",
            { class: "xp-dialog st", "aria-labelledby": "st-title" },
            h("div", { class: "xp-dialog__title" },
                h("span", { class: "xp-dialog__title-text", id: "st-title" }, "Paramètres"),
                h("button", { class: "xp-dialog__close", type: "button", "aria-label": "Fermer", onclick: close })),
            h("div", { class: "xp-dialog__form st__body" },
                h("section", { class: "st__section" },
                    h("h3", {}, "Couleur de l'interface"),
                    h("div", { class: "st__color" }, wheel, h("div", { class: "st__side" }, swatch, reset))),
                h("section", { class: "st__section" },
                    h("h3", {}, "Musique principale"),
                    h("div", { class: "st__music" }, slider, percent),
                    h("label", { class: "st__mute", for: "st-mute" }, mute, " Couper la musique")),
                h("div", { class: "xp-dialog__buttons xp-dialog__buttons--center" },
                    h("button", { type: "button", class: "xp-win-btn xp-win-btn--default", onclick: close }, "OK")))
        );
        dialog.addEventListener("click", (event) => event.target === dialog && close()); // (the backdrop)
        dialog.refresh = () => { showHue(); showMusic(); };
        document.body.append(dialog);
    };

    const open = () => {
        if (!dialog) build();
        dialog.refresh();
        if (!dialog.open) dialog.showModal();
    };

    // the colour chosen is back at once
    const saved = read(THEME_KEY, null);
    if (Number.isFinite(saved?.hue)) apply(saved.hue);

    window.BeyzoneSettings = { open };
})();
