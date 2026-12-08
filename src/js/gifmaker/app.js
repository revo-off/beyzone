// "Gif Maker" app of the start menu. Three steps: pick a GIF, fill its green
// screen (picture, GIF, stickers, text, drawing), get the result.
// Mounted by desktop.js in the app window; the returned function stops everything.
(() => {
    "use strict";

    const engine = window.BeyzoneGif;

    const STICKER_DIR = "../ressources/stickers/"; // relative to index.html
    const STICKERS = [
        "maiaclown.png", "axolotl.gif", "bee.gif", "cat.gif", "horse.png", "marteau.gif", "toupiman.gif",
    ];
    const FONTS = [
        { label: "Impact", family: '"Anton", Impact, sans-serif' },
        { label: "BD", family: '"Bangers", cursive' },
        { label: "Comic", family: '"Comic Neue", "Comic Sans MS", cursive' },
        { label: "Marqueur", family: '"Permanent Marker", cursive' },
        { label: "Cursive", family: '"Pacifico", cursive' },
        { label: "Pixel", family: '"Press Start 2P", monospace' },
        { label: "XP", family: "Tahoma, sans-serif" },
    ];
    const FONTS_URL =
        "https://fonts.googleapis.com/css2?family=Anton&family=Bangers&family=Comic+Neue:wght@700" +
        "&family=Pacifico&family=Permanent+Marker&family=Press+Start+2P&display=swap";
    const COLORS = [
        "#ffffff", "#000000", "#808080", "#ff0000", "#ff8000", "#ffe600", "#00c000",
        "#00c8ff", "#0040ff", "#8000ff", "#ff40a0", "#804000",
    ];
    const DESIGN_SIDE = 800; // longest side of the editing canvas
    const MARGIN = 0.12; // room around the zone, to grab what sticks out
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

    function mount(container) {
        const abort = new AbortController(); // set on close: stops async work
        const gone = () => abort.signal.aborted;
        let frame = 0; // requestAnimationFrame id
        let resultUrl = null;

        // ---------- State ----------
        let entry = null; // catalog entry picked
        let transparent = false;
        let scene = null;
        let sceneKey = ""; // entry + transparency the content was made for
        let job = 0; // cancels an encoding when the user goes back
        let design = null; // { width, height }
        let layers = [];
        let strokes = [];
        let selected = null;
        let background = null; // hex colour or null (see through)
        let tool = "image";
        let brush = { color: "#ff0000", size: 18, erase: false };
        const textStyle = { family: FONTS[0].family, color: "#ffffff", outline: true };

        if (!document.getElementById("gm-fonts")) {
            document.head.append(h("link", { id: "gm-fonts", rel: "stylesheet", href: FONTS_URL }));
        }

        // ---------- Shell ----------
        const stepItems = ["GIF", "Contenu", "Résultat"].map((name, i) => h("li", {}, `${i + 1}. ${name}`));
        const status = h("p", { class: "gm__status", role: "status", hidden: true });
        const page = h("div", { class: "gm__page" });
        const root = h("div", { class: "gm" }, h("ol", { class: "gm__steps" }, stepItems), status, page);
        container.append(root);

        const say = (message = "") => {
            status.textContent = message;
            status.hidden = !message;
        };
        const fail = (message, error) => {
            console.error("[Beyzone] Gif Maker :", error);
            say(location.protocol === "file:" ? "Ouvre le site avec un serveur web (pas en double-cliquant sur le fichier)." : message);
        };
        const show = (step, ...content) => {
            cancelAnimationFrame(frame);
            job++;
            say();
            stepItems.forEach((item, i) => item.classList.toggle("is-current", i === step));
            page.replaceChildren(...content);
            page.scrollTop = 0;
        };

        // ---------- Step 1: pick a GIF ----------
        let catalog = null;
        const pickStep = async () => {
            show(0);
            if (!catalog) {
                say("Chargement des GIF…");
                try {
                    catalog = await engine.loadCatalog();
                } catch (error) {
                    return fail("Impossible de charger la liste des GIF.", error);
                }
                if (gone()) return;
                say();
            }

            const next = button("Suivant", () => contentStep(), { class: "xp-win-btn--default", disabled: !entry });
            const toggle = h("input", { type: "checkbox" });
            const option = h("label", { class: "gm__check" }, toggle, "Fond transparent");
            toggle.addEventListener("change", () => (transparent = toggle.checked));

            const cards = catalog.map((item) => {
                const card = h(
                    "button",
                    { type: "button", class: "gm__card", "aria-pressed": "false" },
                    h("img", { src: engine.FOLDER + item.thumbnail, alt: "", loading: "lazy", width: item.width, height: item.height }),
                    h("span", {}, item.name)
                );
                card.addEventListener("click", () => select(item));
                return card;
            });
            const select = (item) => {
                if (entry !== item) transparent = false;
                entry = item;
                cards.forEach((card, i) => card.setAttribute("aria-pressed", String(catalog[i] === item)));
                option.hidden = !item.transparent;
                toggle.checked = transparent;
                next.disabled = false;
            };

            page.replaceChildren(
                h("div", { class: "gm__grid" }, cards),
                h("div", { class: "gm__bar" }, option, next)
            );
            option.hidden = true;
            if (entry) select(entry);
        };

        // ---------- Step 2: how to fill the zone ----------
        const contentStep = async () => {
            const key = `${entry.id}:${transparent}`;
            if (key !== sceneKey) {
                show(1);
                say("Préparation du GIF…");
                const current = job;
                try {
                    const loaded = await engine.loadScene(entry, transparent);
                    if (gone() || current !== job) return;
                    scene = loaded;
                } catch (error) {
                    return fail("Impossible de préparer ce GIF.", error);
                }
                sceneKey = key;
                const [w, h_] = scene.size;
                const scale = DESIGN_SIDE / Math.max(w, h_);
                design = { width: Math.round(w * scale), height: Math.round(h_ * scale) };
                layers = [];
                strokes = [];
                selected = null;
                background = scene.seeThrough ? null : "#ffffff";
            }
            if (layers.length || strokes.length) return editorStep();

            const input = fileInput(async (file) => {
                if (await addPicture(file, { cover: true })) editorStep();
            });
            show(
                1,
                h(
                    "div",
                    { class: "gm__choices" },
                    h("button", { type: "button", class: "gm__choice", onclick: () => input.click() },
                        h("strong", {}, "Importer une image ou un GIF"),
                        h("span", {}, "Depuis ton téléphone ou ton PC")),
                    h("button", { type: "button", class: "gm__choice", onclick: () => { tool = "stickers"; editorStep(); } },
                        h("strong", {}, "Créer un canvas"),
                        h("span", {}, "Stickers, texte et dessin libre")),
                    input
                ),
                h("div", { class: "gm__bar" }, button("Retour", pickStep))
            );
        };

        // ---------- Layers ----------
        function fileInput(onFile) {
            const input = h("input", { type: "file", accept: "image/*", hidden: true });
            input.addEventListener("change", () => {
                const [file] = input.files;
                input.value = ""; // the same file can be picked again
                if (file) onFile(file);
            });
            return input;
        }

        // cover: fills the whole zone (main picture), otherwise sticker sized
        async function addPicture(source, { cover = false } = {}) {
            if (typeof source !== "string" && source.size > MAX_FILE) {
                say("Fichier trop lourd (25 Mo maximum).");
                return false;
            }
            say("Chargement…");
            let picture;
            try {
                picture = await engine.loadMedia(source, cover ? 800 : 320);
            } catch (error) {
                fail("Impossible de lire cette image.", error);
                return false;
            }
            if (gone()) return false;
            say();
            const scale = cover
                ? Math.max(design.width / picture.width, design.height / picture.height)
                : (design.height * 0.7) / Math.max(picture.width, picture.height);
            selected = {
                media: picture,
                width: picture.width,
                height: picture.height,
                x: design.width / 2,
                y: design.height / 2,
                scale,
                stretchX: 1,
                stretchY: 1,
                speed: 1, // animations only
                freeze: false, // at the end: stay on the last frame instead of looping
                angle: 0,
                flip: false,
            };
            layers.push(selected);
            return true;
        }

        const measure = h("canvas").getContext("2d");
        const sizeText = (layer) => {
            const size = design.height * 0.28;
            layer.font = `700 ${size}px ${layer.family}`;
            measure.font = layer.font;
            layer.width = measure.measureText(layer.text).width + size * 0.3;
            layer.height = size * 1.35;
        };

        // ---------- Rendering of the user content ----------
        // size on the canvas, stretching included
        const boxOf = (layer) => [
            layer.width * layer.scale * layer.stretchX,
            layer.height * layer.scale * layer.stretchY,
        ];
        // time: ms since the green screen appeared
        const frameOf = ({ media, speed, freeze }, time) => {
            const elapsed = time * speed;
            return media.at(freeze ? Math.min(elapsed, media.duration - 1) : elapsed);
        };
        const drawLayer = (ctx, layer, time) => {
            ctx.save();
            ctx.translate(layer.x, layer.y);
            ctx.rotate(layer.angle);
            ctx.scale(layer.scale * layer.stretchX * (layer.flip ? -1 : 1), layer.scale * layer.stretchY);
            if (layer.media) {
                ctx.drawImage(frameOf(layer, time), -layer.width / 2, -layer.height / 2);
            } else {
                ctx.font = layer.font;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                if (layer.outline) {
                    ctx.lineWidth = design.height * 0.045;
                    ctx.lineJoin = "round";
                    ctx.strokeStyle = layer.color === "#000000" ? "#ffffff" : "#000000";
                    ctx.strokeText(layer.text, 0, 0);
                }
                ctx.fillStyle = layer.color;
                ctx.fillText(layer.text, 0, 0);
            }
            ctx.restore();
        };

        const drawStroke = (ctx, stroke) => {
            ctx.save();
            ctx.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = stroke.size;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            ctx.moveTo(...stroke.points[0]);
            for (const point of stroke.points.length > 1 ? stroke.points.slice(1) : stroke.points) ctx.lineTo(...point);
            ctx.stroke();
            ctx.restore();
        };

        // content canvas = background + layers + drawing
        let content = null;
        let paint = null;
        const repaint = () => {
            const ctx = paint.getContext("2d");
            ctx.clearRect(0, 0, paint.width, paint.height);
            strokes.forEach((stroke) => drawStroke(ctx, stroke));
        };
        const renderContent = (time) => {
            const ctx = content.getContext("2d");
            ctx.clearRect(0, 0, content.width, content.height);
            if (background) {
                ctx.fillStyle = background;
                ctx.fillRect(0, 0, content.width, content.height);
            }
            layers.forEach((layer) => drawLayer(ctx, layer, time));
            ctx.drawImage(paint, 0, 0);
            return content;
        };
        const prepareCanvases = () => {
            content = engine.canvasOf(design.width, design.height);
            paint = engine.canvasOf(design.width, design.height);
            repaint();
        };
        const composeFrame = (i) =>
            scene.compose(i, renderContent(Math.max(0, scene.starts[i] - scene.zoneStart)), background && rgb(background));

        // ---------- Step 2: editor ----------
        const editorStep = () => {
            prepareCanvases();
            const margin = Math.round(Math.max(design.width, design.height) * MARGIN);
            const view = h("canvas", {
                class: "gm__canvas",
                width: design.width + margin * 2,
                height: design.height + margin * 2,
                "aria-label": "Zone de création",
                tabindex: "0",
            });
            const result = h("canvas", { class: "gm__canvas", width: scene.width, height: scene.height, hidden: true });
            const panel = h("div", { class: "gm__panel" });
            const selection = h("div", { class: "gm__selection" });
            let dirty = true;
            let preview = false;
            const changed = () => (dirty = true);

            const handleRadius = () => (14 * view.width) / (view.clientWidth || view.width);
            // corner used to resize / rotate, kept inside the canvas
            const handleOf = (layer) => {
                const [x, y] = boxOf(layer).map((side) => side / 2);
                const cos = Math.cos(layer.angle);
                const sin = Math.sin(layer.angle);
                const r = handleRadius();
                return [
                    Math.min(view.width - margin - r, Math.max(r - margin, layer.x + x * cos - y * sin)),
                    Math.min(view.height - margin - r, Math.max(r - margin, layer.y + x * sin + y * cos)),
                ];
            };

            const drawView = (time) => {
                const ctx = view.getContext("2d");
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.clearRect(0, 0, view.width, view.height);
                ctx.setLineDash([]); // left over from the previous drawing
                ctx.lineWidth = 1;
                ctx.translate(margin, margin);
                if (background) {
                    ctx.fillStyle = background;
                    ctx.fillRect(0, 0, design.width, design.height);
                }
                layers.forEach((layer) => drawLayer(ctx, layer, time));
                ctx.drawImage(paint, 0, 0);

                // dim what is outside of the green screen
                const points = scene.shape.map(([x, y]) => [x * design.width, y * design.height]);
                ctx.beginPath();
                ctx.rect(-margin, -margin, view.width, view.height);
                points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
                ctx.closePath();
                ctx.fillStyle = "rgba(0, 0, 40, .5)";
                ctx.fill("evenodd");
                ctx.beginPath();
                points.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
                ctx.closePath();
                ctx.lineWidth = handleRadius() / 7;
                ctx.setLineDash([handleRadius() * 0.6, handleRadius() * 0.4]);
                ctx.strokeStyle = "#fff";
                ctx.stroke();

                if (selected && tool !== "draw") {
                    const [w, h_] = boxOf(selected);
                    ctx.save();
                    ctx.translate(selected.x, selected.y);
                    ctx.rotate(selected.angle);
                    ctx.strokeStyle = "#ffe600";
                    ctx.strokeRect(-w / 2, -h_ / 2, w, h_);
                    ctx.restore();
                    ctx.setLineDash([]);
                    ctx.beginPath();
                    ctx.arc(...handleOf(selected), handleRadius(), 0, Math.PI * 2);
                    ctx.fillStyle = "#ffe600";
                    ctx.fill();
                    ctx.strokeStyle = "#000";
                    ctx.stroke();
                }
            };

            const loop = (now) => {
                if (gone()) return;
                const time = now % scene.duration;
                const animated = layers.some((layer) => layer.media?.animated);
                if (preview) {
                    let i = scene.count - 1;
                    while (i > 0 && scene.starts[i] > time) i--;
                    result.getContext("2d").putImageData(composeFrame(i), 0, 0);
                } else if (dirty || animated) {
                    drawView(now % scene.zoneDuration);
                    dirty = false;
                }
                frame = requestAnimationFrame(loop);
            };

            // ----- pointer: move, resize, rotate, pinch, draw -----
            const pointers = new Map();
            let gesture = null;
            let lastSelected = null;
            const position = (event) => {
                const box = view.getBoundingClientRect();
                return [
                    ((event.clientX - box.left) * view.width) / box.width - margin,
                    ((event.clientY - box.top) * view.height) / box.height - margin,
                ];
            };
            const hit = ([px, py]) =>
                [...layers].reverse().find((layer) => {
                    const dx = px - layer.x;
                    const dy = py - layer.y;
                    const cos = Math.cos(layer.angle);
                    const sin = Math.sin(layer.angle);
                    const [w, h_] = boxOf(layer);
                    return Math.abs(dx * cos + dy * sin) <= w / 2 && Math.abs(dy * cos - dx * sin) <= h_ / 2;
                });
            const between = (a, b) => ({
                distance: Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
                angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
                middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            });
            const resize = (layer, scale) => {
                const side = Math.max(layer.width, layer.height);
                layer.scale = Math.min((DESIGN_SIDE * 6) / side, Math.max(24 / side, scale));
            };

            view.addEventListener("pointerdown", (event) => {
                event.preventDefault();
                view.focus({ preventScroll: true });
                try {
                    view.setPointerCapture(event.pointerId);
                } catch { /* pointer already gone */ }
                const point = position(event);
                pointers.set(event.pointerId, point);

                if (tool === "draw") {
                    if (pointers.size > 1) return;
                    const stroke = { ...brush, points: [point] };
                    strokes.push(stroke);
                    drawStroke(paint.getContext("2d"), stroke);
                    gesture = { type: "draw", id: event.pointerId, stroke };
                } else if (pointers.size === 2 && (selected || lastSelected)) {
                    // the first finger may have landed beside the element
                    if (!selected) select(lastSelected);
                    const [a, b] = pointers.values();
                    gesture = { type: "pinch", start: between(a, b), layer: { ...selected } };
                } else if (selected && Math.hypot(...handleOf(selected).map((v, i) => v - point[i])) <= handleRadius() * 1.8) {
                    const from = between([selected.x, selected.y], point);
                    gesture = { type: "handle", start: from, layer: { ...selected } };
                } else {
                    const layer = hit(point) || null;
                    lastSelected = layers.includes(selected) ? selected : null;
                    select(layer);
                    gesture = layer && { type: "move", offset: [point[0] - layer.x, point[1] - layer.y] };
                }
                changed();
            });

            view.addEventListener("pointermove", (event) => {
                if (!pointers.has(event.pointerId)) return;
                const point = position(event);
                pointers.set(event.pointerId, point);
                if (!gesture) return;
                if (gesture.type === "draw") {
                    if (gesture.id !== event.pointerId) return;
                    const { points } = gesture.stroke;
                    const from = points[points.length - 1];
                    points.push(point);
                    drawStroke(paint.getContext("2d"), { ...gesture.stroke, points: [from, point] });
                } else if (!selected) {
                    return;
                } else if (gesture.type === "move") {
                    // the centre stays reachable
                    selected.x = Math.min(design.width + margin, Math.max(-margin, point[0] - gesture.offset[0]));
                    selected.y = Math.min(design.height + margin, Math.max(-margin, point[1] - gesture.offset[1]));
                } else if (gesture.type === "handle") {
                    const now = between([selected.x, selected.y], point);
                    resize(selected, (gesture.layer.scale * now.distance) / gesture.start.distance);
                    selected.angle = gesture.layer.angle + now.angle - gesture.start.angle;
                } else if (pointers.size === 2) {
                    const [a, b] = pointers.values();
                    const now = between(a, b);
                    resize(selected, (gesture.layer.scale * now.distance) / gesture.start.distance);
                    selected.angle = gesture.layer.angle + now.angle - gesture.start.angle;
                    selected.x = gesture.layer.x + now.middle[0] - gesture.start.middle[0];
                    selected.y = gesture.layer.y + now.middle[1] - gesture.start.middle[1];
                }
                changed();
            });

            const release = (event) => {
                pointers.delete(event.pointerId);
                gesture = null;
            };
            view.addEventListener("pointerup", release);
            view.addEventListener("pointercancel", release);
            view.addEventListener("wheel", (event) => {
                if (!selected || tool === "draw") return;
                event.preventDefault();
                if (event.shiftKey) selected.angle += Math.sign(event.deltaY || event.deltaX) * 0.08;
                else resize(selected, selected.scale * (event.deltaY < 0 ? 1.08 : 1 / 1.08));
                changed();
            }, { passive: false });
            view.addEventListener("keydown", (event) => {
                if (event.key === "Delete" || event.key === "Backspace") remove();
            });

            // ----- actions on the selected layer -----
            const remove = () => {
                if (!selected) return;
                layers.splice(layers.indexOf(selected), 1);
                select(null);
            };
            const reorder = (toFront) => {
                layers.splice(layers.indexOf(selected), 1);
                layers[toFront ? "push" : "unshift"](selected);
                changed();
            };
            const slider = (label, { min, max, step, value, text, onInput }) => {
                const input = h("input", { type: "range", min, max, step, "aria-label": label });
                input.value = value; // after min / max, or it gets clamped
                const output = h("output", {}, text(value));
                input.addEventListener("input", () => {
                    onInput(Number(input.value));
                    output.textContent = text(Number(input.value));
                    changed();
                });
                return h("label", { class: "gm__slider" }, h("span", {}, label), input, output);
            };
            const settings = (layer) => {
                // logarithmic: the middle of the slider is the original ratio
                const stretch = (label, key) =>
                    slider(label, {
                        min: -2,
                        max: 2,
                        step: 0.05,
                        value: Math.log2(layer[key]),
                        text: (v) => `${Math.round(2 ** v * 100)} %`,
                        onInput: (v) => (layer[key] = 2 ** v),
                    });
                const rows = [
                    stretch("Largeur", "stretchX"),
                    stretch("Hauteur", "stretchY"),
                    button("Ratio d'origine", () => {
                        layer.stretchX = layer.stretchY = 1;
                        showSelection();
                        changed();
                    }),
                ];
                if (layer.media?.animated) {
                    const ending = (label, freeze) =>
                        button(label, () => {
                            layer.freeze = freeze;
                            showSelection();
                            changed();
                        }, { "aria-pressed": String(layer.freeze === freeze) });
                    rows.push(
                        slider("Vitesse", {
                            min: 0.25,
                            max: 4,
                            step: 0.25,
                            value: layer.speed,
                            text: (v) => `× ${v}`,
                            onInput: (v) => (layer.speed = v),
                        }),
                        h("div", { class: "gm__row" }, "À la fin :", ending("Boucle", false), ending("Figer", true))
                    );
                }
                return h("div", { class: "gm__settings" }, rows);
            };
            const showSelection = () => {
                selection.replaceChildren(
                    ...(selected && tool !== "draw"
                        ? [
                              button("Miroir", () => { selected.flip = !selected.flip; changed(); }),
                              button("Devant", () => reorder(true)),
                              button("Derrière", () => reorder(false)),
                              button("Supprimer", remove),
                              settings(selected),
                          ]
                        : [h("span", { class: "gm__hint" }, tool === "draw"
                              ? "Dessine directement sur la zone."
                              : "Touche un élément pour le déplacer. Rond jaune ou deux doigts : taille et rotation.")])
                );
            };
            const select = (layer) => {
                const before = selected;
                selected = layer;
                if (layer && !layer.media && tool !== "text") setTool("text");
                else if (tool === "text" && before !== layer) setTool("text"); // refresh the fields
                showSelection();
                changed();
            };

            // ----- tool panels -----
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
            const picker = fileInput(async (file) => {
                if (await addPicture(file, { cover: tool === "image" })) select(selected);
            });

            const panels = {
                image: () => [
                    button("Importer une image ou un GIF", () => picker.click()),
                ],
                stickers: () => [
                    h(
                        "div",
                        { class: "gm__stickers" },
                        STICKERS.map((file) =>
                            h("button", {
                                type: "button",
                                class: "gm__sticker",
                                "aria-label": `Ajouter ${file.split(".")[0]}`,
                                onclick: async () => {
                                    if (await addPicture(STICKER_DIR + file)) select(selected);
                                },
                            }, h("img", { src: `${STICKER_DIR}thumbs/${file.split(".")[0]}.png`, alt: "" }))
                        ),
                        button("Mon image…", () => picker.click())
                    ),
                ],
                text: () => {
                    const current = () => (selected && !selected.media ? selected : null);
                    const style = current() || textStyle;
                    const input = h("input", {
                        type: "text",
                        class: "gm__input",
                        placeholder: "Ton texte",
                        maxlength: "60",
                        "aria-label": "Texte",
                        value: current()?.text || "",
                    });
                    const apply = (change) => {
                        Object.assign(textStyle, change);
                        const layer = current();
                        if (!layer) return;
                        Object.assign(layer, change);
                        sizeText(layer);
                        // the web font may still be loading: measure again after
                        document.fonts.load(layer.font).then(() => { sizeText(layer); changed(); });
                        changed();
                    };
                    const add = () => {
                        const layer = {
                            ...textStyle,
                            text: input.value.trim() || "Ton texte",
                            x: design.width / 2,
                            y: design.height / 2,
                            scale: 1,
                            stretchX: 1,
                            stretchY: 1,
                            angle: 0,
                            flip: false,
                        };
                        sizeText(layer);
                        resize(layer, Math.min(1, (design.width * 0.9) / layer.width));
                        layers.push(layer);
                        selected = layer;
                        apply({});
                        setTool("text");
                    };
                    input.addEventListener("input", () => {
                        const layer = current();
                        if (!layer) return;
                        layer.text = input.value || " ";
                        sizeText(layer);
                        changed();
                    });
                    input.addEventListener("keydown", (event) => {
                        // Escape would close the whole window
                        if (event.key === "Escape") event.stopPropagation();
                        if (event.key === "Enter") current() ? input.blur() : add();
                    });
                    const fonts = h(
                        "div",
                        { class: "gm__fonts" },
                        FONTS.map(({ label, family }) =>
                            h("button", {
                                type: "button",
                                class: "xp-win-btn",
                                style: `font-family:${family}`,
                                "aria-pressed": String(style.family === family),
                                onclick: (event) => {
                                    [...fonts.children].forEach((b) => b.setAttribute("aria-pressed", String(b === event.currentTarget)));
                                    apply({ family });
                                },
                            }, label)
                        )
                    );
                    const outline = h("input", { type: "checkbox", checked: style.outline });
                    outline.addEventListener("change", () => apply({ outline: outline.checked }));
                    return [
                        h("div", { class: "gm__row" }, input, button("Ajouter", add)),
                        fonts,
                        swatches(style.color, (color) => apply({ color })),
                        h("label", { class: "gm__check" }, outline, "Contour"),
                    ];
                },
                draw: () => {
                    const size = h("input", { type: "range", min: "4", max: "80", value: String(brush.size) });
                    size.addEventListener("input", () => (brush.size = Number(size.value)));
                    const eraser = button("Gomme", () => {
                        brush.erase = !brush.erase;
                        eraser.setAttribute("aria-pressed", String(brush.erase));
                    }, { "aria-pressed": String(brush.erase) });
                    return [
                        swatches(brush.color, (color) => {
                            brush.color = color;
                            brush.erase = false;
                            eraser.setAttribute("aria-pressed", "false");
                        }),
                        h("label", { class: "gm__row" }, "Taille", size),
                        h(
                            "div",
                            { class: "gm__row" },
                            eraser,
                            button("Annuler", () => { strokes.pop(); repaint(); changed(); }),
                            button("Tout effacer", () => { strokes = []; repaint(); changed(); })
                        ),
                    ];
                },
                background: () => [
                    scene.seeThrough &&
                        button("Transparent", () => { background = null; setTool("background"); }, {
                            "aria-pressed": String(!background),
                        }),
                    swatches(background, (color) => { background = color; changed(); }),
                ],
            };

            const TOOLS = [["image", "Image"], ["stickers", "Stickers"], ["text", "Texte"], ["draw", "Dessin"], ["background", "Fond"]];
            const tabs = TOOLS.map(([id, label]) =>
                h("button", { type: "button", class: "gm__tab", onclick: () => setTool(id) }, label)
            );
            function setTool(id) {
                tool = id;
                tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(TOOLS[i][0] === id)));
                panel.replaceChildren(...panels[id]().filter(Boolean));
                showSelection();
                changed();
            }

            const previewButton = button("Aperçu", () => {
                preview = !preview;
                view.hidden = preview;
                result.hidden = !preview;
                previewButton.textContent = preview ? "Modifier" : "Aperçu";
                changed();
            });

            show(
                1,
                h(
                    "div",
                    { class: "gm__editor" },
                    h("div", { class: `gm__stage${background ? "" : " is-see-through"}` }, view, result),
                    h(
                        "div",
                        { class: "gm__tools" },
                        selection,
                        h("div", { class: "gm__tabs" }, tabs),
                        panel,
                        picker
                    )
                ),
                h(
                    "div",
                    { class: "gm__bar" },
                    button("Retour", pickStep),
                    previewButton,
                    button("Créer le GIF", () => resultStep(), { class: "xp-win-btn--default" })
                )
            );
            setTool(tool);
            frame = requestAnimationFrame(loop);
        };

        // ---------- Step 3: result ----------
        const resultStep = async () => {
            const progress = h("progress", { max: "1", value: "0", "aria-label": "Création du GIF" });
            const holder = h("div", { class: "gm__result" }, h("p", {}, "Création du GIF…"), progress);
            const actions = h("div", { class: "gm__bar" }, button("Modifier", editorStep));
            show(2, holder, actions);
            const current = job;
            const cancelled = () => gone() || current !== job;

            let blob;
            try {
                await document.fonts.ready;
                blob = await engine.encodeGif(scene, composeFrame, {
                    onProgress: (value) => (progress.value = value),
                    cancelled,
                });
            } catch (error) {
                if (!cancelled()) fail("La création du GIF a échoué.", error);
                return;
            }
            if (!blob || cancelled()) return;

            if (resultUrl) URL.revokeObjectURL(resultUrl);
            resultUrl = URL.createObjectURL(blob);
            const name = `${entry.name}-beyzone.gif`;
            const file = new File([blob], name, { type: "image/gif" });

            holder.replaceChildren(
                h("img", { src: resultUrl, alt: "Ton GIF", width: scene.width, height: scene.height }),
                h("p", {}, `${(blob.size / 1024 / 1024).toFixed(1)} Mo`)
            );
            actions.append(
                button("Nouveau", () => { sceneKey = ""; entry = null; pickStep(); }),
                // phones: share sheet (save to photos, Discord…)
                ...(navigator.canShare?.({ files: [file] })
                    ? [button("Partager", () => navigator.share({ files: [file] }).catch(() => {}))]
                    : []),
                h("a", { class: "xp-win-btn xp-win-btn--default gm__download", href: resultUrl, download: name }, "Télécharger")
            );
        };

        pickStep();

        return () => {
            abort.abort();
            cancelAnimationFrame(frame);
            if (resultUrl) URL.revokeObjectURL(resultUrl);
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Gif Maker": mount };
})();
