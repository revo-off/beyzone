// Fake "virus" shown when the user clicks "Éteindre l'ordinateur":
// a flood of XP error windows and banners over a Paint window.
// Purely visual: nothing is installed, stored or blocked.
// Every window / sticker can be closed (click it); Escape removes everything.
(() => {
    "use strict";

    const TASKBAR = 32; // px, keep windows above the taskbar
    const rand = (max) => Math.floor(Math.random() * (max + 1));

    let layer = null;
    let timer = null;
    let zIndex = 10;

    // ---------- sounds ----------
    // Rare glitches and beeps while the screen goes wrong. To add one, put the
    // file in ressources/sounds and write its name in a list below.
    const SOUND_DIR = "../ressources/sounds/"; // relative to index.html
    const GLITCHES = ["glitch.wav", "glitch2.mp3", "glitch3.wav", "glitch4.wav"];
    const BEEPS = ["beep.wav", "beep2.wav", "beep3.wav"];
    const SOUND_CHANCE = 0.22; // of each step of the show
    const SOUND_GAP = 1100; // ms between two sounds
    const SOUND_MAX = 4; // per show
    const SOUND_VOLUME = 0.5;
    const GLITCH_SHARE = 0.6; // of the sounds
    let sounds = [];
    let playing = [];
    let lastSound = 0;
    let played = 0;

    const loadSounds = () => {
        const make = (kind) => (file) => {
            const audio = new Audio(SOUND_DIR + encodeURIComponent(file));
            audio.preload = "auto";
            audio.volume = SOUND_VOLUME;
            return { kind, audio };
        };
        sounds = [...GLITCHES.map(make("glitch")), ...BEEPS.map(make("beep"))];
        played = 0;
        lastSound = 0;
    };
    // Maybe plays one sound: not on every step, never too close to the last one
    const maybeSound = () => {
        const now = Date.now();
        if (!sounds.length || played >= SOUND_MAX || now - lastSound < SOUND_GAP || Math.random() > SOUND_CHANCE) return;
        const kind = Math.random() < GLITCH_SHARE ? "glitch" : "beep";
        const choices = sounds.filter((sound) => sound.kind === kind);
        const pool = choices.length ? choices : sounds;
        const { audio } = pool[rand(pool.length - 1)];
        const copy = audio.cloneNode(); // the same file can overlap itself
        copy.volume = SOUND_VOLUME;
        playing.push(copy);
        copy.addEventListener("ended", () => (playing = playing.filter((a) => a !== copy)));
        copy.play().catch(() => {}); // refused without a prior click: stays silent
        lastSound = now;
        played++;
    };
    const stopSounds = () => {
        playing.forEach((audio) => audio.pause());
        playing = [];
    };

    // ---------- helpers ----------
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

    let watcher = null;
    const ach = (key) => document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key } })); // (achievements.js)
    const clear = () => {
        watcher?.disconnect(); // (the show is over: what is removed now does not count)
        stopSounds();
        clearTimeout(timer);
        timer = null;
        stopDrawing();
        layer?.remove();
        layer = null;
        drawCanvas = null;
        drawCtx = null;
    };

    // ---------- drawing on the wallpaper ----------
    // Pick a colour in Paint, then drag on the empty wallpaper: the strokes are drawn
    // on a canvas above every window and sticker (windows stay usable underneath).
    const DRAW_SIZE = 5; // px
    let drawColor = null;
    let drawCanvas = null;
    let drawCtx = null;
    let drawing = false;
    let lastPoint = null;

    const fitCanvas = () => {
        if (!drawCanvas || !layer) return;
        const dpr = window.devicePixelRatio || 1;
        const width = Math.round(layer.clientWidth * dpr);
        const height = Math.round(layer.clientHeight * dpr);
        if (drawCanvas.width === width && drawCanvas.height === height) return;
        // keep what was drawn when the screen is resized
        const copy = document.createElement("canvas");
        copy.width = drawCanvas.width;
        copy.height = drawCanvas.height;
        copy.getContext("2d").drawImage(drawCanvas, 0, 0);
        drawCanvas.width = width;
        drawCanvas.height = height;
        drawCtx.drawImage(copy, 0, 0);
    };

    const strokeStyle = () => {
        const dpr = window.devicePixelRatio || 1;
        drawCtx.strokeStyle = drawColor;
        drawCtx.fillStyle = drawColor;
        drawCtx.lineWidth = DRAW_SIZE * dpr;
        drawCtx.lineCap = "round";
        drawCtx.lineJoin = "round";
        return dpr;
    };
    const drawDot = ({ x, y }) => {
        const dpr = strokeStyle();
        drawCtx.beginPath();
        drawCtx.arc(x * dpr, y * dpr, (DRAW_SIZE * dpr) / 2, 0, Math.PI * 2);
        drawCtx.fill();
    };
    const drawLine = (from, to) => {
        const dpr = strokeStyle();
        drawCtx.beginPath();
        drawCtx.moveTo(from.x * dpr, from.y * dpr);
        drawCtx.lineTo(to.x * dpr, to.y * dpr);
        drawCtx.stroke();
    };
    const clearDrawing = () => drawCtx?.clearRect(0, 0, drawCanvas.width, drawCanvas.height);

    const setDrawColor = (color) => {
        drawColor = color;
        const root = document.getElementById("root");
        root.classList.toggle("is-drawing", Boolean(color));
        // touch: dragging on the wallpaper must draw, not scroll
        const desktop = root.querySelector(".xp-desktop");
        if (desktop) desktop.style.touchAction = color ? "none" : "";
    };
    function stopDrawing() {
        drawing = false;
        lastPoint = null;
        setDrawColor(null);
    }

    // Only the bare wallpaper (the desktop element itself) starts a stroke
    const isWallpaper = (target) => target.classList?.contains("xp-desktop");
    document.addEventListener(
        "pointerdown",
        (event) => {
            if (!layer || !drawColor || event.button !== 0 || !isWallpaper(event.target)) return;
            event.preventDefault();
            drawing = true;
            lastPoint = { x: event.clientX, y: event.clientY };
            drawDot(lastPoint);
        },
        true
    );
    document.addEventListener("pointermove", (event) => {
        if (!drawing || !drawCtx) return;
        // all the points since the last event (smoother strokes), or just this one
        const coalesced = event.getCoalescedEvents?.() ?? [];
        for (const e of coalesced.length ? coalesced : [event]) {
            const point = { x: e.clientX, y: e.clientY };
            drawLine(lastPoint, point);
            lastPoint = point;
        }
    });
    const endStroke = () => {
        if (drawing) document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "artiste" } })); // (achievements.js)
        drawing = false;
        lastPoint = null;
    };
    document.addEventListener("pointerup", endStroke);
    document.addEventListener("pointercancel", endStroke);
    window.addEventListener("resize", fitCanvas);

    // Puts an element in the layer at a random spot (or centered), fully on screen
    const place = (el, { center = false } = {}) => {
        el.style.zIndex = ++zIndex;
        layer.append(el);
        const maxX = Math.max(0, layer.clientWidth - el.offsetWidth);
        const maxY = Math.max(0, layer.clientHeight - TASKBAR - el.offsetHeight);
        el.style.left = `${center ? Math.round(maxX / 2) : rand(maxX)}px`;
        el.style.top = `${center ? Math.min(16, maxY) : rand(maxY)}px`;
        el.addEventListener("pointerdown", () => (el.style.zIndex = ++zIndex));
        return el;
    };

    // Drag a window by its title bar (mouse and touch)
    const makeDraggable = (el, handle) => {
        handle.style.touchAction = "none";
        handle.addEventListener("pointerdown", (event) => {
            if (event.target.closest("button")) return;
            const startX = event.clientX;
            const startY = event.clientY;
            const left = el.offsetLeft;
            const top = el.offsetTop;
            handle.setPointerCapture(event.pointerId);
            const move = (e) => {
                el.style.left = `${left + e.clientX - startX}px`;
                el.style.top = `${top + e.clientY - startY}px`;
            };
            const up = () => {
                handle.removeEventListener("pointermove", move);
                handle.removeEventListener("pointerup", up);
                handle.removeEventListener("pointercancel", up);
            };
            handle.addEventListener("pointermove", move);
            handle.addEventListener("pointerup", up);
            handle.addEventListener("pointercancel", up);
        });
    };

    // ---------- windows ----------
    const makeWindow = ({ title, width = "18rem", className = "", onClose }) => {
        const win = h("div", {
            class: `xp-win ${className}`.trim(),
            role: "alert",
            style: `--w:${width}`,
        });
        const bar = h(
            "div",
            { class: "xp-dialog__title" },
            h(
                "span",
                { class: "xp-dialog__title-text" },
                h("span", { class: "xp-start__flag", "aria-hidden": "true" }),
                title
            ),
            h("button", {
                class: "xp-dialog__close",
                type: "button",
                "aria-label": "Fermer",
                onclick: () => {
                    win.remove();
                    onClose?.();
                },
            })
        );
        win.append(bar);
        makeDraggable(win, bar);
        return win;
    };

    const buttonRow = (win, buttons) =>
        h(
            "div",
            { class: "xp-win__buttons" },
            buttons.map(({ label, disabled }, index) =>
                h(
                    "button",
                    {
                        class: `xp-win-btn${index === 0 ? " xp-win-btn--default" : ""}`,
                        type: "button",
                        disabled,
                        onclick: () => win.remove(),
                    },
                    label
                )
            )
        );

    // Message box: icon + text + buttons
    const message =
        ({ title, icon, text, buttons = [{ label: "OK" }], width }) =>
        () => {
            const win = makeWindow({ title, width });
            const iconClass = icon === "warning" ? "xp-notice__icon" : `xp-win__icon xp-win__icon--${icon}`;
            win.append(
                h(
                    "div",
                    { class: "xp-win__body" },
                    h("span", { class: iconClass, "aria-hidden": "true" }),
                    h("p", { class: "xp-win__text" }, text)
                ),
                buttonRow(win, buttons)
            );
            return place(win);
        };

    // Themed window: a picture / drawing on top, a text under it.
    // variant -> .xp-win--<variant> (see virus.css), media() -> the node shown on top.
    const feature =
        ({ title, text, media, variant, width = "17rem", textClass = "", buttons = [{ label: "OK" }] }) =>
        () => {
            const win = makeWindow({ title, width, className: `xp-win--feature xp-win--${variant}` });
            if (variant === "hearts") win.append(floatingHearts());
            win.append(
                h(
                    "div",
                    { class: "xp-feature" },
                    media(),
                    // the text is optional (a window can be just a picture)
                    text &&
                        h(
                            "p",
                            { class: `xp-win__text xp-feature__text ${textClass}`.trim(), "data-text": text },
                            text
                        )
                ),
                buttonRow(win, buttons)
            );
            return place(win);
        };

    // Media for the themed windows (files are relative to index.html)
    const STICKER_DIR = "../ressources/stickers/";
    const HORSE = `${STICKER_DIR}horse.png`; // (the file is really a WebP: browsers don't mind)
    const CAT = `${STICKER_DIR}cat.gif`; // heavy (9 MB): preloaded when the virus starts
    const BEE = `${STICKER_DIR}bee.gif`;
    const TOUPIMAN = `${STICKER_DIR}toupiman.gif`; // 2.4 MB, preloaded too
    const MARTEAU = `${STICKER_DIR}marteau.gif`;
    const CLOWN = `${STICKER_DIR}maiaclown.png`;
    const picture = (src, width, height) => () =>
        h("img", { class: "xp-feature__media", src, width, height, alt: "", draggable: "false" });
    const floatingHearts = () =>
        h(
            "div",
            { class: "xp-hearts", "aria-hidden": "true" },
            [8, 24, 40, 56, 72, 88].map((x, i) =>
                h("span", { class: "xp-heart", style: `--x:${x}%;--d:${(i * 0.45).toFixed(2)}s` })
            )
        );

    // Gifs shown in the Paint canvas: one at random each time the virus starts.
    // The list is generated by update-resources.bat (js/resources.js).
    const GIF_DIR = "../ressources/gifs/"; // relative to index.html
    const GIFS = (window.BEYZONE_RESOURCES?.gifs || []).map((file) => GIF_DIR + encodeURIComponent(file));

    let lastGif = null;
    let currentGif = null;
    const pickGif = () => {
        let gif;
        do gif = GIFS[rand(GIFS.length - 1)];
        while (gif === lastGif && GIFS.length > 1); // never the same twice in a row
        lastGif = gif;
        return gif;
    };

    // The Paint window; its canvas shows the picked gif
    const PAINT_TOOLS = ["✂", "▭", "⌫", "◍", "⌕", "✎", "🖌", "A", "╲", "▢", "◯", "⬭"];
    const PAINT_COLORS = [
        "#000000", "#808080", "#800000", "#808000", "#008000", "#008080", "#000080",
        "#800080", "#808040", "#004040", "#0080ff", "#004080", "#8000ff", "#804000",
        "#ffffff", "#c0c0c0", "#ff0000", "#ffff00", "#00ff00", "#00ffff", "#0000ff",
        "#ff00ff", "#ffff80", "#00ff80", "#80ffff", "#8080ff", "#ff0080", "#ff8040",
    ];
    const PAINT_HELP = "Pour obtenir de l'aide, cliquez sur Rubriques d'aide dans le menu ?";
    const PAINT_DRAW_HINT = "Dessinez sur le fond d'écran avec la couleur choisie.";
    const paint = () => {
        const status = h("div", { class: "xp-paint__status" }, PAINT_HELP);
        const win = makeWindow({
            title: "Sans titre - Paint",
            width: "38rem",
            className: "xp-win--paint",
            onClose: () => stopDrawing(), // closing Paint ends the drawing mode
        });

        // Colour swatches: picking one switches drawing on (clicking it again switches it off)
        const swatches = PAINT_COLORS.map((color) => {
            const swatch = h("button", {
                class: "xp-paint__swatch",
                type: "button",
                style: `background:${color}`,
                "aria-label": `Couleur ${color}`,
                "aria-pressed": "false",
            });
            swatch.addEventListener("click", () => {
                const off = drawColor === color;
                setDrawColor(off ? null : color);
                for (const s of swatches) {
                    const on = s === swatch && !off;
                    s.classList.toggle("is-selected", on);
                    s.setAttribute("aria-pressed", String(on));
                }
                status.textContent = off ? PAINT_HELP : PAINT_DRAW_HINT;
            });
            return swatch;
        });
        win.append(
            h(
                "div",
                { class: "xp-paint" },
                h(
                    "div",
                    { class: "xp-paint__menu" },
                    ["Fichier", "Edition", "Affichage", "Image", "Couleurs", "?"].map((t) => h("span", {}, t))
                ),
                h(
                    "div",
                    { class: "xp-paint__main" },
                    h(
                        "div",
                        { class: "xp-paint__tools" },
                        PAINT_TOOLS.map((t) =>
                            // the eraser wipes the drawing
                            t === "⌫"
                                ? h(
                                      "button",
                                      {
                                          class: "xp-paint__tool",
                                          type: "button",
                                          title: "Effacer le dessin",
                                          "aria-label": "Effacer le dessin",
                                          onclick: clearDrawing,
                                      },
                                      t
                                  )
                                : h("span", { class: "xp-paint__tool" }, t)
                        )
                    ),
                    h(
                        "div",
                        { class: "xp-paint__canvas" },
                        h("img", { class: "xp-paint__img", src: currentGif, alt: "" })
                    )
                ),
                h(
                    "div",
                    { class: "xp-paint__palette" },
                    swatches
                ),
                status
            )
        );
        return place(win, { center: true });
    };

    // ---------- banners / stickers ----------
    const sticker =
        (variant, ...content) =>
        () => {
            const el = h(
                "div",
                { class: `xp-sticker xp-sticker--${variant}`, title: "Cliquer pour fermer" },
                ...content
            );
            el.addEventListener("click", () => el.remove());
            return place(el);
        };
    // Pixel-art axolotl, shown twice in the show (see STEPS)
    const AXOLOTL = "../ressources/stickers/axolotl.gif"; // relative to index.html
    const axolotl = () => h("img", { class: "xp-axolotl", src: AXOLOTL, alt: "", draggable: "false" });
    const marteau = () =>
        h("img", { class: "xp-marteau", src: MARTEAU, width: 500, height: 500, alt: "", draggable: "false" });
    // Maia the clown, shown twice in the show (see STEPS)
    const clown = () =>
        h("img", { class: "xp-clown", src: CLOWN, alt: "", draggable: "false" });
    const smiley = () => h("span", { class: "xp-smiley", "aria-hidden": "true" });

    // ---------- the show ----------
    const STEPS = [
        message({
            title: "Beyzone",
            icon: "error",
            text: "Impossible d'éteindre l'ordinateur.",
        }),
        paint,
        feature({
            title: "ALERTE VIRUS",
            variant: "glitch",
            text: "Vous avez été piraté par la Mafiabey !",
            textClass: "xp-glitch",
            media: () => h("div", { class: "xp-skull", "aria-hidden": "true" }, "☠"),
            width: "19rem",
        }),
        sticker("share", "C'est bien de partager."),
        sticker("bigsmiley", smiley()),
        feature({
            title: "Annonce",
            variant: "horse",
            text: "Mension c'est le plus beau des jvals !",
            media: picture(HORSE, 256, 256),
        }),
        feature({
            title: "toupiman.gif",
            variant: "toupiman",
            media: picture(TOUPIMAN, 1024, 768),
            width: "17rem",
        }),
        message({
            title: "Erreur Beyzone",
            icon: "error",
            text: "Cliquez sur « OK » pour continuer",
            buttons: [{ label: "OK", disabled: true }],
        }),
        sticker("fun", h("strong", {}, "Juste pour rire"), h("small", {}, "TOP SITES MARRANTS")),
        sticker("clown", clown()),
        sticker("axolotl", axolotl()),
        feature({
            title: "Spectacle",
            variant: "cat",
            text: "Yomi le saltimbanque !",
            media: picture(CAT, 480, 562),
            width: "15rem",
        }),
        sticker("best", "Meilleur avec ", h("em", {}, "Amis et Famille")),
        sticker("clown", clown()),
        sticker("axolotl-flip", axolotl()), // second one, mirrored
        sticker("smile", smiley(), "Souriez !"),
        sticker("hate", "Je déteste les pop-ups ", h("b", {}, "✕")),
        sticker("cool", "SOYEZ COOL"),
        sticker("marteau", marteau()), // no window: just the gif
        feature({
            title: "Message d'amour",
            variant: "hearts",
            text: "Shyy la GOAT !!!",
            media: () => h("span", { class: "xp-bigheart", "aria-hidden": "true" }),
            width: "16rem",
        }),
        feature({
            title: "Question",
            variant: "question",
            text: "Cezpia... bah Jsaispa ?!",
            media: () => h("div", { class: "xp-bigq", "aria-hidden": "true" }, "?"),
            width: "16rem",
        }),
        feature({
            title: "Astra",
            variant: "astra",
            text: "Astra, elle ne voulait pas être là...",
            media: () => h("div", { class: "xp-bigcry", "aria-hidden": "true" }, "😭"),
            width: "16rem",
        }),
        feature({
            title: "Information",
            variant: "bee",
            text: "Maiabey la plus belle des abeilles !",
            media: picture(BEE, 312, 312),
            width: "16rem",
        }),
    ];

    const start = () => {
        clear();
        // Pick the gif now and start loading it: Paint opens a moment later
        currentGif = pickGif();
        new Image().src = currentGif;
        [HORSE, CAT, BEE, TOUPIMAN, MARTEAU, CLOWN].forEach((src) => (new Image().src = src));

        loadSounds();
        layer = h("div", { class: "xp-virus" });
        document.getElementById("root").append(layer);

        // Drawing canvas, above every window (see .xp-draw)
        drawCanvas = h("canvas", { class: "xp-draw", "aria-hidden": "true" });
        drawCtx = drawCanvas.getContext("2d");
        layer.append(drawCanvas);
        fitCanvas();

        // Achievements: the alert window closed, then all the windows removed (a window or a sticker
        // that is not removed by the end of the show: still there)
        let shown = false;
        watcher?.disconnect();
        watcher = new MutationObserver((records) => {
            for (const record of records) {
                for (const node of record.removedNodes) {
                    if (node.classList?.contains("xp-win--glitch")) ach("jval");
                }
            }
            if (shown && layer && ![...layer.children].some((child) => child !== drawCanvas)) {
                ach("hacker");
                watcher.disconnect();
            }
        });
        watcher.observe(layer, { childList: true });

        let index = 0;
        const next = () => {
            if (index === STEPS.length - 1) shown = true;
            STEPS[index++]();
            if (index > 1) maybeSound(); // the first error message stays silent
            // Starts slow, then speeds up
            if (index < STEPS.length) timer = setTimeout(next, Math.max(220, 800 - index * 50));
        };
        next();
    };

    document.addEventListener("xp:shutdown", start);
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && layer) clear();
    });
})();
