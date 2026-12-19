// Interface shared by the GIF apps (Gif Maker, Gif Effect): the three-step
// window, the result screen and a few controls. Styles in css/gif.css.
(() => {
    "use strict";

    const COLORS = [
        "#ffffff", "#000000", "#808080", "#ff0000", "#ff8000", "#ffe600", "#00c000",
        "#00c8ff", "#0040ff", "#8000ff", "#ff40a0", "#804000",
    ];
    const MAX_FILE = 25 * 1024 * 1024;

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
    const button = (label, onclick, props = {}) =>
        h("button", { type: "button", ...props, class: `xp-win-btn ${props.class || ""}`.trim(), onclick }, label);
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

    // Hidden file picker, call .click() on it
    const fileInput = (onFile) => {
        const input = h("input", { type: "file", accept: "image/*", hidden: true });
        input.addEventListener("change", () => {
            const [file] = input.files;
            input.value = ""; // the same file can be picked again
            if (file) onFile(file);
        });
        return input;
    };

    const swatches = (current, onPick) => {
        const row = h("div", { class: "gm__colors" });
        const buttons = COLORS.map((color) =>
            h("button", {
                type: "button",
                class: "gm__color",
                style: `background:${color}`,
                "aria-label": `Couleur ${color}`,
                "aria-pressed": String(color === current),
            })
        );
        const custom = h("input", { type: "color", value: current || "#ffffff", "aria-label": "Autre couleur" });
        const pick = (color) => {
            buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(COLORS[i] === color)));
            onPick(color);
        };
        buttons.forEach((b, i) => b.addEventListener("click", () => pick(COLORS[i])));
        custom.addEventListener("input", () => pick(custom.value));
        row.append(...buttons, custom);
        return row;
    };

    const slider = (label, { min, max, step, value, text, onInput }) => {
        const input = h("input", { type: "range", min, max, step, "aria-label": label });
        input.value = value; // after min / max, or it gets clamped
        const output = h("output", {}, text(value));
        input.addEventListener("input", () => {
            onInput(Number(input.value));
            output.textContent = text(Number(input.value));
        });
        return h("label", { class: "gm__slider" }, h("span", {}, label), input, output);
    };

    // The window of an app: step bar, message line and page
    const shell = (container, stepNames, appName) => {
        const abort = new AbortController(); // aborted on close: stops async work
        let frame = 0;
        let screen = 0; // changes with each page shown
        let resultUrl = null;

        const items = stepNames.map((name, i) => h("li", {}, `${i + 1}. ${name}`));
        const status = h("p", { class: "gm__status", role: "status", hidden: true });
        const page = h("div", { class: "gm__page" });
        const root = h("div", { class: "gm" }, h("ol", { class: "gm__steps" }, items), status, page);
        container.append(root);

        const gone = () => abort.signal.aborted;
        const say = (message = "") => {
            status.textContent = message;
            status.hidden = !message;
        };
        const fail = (message, error) => {
            console.error(`[Beyzone] ${appName} :`, error);
            say(location.protocol === "file:" ? "Ouvre le site avec un serveur web (pas en double-cliquant sur le fichier)." : message);
        };
        // Replaces the page. Returns a function telling whether it is still shown
        const show = (step, ...content) => {
            cancelAnimationFrame(frame);
            const mine = ++screen;
            say();
            items.forEach((item, i) => item.classList.toggle("is-current", i === step));
            page.replaceChildren(...content);
            page.scrollTop = 0;
            return () => !gone() && mine === screen;
        };
        // Calls draw(now) on every frame, until the next page
        const animate = (draw) => {
            const loop = (now) => {
                if (gone()) return;
                frame = requestAnimationFrame(loop);
                draw(now);
            };
            frame = requestAnimationFrame(loop);
        };

        // Last step. encode({ onProgress, cancelled }) resolves to the GIF blob
        const result = async ({ step = 2, encode, name, width, height, onEdit, onNew }) => {
            const progress = h("progress", { max: "1", value: "0", "aria-label": "Création du GIF" });
            const holder = h("div", { class: "gm__result" }, h("p", {}, "Création du GIF…"), progress);
            const actions = h("div", { class: "gm__bar" }, button("Modifier", onEdit));
            const current = show(step, holder, actions);

            let blob;
            try {
                await document.fonts.ready;
                blob = await encode({
                    onProgress: (value) => (progress.value = value),
                    cancelled: () => !current(),
                });
            } catch (error) {
                if (current()) fail("La création du GIF a échoué.", error);
                return;
            }
            if (!blob || !current()) return;

            if (resultUrl) URL.revokeObjectURL(resultUrl);
            resultUrl = URL.createObjectURL(blob);
            const file = new File([blob], name, { type: "image/gif" });

            holder.replaceChildren(
                h("img", { src: resultUrl, alt: "Ton GIF", width, height }),
                h("p", {}, `${(blob.size / 1024 / 1024).toFixed(1)} Mo`)
            );
            actions.append(
                button("Nouveau", onNew),
                // phones: share sheet (save to photos, Discord…)
                ...(navigator.canShare?.({ files: [file] })
                    ? [button("Partager", () => {
                          document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "editeur_gif" } })); // (achievements.js)
                          navigator.share({ files: [file] }).catch(() => {});
                      })]
                    : []),
                h("a", {
                    class: "xp-win-btn xp-win-btn--default gm__download",
                    href: resultUrl,
                    download: name,
                    onclick: () => document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "editeur_gif" } })), // (achievements.js)
                }, "Télécharger")
            );
        };

        const destroy = () => {
            abort.abort();
            cancelAnimationFrame(frame);
            if (resultUrl) URL.revokeObjectURL(resultUrl);
            root.remove();
        };

        return { page, gone, say, fail, show, animate, result, destroy };
    };

    window.BeyzoneUI = { MAX_FILE, h, button, rgb, fileInput, swatches, slider, shell };
})();
