// Shared parts of the Maia-card Game: card list, card element with its
// holographic tilt, and the full-size viewer. Styles in css/cards.css.
(() => {
    "use strict";

    const FOLDER = "../ressources/cards/"; // relative to index.html
    const SECRET = "shiny"; // rarity of the secret cards: not in the collection until found
    const LOREM = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor.";

    let me = null; // username of the signed-in player
    const watchers = new Set();
    document.addEventListener("xp:session", ({ detail }) => {
        me = detail.username;
        watchers.forEach((redraw) => redraw());
    });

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

    // ---------- Sound of the rare cards ----------
    // epic or better: a sound while the mouse is over the card, or the card is
    // looked at in the viewer. One shared sound: it never overlaps itself.
    const RARE = ["shiny", "legendaire", "epic"];
    const rareSound = new Audio("../ressources/sounds/legendary_hover.wav"); // relative to index.html
    rareSound.preload = "auto";
    rareSound.volume = 0.6;
    const stopRare = () => {
        rareSound.pause();
        rareSound.currentTime = 0;
    };
    const playRare = () => {
        if (!rareSound.paused) return;
        rareSound.currentTime = 0;
        rareSound.play().catch(() => {}); // refused without a prior click: stays silent
    };
    // ---------- Sound of some cards ----------
    // A card can have a sound of its own, played once each time it is turned over
    // or opened (opening of a pack, summary, collection):
    // card id -> [file of ressources/sounds, volume]
    // (none for the moment; example: "holyMaia": ["file.mp3", 0.3])
    const CARD_SOUNDS = {};
    const cardAudios = {};
    const cardSound = (card) => {
        const entry = CARD_SOUNDS[card.id];
        if (!entry) return;
        const [file, volume] = entry;
        const audio = (cardAudios[file] ||= Object.assign(new Audio("../ressources/sounds/" + encodeURIComponent(file)), {
            preload: "auto",
            volume,
        }));
        audio.currentTime = 0; // a new click starts it again, it never overlaps itself
        audio.play().catch(() => {}); // refused without a prior click: stays silent
    };

    // Plays it while the mouse is over `slot` (not on touch screens) when faceUp().
    // Returns a function to call again when the card turns under a still pointer.
    const hoverSound = (slot, card, faceUp = () => true) => {
        const over = () => {
            if (RARE.includes(card.rarity.id) && faceUp() && slot.matches(":hover")) playRare();
        };
        slot.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && over());
        slot.addEventListener("pointerleave", stopRare);
        return over;
    };

    // ---------- Card list ----------
    let listPromise = null;
    // { cardsPerPack, rarities, collections: [{ name, cards: [card] }], byId }
    const load = () => {
        listPromise ??= (async () => {
            // texts.json (title and text of each card) is optional: without it, a card shows its file name
            const [response, texts] = await Promise.all([
                fetch(`${FOLDER}cards.json`),
                fetch(`${FOLDER}texts.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
            ]);
            if (!response.ok) throw new Error(`cards.json : erreur ${response.status}`);
            const config = await response.json();
            specials = new Map((config.shop?.specials ?? []).map((special) => [special.id, special]));
            bannerFocus = config.shop?.bannerFocus ?? {};
            noBanner = new Set(config.shop?.noBanner ?? []);
            bannerRatio = config.shop?.bannerRatio ?? {};
            const byId = new Map();
            const collections = config.collections.map(({ name, cards }) => ({
                name,
                // rarest first
                cards: config.rarities.flatMap((rarity) =>
                    (cards[rarity.id] || []).map((id) => {
                        const card = {
                            id,
                            title: texts[id]?.title || id,
                            text: texts[id]?.text || LOREM,
                            rarity,
                            collection: name,
                            secret: rarity.id === SECRET,
                            art: config.art[id],
                        };
                        byId.set(id, card);
                        return card;
                    })
                ),
            }));
            return { ...config, collections, byId };
        })().catch((error) => {
            listPromise = null; // try again next time
            throw error;
        });
        return listPromise;
    };

    // the picture of a card: ressources/cards/collections/<collection>/<rarity>/<card>.<gif|png|webp>
    const gifOf = (card) => `${FOLDER}collections/${card.art.split("/").map(encodeURIComponent).join("/")}`;
    const thumbOf = (card) => `${FOLDER}thumbs/${encodeURIComponent(card.id)}.webp`;
    // Cosmetics of the shop, made from a card: the round profile icon (the thumbnail), and the
    // banner (background of the rows of the rankings, through the variable --banner): made from
    // the original picture, see banners() in tools/build-cards.py
    // The special icons of the shop (cards.json, "shop" > "specials") are not cards: their
    // picture is in ressources/background (known once load() is done)
    const BACKGROUND = "../ressources/background/";
    let specials = new Map();
    let bannerFocus = {};
    let noBanner = new Set(); // cards.json "shop" > "noBanner": cards whose banner is not sold
    let bannerRatio = {};
    const thumbById = (id) =>
        specials.has(id)
            ? `${BACKGROUND}thumbs/${encodeURIComponent(specials.get(id).file.replace(/\.[^.]+$/, ""))}.webp`
            : `${FOLDER}thumbs/${encodeURIComponent(id)}.webp`;
    // Without an icon: the pawn of the Start menu
    const PAWN = "https://cdn.jsdelivr.net/gh/olja-milovic/windows-xp-assets@main/assets/avatar.webp";
    const avatar = (id, className = "") =>
        h("img", {
            class: `cg__avatar${id ? "" : " cg__avatar--default"} ${className}`.trim(),
            src: id ? thumbById(id) : PAWN,
            alt: "",
            draggable: "false",
            loading: "lazy",
        });
    // (an address in a custom property is read from the stylesheet that uses it: so a full one)
    // The picture fills the width of the row; --fy is the point of it (0 top, 1 bottom) put in
    // the middle of the row on a phone, --fy-d on a computer ("bannerFocus" in cards.json:
    // [phone, computer]); --ratio is the height / width of the picture
    const bannerStyle = (id) => {
        if (!id) return null;
        const focus = [].concat(bannerFocus[id] ?? 0.3);
        const url = new URL(`${FOLDER}banners/${encodeURIComponent(id)}.webp`, document.baseURI).href;
        return `--banner:url("${url}");--fy:${focus[0]};--fy-d:${focus[1] ?? focus[0]};--ratio:${bannerRatio[id] ?? 1}`;
    };

    // ---------- Statistics (Raid) ----------
    // PV (green) and ATTQ (blue magic, red physical) of the cards of the signed-in player, drawn by the
    // database (supabase/cards.sql, card_stats). A card element shows them when it is made with `stats`:
    // `true` (the player's own: they are painted again when they change) or { hp, atk, kind }.
    let mine = { stats: {}, pending: [] };
    const statsOf = (id) => mine.stats[id] ?? null;
    const pending = () => mine.pending;
    const fmtStat = (n) => Number(n).toLocaleString("fr-FR");
    const KIND = { m: ["Magie", "stat--magic"], p: ["Physique", "stat--physical"] };
    const paintStats = (node, stat) => {
        if (!stat) return node.replaceChildren();
        const [kindLabel, kindClass] = KIND[stat.kind] ?? KIND.p;
        node.replaceChildren(
            h("span", { class: "stat stat--hp", title: "Points de vie" }, h("b", {}, "PV"), fmtStat(stat.hp)),
            h("span", { class: `stat ${kindClass}`, title: `Attaque ${kindLabel.toLowerCase()}` }, h("b", {}, "ATTQ"), fmtStat(stat.atk))
        );
    };
    const repaintStats = () =>
        document.querySelectorAll(".card__stats[data-card]").forEach((node) => paintStats(node, statsOf(node.dataset.card)));
    const refreshStats = async () => {
        const client = window.BEYZONE_DB;
        if (!client) return mine;
        const { data, error } = await client.rpc("card_stats");
        if (error) {
            console.warn("[Beyzone] Statistiques des cartes :", error.message);
            return mine;
        }
        mine = { stats: data.stats ?? {}, pending: data.pending ?? [] };
        repaintStats();
        document.dispatchEvent(new CustomEvent("xp:stats", { detail: mine }));
        return mine;
    };
    // Duplicate: keep the card owned, or the new one
    const chooseStats = async (card, keepNew) => {
        const { data, error } = await window.BEYZONE_DB.rpc("choose_card_stats", { card, keep_new: keepNew });
        if (error) throw new Error(error.message);
        mine = { stats: data.stats ?? {}, pending: data.pending ?? [] };
        repaintStats();
        document.dispatchEvent(new CustomEvent("xp:stats", { detail: mine }));
        return mine;
    };
    document.addEventListener("xp:session", ({ detail }) => {
        mine = { stats: {}, pending: [] };
        repaintStats();
        if (detail.username) refreshStats();
    });
    const statsRow = (card, stats) => {
        if (!stats) return null;
        const row = h("div", { class: "card__stats" });
        if (stats === true) {
            row.dataset.card = card.id;
            paintStats(row, statsOf(card.id));
        } else paintStats(row, stats);
        return row;
    };

    // ---------- Card element ----------
    // animated: the GIF (heavy) instead of the still preview. down: back shown.
    // tags: { isNew, copies } of a card just opened: a NEW sticker (first copy)
    // or, from the second copy on, the number of copies owned (x2, x3…)
    const element = (card, { animated = false, down = false, tags = null, stats = null } = {}) =>
        h(
            "div",
            {
                class: `card card--${card.rarity.id} card--full${down ? " is-down" : ""}${tags?.isNew ? " has-new" : ""}${tags?.copies > 1 ? " has-extra" : ""}`,
                style: `--rarity:${card.rarity.color}`,
            },
            h(
                "div",
                { class: "card__tilt" },
                h(
                    "div",
                    { class: "card__flip" },
                    h(
                        "div",
                        { class: "card__face card__front" },
                        h("div", { class: "card__name" }, card.title),
                        h("img", {
                            class: "card__art",
                            src: animated ? gifOf(card) : thumbOf(card),
                            alt: "",
                            loading: animated ? null : "lazy",
                            draggable: "false",
                        }),
                        h("p", { class: "card__text" }, card.text),
                        statsRow(card, stats),
                        h("div", { class: "card__foot" },
                            h("span", {}, card.rarity.label),
                            h("span", {}, `${card.rarity.points} pts`)),
                        h("div", { class: "card__holo" }),
                        h("div", { class: "card__glare" })
                    ),
                    h("div", { class: "card__face card__back", "aria-hidden": "true" }, h("span", {}, "Maia-card")),
                    // above the card, so they may stick out of its corners
                    tags && (tags.isNew || tags.copies > 1) &&
                        h(
                            "div",
                            { class: "card__tags" },
                            tags.isNew && h("span", { class: "card__new" }, h("b", {}, "NEW")),
                            tags.copies > 1 &&
                                h(
                                    "span",
                                    {
                                        class: "card__extra",
                                        role: "img",
                                        "aria-label": `${tags.copies} exemplaires au total`,
                                    },
                                    `x${tags.copies}`
                                )
                        )
                )
            )
        );

    // Holographic effect adapted from simeydotme's CodePen (PrQKgo): the card
    // leans towards the pointer and the two reflection layers slide with it.
    // At rest (is-idle) it moves by itself.
    const tilt = (node) => {
        const move = (event) => {
            const box = node.getBoundingClientRect();
            const part = (v) => Math.abs(Math.floor(Math.min(1, Math.max(0, v)) * 100) - 100);
            const px = part((event.clientX - box.left) / box.width);
            const py = part((event.clientY - box.top) / box.height);
            const lp = 50 + (px - 50) / 1.5;
            const tp = 50 + (py - 50) / 1.5;
            const vars = {
                "--lp": `${lp}%`, // gradient
                "--tp": `${tp}%`,
                "--sx": `${50 + (px - 50) / 7}%`, // sparkles
                "--sy": `${50 + (py - 50) / 7}%`,
                "--o": (20 + Math.abs(50 - px + (50 - py)) * 1.5) / 100,
                "--rx": `${((tp - 50) / 2) * -1}deg`,
                "--ry": `${((lp - 50) / 1.5) * 0.5}deg`,
            };
            for (const [name, value] of Object.entries(vars)) node.style.setProperty(name, value);
            node.classList.add("is-active");
        };
        const rest = () => {
            node.classList.remove("is-active");
            for (const name of ["--lp", "--tp", "--sx", "--sy", "--o", "--rx", "--ry"]) node.style.removeProperty(name);
        };
        node.addEventListener("pointermove", move);
        node.addEventListener("pointerdown", move);
        node.addEventListener("pointerleave", rest);
        node.addEventListener("pointercancel", rest);
        node.addEventListener("pointerup", (event) => event.pointerType !== "mouse" && rest());
    };

    // Full-size card over the page `host` (which must be position: relative)
    const view = (host, card, note, tags, stats = null) => {
        const node = element(card, { animated: true, tags, stats });
        node.classList.add("is-idle");
        tilt(node);
        hoverSound(node, card);
        cardSound(card); // the card is opened
        const close = () => {
            clearTimeout(started);
            stopRare();
            layer.remove();
        };
        const layer = h(
            "div",
            { class: "cg__viewer", onclick: (event) => event.target === layer && close() },
            node,
            note && h("p", {}, note),
            button("Fermer", close)
        );
        layer.addEventListener("keydown", (event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation(); // Escape would close the whole window
            close();
        });
        host.append(layer);
        layer.querySelector("button").focus({ preventScroll: true });
        // looking at a rare card (a little later: the page under the viewer
        // first loses the pointer, which stops the sound)
        const started = setTimeout(() => RARE.includes(card.rarity.id) && playRare(), 150);
    };

    window.BeyzoneCards = {
        h,
        button,
        load,
        gifOf,
        thumbById,
        specialOf: (id) => specials.get(id),
        avatar,
        bannerStyle,
        // does the shop sell a banner of this card? (not a GIF, and not one of "noBanner")
        hasBanner: (card) => !card.art.toLowerCase().endsWith(".gif") && !noBanner.has(card.id),
        element,
        statsOf,
        pending,
        refreshStats,
        chooseStats,
        tilt,
        hoverSound,
        stopRare,
        cardSound,
        view,
        me: () => me,
        // calls redraw when the player signs in or out; returns the unsubscribe
        watch: (redraw) => {
            watchers.add(redraw);
            return () => watchers.delete(redraw);
        },
    };
})();
