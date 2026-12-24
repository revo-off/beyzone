// Achievements: medals won by the players with an account (see supabase/achievements.sql).
// - the other scripts only send events: `xp:ach` { key }, `xp:ach-add` { counter, amount } and
//   `xp:ach-sync` (something changed that the server can count: packs opened...);
// - a balloon above the clock tells what was won (the medals pile up, then fade one by one);
// - the "Achievements" app lists the medals, with how many players have each one;
// - the medals chosen (3 at most) are shown next to the name in the rankings: BeyzoneAch.medals(name).
// The way to win a medal stays hidden until it is won. Styles in css/achievements.css.
(() => {
    "use strict";

    const IMAGES = "../ressources/Achievement/"; // relative to index.html
    const SOUND = "../ressources/sounds/achievement.wav";
    const SOUND_LOST = "../ressources/sounds/achievement-lost.wav"; // a lower one: a medal is taken back
    const FADE_AFTER = 5000; // ms before the first medal of a balloon fades
    const FADE_GAP = 900; // ms between two medals
    const MAX_SHOWN = 3;

    // ---------- The list (the levels must be the ones of ach_levels() in achievements.sql) ----------
    const plural = (n, word) => `${n.toLocaleString("fr-FR")} ${word}${n > 1 ? "s" : ""}`;
    const LIST = [
        { key: "depart", title: "Un bon départ !", hint: "Tu as cliqué sur le bouton Démarrer." },
        { key: "nouveau", title: "Salut je suis nouveau !", hint: "Tu t'es connecté à ton compte pour la première fois." },
        { key: "glace", title: "Briser la glace !", hint: "Tu as brisé l'écran pour la première fois." },
        { key: "tout_casse", title: "Oups j'ai tout cassé", hint: "Tu as complètement brisé l'écran." },
        { key: "artiste", title: "Artiste peintre", hint: "Tu as fait ton premier dessin avec Paint." },
        { key: "explosif", title: "Explosif !", hint: "Tu as lancé le feu d'artifice." },
        { key: "conduite", title: "As de la conduite", hint: "Tu as terminé une course Maiakart sans aucun crash." },
        { family: "packs", title: "Roi des packs", levels: [10, 50, 100, 500, 1000, 2000], hint: (n) => `Ouvre ${plural(n, "paquet")}.` },
        { family: "megas", title: "Roi des megapacks", levels: [1, 5, 10, 50, 100, 500], hint: (n) => `Ouvre ${plural(n, "Mega pack")}.` },
        { family: "rows", title: "Esquivman", levels: [50, 100, 200, 500, 1000, 5000, 10000, 50000, 100000, 500000], hint: (n) => `Traverse ${plural(n, "rangée")} dans Maia-squive.` },
        {
            family: "crash",
            title: "Roi du carambolage",
            levels: [10, 50, 100, 200, 500, 1000, 5000, 10000, 50000, 100000],
            hint: (n) => `Fais ${plural(n, "crash")} dans Maiakart et Maia-squive (une mort compte pour un crash).`,
        },
        { key: "boutiste", title: "Jusqu'au-boutiste", hint: "Tu as complété toutes les collections (il se perd si une carte ou une collection est ajoutée)." },
        { key: "fan_maia", title: "Fan 2 Maia", hint: "Tu as complété la collection Maia." },
        { key: "fan_duddy", title: "Fan 2 Duddy", hint: "Tu as complété la collection Duddy." },
        { key: "fan_lunaris", title: "Fan 2 Lunaris", hint: "Tu as complété la collection Lunaris." },
        { key: "fan_bellegarde", title: "Fan de Bellegarde", hint: "Tu as complété la collection Bellegarde." },
        { key: "noel", title: "C'est Noël !!!", hint: "Tu as tiré sur la tirette de Noël." },
        { key: "depuis", title: "Depuis", hint: "Tu as créé ton compte." },
        { key: "premier_jour", title: "Membre du premier jour", hint: "Tu as rejoint la Mafiabey le jour de sa création !" },
        { key: "revolution", title: "Révolution", hint: "Tu as touché le Don Maia avec une tomate." },
        { key: "editeur_gif", title: "Editeur de gif", hint: "Tu as téléchargé un GIF fait avec Gif Maker ou Gif Effect." },
        { key: "copieur", title: "Copiteur", hint: "Tu as copié ou téléchargé un GIF de la banque de gif." },
        { key: "jval", title: "Jval de Troie", hint: "Tu as fermé l'alerte « Vous avez été piraté ! »." },
        { key: "hacker", title: "Hacker pro", hint: "Tu as supprimé toutes les fenêtres du virus." },
        { key: "megaclown", title: "Mega clown", hint: "Tu as ouvert une carte commune dans un Mega pack... quelle déception !" },
        { key: "tresor", title: "Treasure Hunter", hint: "Tu as acheté toute la boutique (il se perd quand un nouvel objet y arrive).", lost: "Un nouvel objet est arrivé dans la boutique." },
        { key: "boss_slayer", title: "Boss Slayer", hint: "Tu as participé à la défaite d'un boss du Raid du mois." },
        { key: "lasthit", title: "Lasthit", hint: "Tu as donné le dernier coup à un boss du Raid du mois." },
        { key: "mvp", title: "MVP", hint: "Tu as infligé le plus de dégâts lors d'un Raid du mois terminé." },
        {
            key: "shiny",
            secret: true, // not in the list until it is won: nobody must know that shiny cards exist
            title: "Brillance suprême",
            hint: "Tu as trouvé toutes les cartes secrètes (il se perd quand une nouvelle carte secrète apparaît).",
            lost: "Une nouvelle carte secrète est apparue.",
        },
        { key: "cent", title: "100%", hint: "Tu as obtenu tous les achievements, sauf ceux des paquets et des megapacks (il se perd quand un nouvel achievement est ajouté).", lost: "Un nouvel achievement a été ajouté." },
    ];
    const FAMILIES = LIST.filter((entry) => entry.family);
    const SOLO = LIST.filter((entry) => entry.key);
    const LOST = { boutiste: "Une nouvelle carte ou une nouvelle collection a été ajoutée." }; // why a medal is taken back

    const dayText = (day) => (day ? day.split("-").reverse().join("/") : "");
    const parse = (key) => {
        const match = /^([a-z]+)_(\d+)$/.exec(key);
        const family = match && FAMILIES.find((entry) => entry.family === match[1]);
        return family ? { family, level: Number(match[2]) } : null;
    };
    const titleOf = (key, day) => {
        const parsed = parse(key);
        if (parsed) return `${parsed.family.title} niv${parsed.level}`;
        const entry = SOLO.find((item) => item.key === key);
        if (!entry) return key;
        return key === "depuis" ? `Depuis : ${dayText(day) || "…"}` : entry.title;
    };
    const medalUrl = (key) => `${IMAGES}${key}.png`;

    // ---------- State and calls ----------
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

    let me = null; // username of the signed-in player (the medals are for the players with an account)
    let state = null; // { done: { key: day }, selected: [keys], progress: { packs, megas, rows, crash }, since }
    const watchers = new Set();
    let queue = Promise.resolve();

    const call = (name, args = {}) => {
        const run = async () => {
            const client = window.BEYZONE_DB;
            if (!client || !me) return null;
            const { data, error } = await client.rpc(name, args);
            if (error) {
                console.error(`[Beyzone] Achievements (${name}) :`, error.message);
                return null;
            }
            return data;
        };
        queue = queue.then(run, run); // one call after the other: the state stays in order
        return queue;
    };

    const take = (data) => {
        if (!data || !data.done) return;
        state = data;
        if (me) medalCache.set(me, (data.selected || []).map((k) => ({ k, d: data.done[k] })));
        if (data.new?.length) notify(data.new, data);
        if (data.lost?.length) toast.lost(data.lost);
        watchers.forEach((redraw) => redraw());
    };

    const sync = async (report = []) => take(await call("ach_sync", { report }));

    // events: grouped for a moment (a few at once make one call)
    let reports = new Set();
    let reportTimer = 0;
    const report = (key) => {
        if (!me || state?.done?.[key]) return;
        reports.add(key);
        clearTimeout(reportTimer);
        reportTimer = setTimeout(() => {
            const list = [...reports];
            reports = new Set();
            sync(list);
        }, 250);
    };
    let counts = {};
    let countTimer = 0;
    const add = (counter, amount) => {
        if (!me || !(amount > 0)) return;
        counts[counter] = (counts[counter] || 0) + amount;
        clearTimeout(countTimer);
        countTimer = setTimeout(flushCounts, 1500);
    };
    const flushCounts = async () => {
        clearTimeout(countTimer);
        const pending = counts;
        counts = {};
        for (const [counter, amount] of Object.entries(pending)) take(await call("ach_add", { counter, amount }));
    };

    document.addEventListener("xp:ach", ({ detail }) => report(detail.key));
    document.addEventListener("xp:ach-add", ({ detail }) => add(detail.counter, detail.amount));
    document.addEventListener("xp:ach-sync", () => me && (flushCounts(), sync()));
    document.addEventListener("xp:party", () => report("explosif")); // the show of the "revo" button
    document.addEventListener("xp:session", ({ detail }) => {
        me = detail.username;
        state = null;
        reports = new Set();
        counts = {};
        toast.clear();
        if (me) sync();
        watchers.forEach((redraw) => redraw());
    });

    // ---------- Medals next to the names (rankings) ----------
    const medalCache = new Map(); // username -> [{ k, d }]
    const loadMedals = async () => {
        const client = window.BEYZONE_DB;
        if (!client) return;
        const { data, error } = await client.rpc("ach_medals");
        if (error) return console.error("[Beyzone] Achievements (ach_medals) :", error.message);
        medalCache.clear();
        for (const row of data || []) medalCache.set(row.username, row.medals);
    };
    // the little medals of a player (hover: the name of each one)
    const medals = (username) => {
        const list = medalCache.get(username);
        if (!list?.length) return null;
        return h(
            "span",
            { class: "ach-medals" },
            list.slice(0, MAX_SHOWN).map(({ k, d }) =>
                h("img", {
                    class: "ach-medals__medal",
                    src: medalUrl(k),
                    alt: titleOf(k, d),
                    tabindex: "0",
                    "data-key": k,
                    "data-day": d || "",
                    "data-owner": username,
                    width: 38,
                    height: 38,
                    draggable: "false",
                })
            )
        );
    };

    // ---------- The card of a medal (hover, focus, or a tap) ----------
    // The way to win a medal is only told to its owner: the others see the name and the day.
    let card = null;
    let cardFor = null;
    const hideCard = () => {
        card?.remove();
        card = null;
        cardFor = null;
    };
    const hintOf = (key, day) => {
        const parsed = parse(key);
        if (parsed) return parsed.family.hint(parsed.family.levels[parsed.level - 1]);
        if (key === "depuis") return `Ton compte a été créé le ${dayText(day)}.`;
        return SOLO.find((entry) => entry.key === key)?.hint;
    };
    const showCard = (medal) => {
        if (cardFor === medal) return;
        hideCard();
        const { key, day, owner } = medal.dataset;
        const mine = owner === me;
        card = h(
            "div",
            { class: "ach-card", role: "tooltip" },
            h("img", { src: medalUrl(key), alt: "", width: 64, height: 64, draggable: "false" }),
            h(
                "div",
                { class: "ach-card__text" },
                h("b", {}, titleOf(key, day)),
                h("span", {}, mine ? hintOf(key, day) : `Médaille de ${owner}`),
                day && key !== "depuis" && h("small", {}, `Obtenue le ${dayText(day)}`)
            )
        );
        document.body.append(card);
        cardFor = medal;
        // above the medal, kept on screen
        const box = medal.getBoundingClientRect();
        const wide = card.offsetWidth;
        const left = Math.min(Math.max(6, box.left + box.width / 2 - wide / 2), innerWidth - wide - 6);
        const top = box.top - card.offsetHeight - 8;
        card.style.left = `${left}px`;
        card.style.top = `${top < 6 ? box.bottom + 8 : top}px`;
    };
    const medalAt = (event) => event.target.closest?.(".ach-medals__medal");
    document.addEventListener("pointerover", (event) => {
        const medal = medalAt(event);
        if (medal && event.pointerType !== "touch") showCard(medal);
    });
    document.addEventListener("pointerout", (event) => {
        if (medalAt(event) && event.pointerType !== "touch") hideCard();
    });
    document.addEventListener("focusin", (event) => medalAt(event) && showCard(medalAt(event)));
    document.addEventListener("focusout", (event) => medalAt(event) && hideCard());
    // a finger: a tap opens the card, a tap elsewhere closes it
    document.addEventListener("click", (event) => {
        const medal = medalAt(event);
        if (medal && cardFor !== medal) showCard(medal);
        else if (!medal) hideCard();
    });

    // ---------- The balloon (bottom right, above the clock) ----------
    const toast = (() => {
        const boxes = { won: null, lost: null };
        const chimes = {};
        let stack = null;
        const sound = (kind) => {
            const file = kind === "lost" ? SOUND_LOST : SOUND;
            chimes[kind] ||= Object.assign(new Audio(new URL(file, document.baseURI).href), { preload: "auto", volume: 0.6 });
            chimes[kind].currentTime = 0;
            chimes[kind].play().catch(() => {}); // refused without a prior click: stays silent
        };
        const clear = () => {
            stack?.remove();
            stack = null;
            boxes.won = boxes.lost = null;
        };
        // a balloon of one kind ("won", or "lost" for the medals taken back, in red), in the pile of balloons
        const balloon = (kind) => {
            if (!stack) {
                stack = h("div", { class: "ach-stack" });
                document.body.append(stack);
            }
            if (!boxes[kind]) {
                boxes[kind] = h(
                    "div",
                    { class: `ach-toast ach-toast--${kind}`, role: "status", "aria-live": "polite" },
                    h("small", { class: "ach-toast__head" }, kind === "lost" ? "Médaille retirée" : "Achievement débloqué !")
                );
                stack.append(boxes[kind]);
            }
            return boxes[kind];
        };
        // lines fade one by one, 5 s later; the balloon goes with the last one
        const fadeOut = (kind, box, item, index) =>
            setTimeout(() => {
                item.classList.add("is-leaving");
                setTimeout(() => {
                    item.remove();
                    if (!box.querySelector(".ach-toast__line")) {
                        box.remove();
                        if (boxes[kind] === box) boxes[kind] = null;
                        if (stack && !stack.children.length) {
                            stack.remove();
                            stack = null;
                        }
                    }
                }, 600);
            }, FADE_AFTER + index * FADE_GAP);
        // one line for a medal: image, title, how it was won, and for the evolving ones the progress
        const line = (key, data) => {
            const parsed = parse(key);
            const bar = [];
            if (parsed) {
                const { family, level } = parsed;
                const value = data.progress?.[family.family] ?? family.levels[level - 1];
                const next = family.levels[level]; // (undefined at the last level)
                bar.push(
                    h("div", { class: "ach-toast__bar" }, h("i", { style: `width:${next ? Math.min(100, (value / next) * 100) : 100}%` })),
                    h("small", { class: "ach-toast__count" }, next ? `${value.toLocaleString("fr-FR")} / ${next.toLocaleString("fr-FR")} pour le niveau suivant` : "Niveau maximum !")
                );
            }
            const hint = parsed
                ? parsed.family.hint(parsed.family.levels[parsed.level - 1])
                : key === "depuis"
                  ? `Ton compte a été créé le ${dayText(data.since)}.`
                  : SOLO.find((entry) => entry.key === key)?.hint;
            return h(
                "div",
                { class: "ach-toast__line" },
                h("img", { src: medalUrl(key), alt: "", width: 48, height: 48, draggable: "false" }),
                h(
                    "div",
                    { class: "ach-toast__text" },
                    h("b", {}, titleOf(key, data.since)),
                    h("span", {}, hint),
                    data.gain?.[key] > 0 && h("small", { class: "ach-toast__gain" }, `+ ${data.gain[key].toLocaleString("fr-FR")} points pour la boutique`),
                    bar
                )
            );
        };
        const show = (keys, data) => {
            const box = balloon("won");
            keys.forEach((key, index) => {
                const item = line(key, data);
                box.append(item);
                fadeOut("won", box, item, index);
            });
            sound("won");
        };
        // medals taken back: in red, with a lower sound
        const lost = (keys) => {
            const box = balloon("lost");
            keys.forEach((key, index) => {
                const entry = SOLO.find((item) => item.key === key);
                const item = h(
                    "div",
                    { class: "ach-toast__line" },
                    h("img", { src: medalUrl(key), alt: "", width: 48, height: 48, draggable: "false" }),
                    h("div", { class: "ach-toast__text" }, h("b", {}, titleOf(key)), h("span", {}, entry?.lost || LOST[key] || "Elle n'est plus d'actualité."))
                );
                box.append(item);
                fadeOut("lost", box, item, index);
            });
            sound("lost");
        };
        return { show, lost, clear };
    })();

    // the evolving medals of one call: only the best level of each family
    const notify = (keys, data) => {
        const best = new Map();
        const singles = [];
        for (const key of keys) {
            const parsed = parse(key);
            if (!parsed) singles.push(key);
            else if (!best.has(parsed.family.family) || best.get(parsed.family.family) < parsed.level) best.set(parsed.family.family, parsed.level);
        }
        const all = [...singles, ...[...best].map(([family, level]) => `${family}_${level}`)];
        // several levels at once: the rewards of all of them are shown on the best one
        const gain = { ...data.gain };
        for (const key of keys) {
            const parsed = parse(key);
            const top = parsed && `${parsed.family.family}_${best.get(parsed.family.family)}`;
            if (top && top !== key) gain[top] = (gain[top] || 0) + (data.gain?.[key] || 0);
        }
        if (all.length) toast.show(all, { ...data, gain });
    };

    // ---------- The app ----------
    const levelOf = (family) => {
        let level = 0;
        while (state?.done?.[`${family.family}_${level + 1}`]) level++;
        return level;
    };
    const percent = (count, total) => {
        const value = total ? (count / total) * 100 : 0;
        return `${value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 })} %`;
    };

    function mount(container) {
        let alive = true;
        let stats = null; // { total, counts }
        let message = "";
        const root = h("div", { class: "ach" });
        container.append(root);

        const select = async (key) => {
            if (!state) return;
            const now = [...(state.selected || [])];
            const at = now.indexOf(key);
            if (at >= 0) now.splice(at, 1);
            else if (now.length >= MAX_SHOWN) {
                message = `${MAX_SHOWN} médailles au maximum : retire-en une d'abord.`;
                return draw();
            } else now.push(key);
            message = "";
            state.selected = now; // (shown at once, then confirmed by the server)
            medalCache.set(me, now.map((k) => ({ k, d: state.done[k] })));
            draw();
            take(await call("ach_select", { keys: now }));
        };

        const stat = (key) => {
            if (!stats) return null;
            const count = stats.counts?.[key] || 0;
            return h("small", { class: "ach__stat" }, `${plural(count, "joueur")} · ${percent(count, stats.total)}`);
        };

        const tile = (entry) => {
            const family = entry.family;
            const level = family ? levelOf(entry) : 0;
            const key = family ? `${family}_${Math.max(1, level)}` : entry.key;
            const got = family ? level > 0 : Boolean(state?.done?.[key]);
            const picked = (state?.selected || []).indexOf(key);
            const title = family ? `${entry.title} niv${Math.max(1, level)}` : titleOf(key, state?.done?.[key] || state?.since);
            const progress = family && got ? state.progress?.[family] : null;
            const next = family ? entry.levels[level] : null; // the next number to reach
            return h(
                "li",
                {},
                h(
                    "button",
                    {
                        class: `ach__tile${got ? " is-got" : ""}${picked >= 0 ? " is-picked" : ""}`,
                        type: "button",
                        disabled: !got,
                        "aria-pressed": got ? String(picked >= 0) : null,
                        title: got ? (picked >= 0 ? "Retirer de ton profil" : "Afficher sur ton profil") : null,
                        onclick: () => got && select(key),
                    },
                    h("img", { src: medalUrl(key), alt: "", width: 64, height: 64, draggable: "false" }),
                    h(
                        "span",
                        { class: "ach__body" },
                        h("b", { class: "ach__title" }, title),
                        got
                            ? h("span", { class: "ach__hint" }, family ? entry.hint(entry.levels[level - 1]) : key === "depuis" ? `Ton compte a été créé le ${dayText(state.since)}.` : entry.hint)
                            : h("span", { class: "ach__hint ach__hint--secret" }, "À découvrir…"),
                        family && got
                            ? [
                                  h("span", { class: "ach__bar" }, h("i", { style: `width:${next ? Math.min(100, (progress / next) * 100) : 100}%` })),
                                  h("small", { class: "ach__stat" }, next ? `${(progress ?? 0).toLocaleString("fr-FR")} / ${next.toLocaleString("fr-FR")}` : "Niveau maximum !"),
                              ]
                            : null,
                        stat(key),
                        state.rewards?.[key] ? h("small", { class: "ach__reward" }, `+ ${state.rewards[key].toLocaleString("fr-FR")} pts`) : null
                    ),
                    picked >= 0 && h("span", { class: "ach__badge", "aria-hidden": "true" }, String(picked + 1))
                )
            );
        };

        const draw = () => {
            if (!alive) return;
            if (!state) {
                root.replaceChildren(h("p", { class: "ach__message" }, me ? "Chargement…" : "Connecte-toi pour gagner des médailles."));
                return;
            }
            const total = SOLO.filter((entry) => !entry.secret || state.done[entry.key]).length + FAMILIES.reduce((sum, entry) => sum + entry.levels.length, 0);
            const owned = Object.keys(state.done).length;
            const slots = Array.from({ length: MAX_SHOWN }, (_, index) => {
                const key = state.selected?.[index];
                return key
                    ? h("button", { class: "ach__slot is-full", type: "button", title: `${titleOf(key, state.done[key])} (retirer)`, onclick: () => select(key) }, h("img", { src: medalUrl(key), alt: "", width: 40, height: 40, draggable: "false" }))
                    : h("span", { class: "ach__slot", "aria-hidden": "true" });
            });
            root.replaceChildren(
                h(
                    "div",
                    { class: "ach__head" },
                    h("h2", {}, "Achievements"),
                    h("p", { class: "ach__count" }, `${owned} / ${total} médailles`, state.points != null && ` · ${state.points.toLocaleString("fr-FR")} pts gagnés`)
                ),
                h(
                    "div",
                    { class: "ach__profile" },
                    h("div", { class: "ach__slots" }, slots),
                    h("p", {}, "Médailles affichées à côté de ton nom dans les classements (3 au maximum). Clique sur une médaille obtenue pour l'afficher ou la retirer.")
                ),
                message && h("p", { class: "ach__message", role: "status" }, message),
                h("ul", { class: "ach__list" }, LIST.filter((entry) => !entry.secret || state.done[entry.key]).map(tile))
            );
        };

        const loadStats = async () => {
            const data = await call("ach_stats");
            if (alive && data) {
                stats = data;
                draw();
            }
        };

        watchers.add(draw);
        draw();
        if (me) {
            if (!state) sync();
            loadStats();
        }
        return () => {
            alive = false;
            watchers.delete(draw);
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Achievements: mount };
    // The medals of a player for his profile window (done: { key: day }): name and day, never how to win
    // them. The evolving ones: only the highest level obtained.
    const earned = (done) => {
        const list = [];
        for (const entry of LIST) {
            if (entry.family) {
                const level = entry.levels.reduce((best, _, i) => (done[`${entry.family}_${i + 1}`] ? i + 1 : best), 0);
                if (level) list.push({ key: `${entry.family}_${level}`, title: `${entry.title} niv${level}`, day: done[`${entry.family}_${level}`] });
            } else if (done[entry.key]) {
                list.push({ key: entry.key, title: titleOf(entry.key, done[entry.key]), day: done[entry.key] });
            }
        }
        return list;
    };
    window.BeyzoneAch = { medals, loadMedals, titleOf, earned, medalUrl };
})();
