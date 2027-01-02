// "Raid du mois": a boss each month, beaten by all the players together with their cards.
// - the block of the Start menu (title, boss, 4 cards, Jouer / Stop) and the permanent "Classement Raid" button
// - the choice of the 4 cards (modal), the boss sheet (weaknesses), the fight over the desktop, the rankings
// The rules and the numbers are all kept by the database (supabase/jeux/raid.sql); styles in css/raid.css.
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;
    const BOSS_DIR = "../ressources/boss/";
    const fmt = (n) => Number(n).toLocaleString("fr-FR");
    const KIND = { m: "Magie", p: "Physique" };
    const ORDER = ["commune", "rare", "tres-rare", "epic", "legendaire", "shiny"]; // the effect of an attack grows with it
    // the bosses: name and picture (ressources/boss)
    const BOSSES = {
        maiaclown: { name: "Maiaclown", file: "maiaclown.png" },
        maiaxolotl: { name: "Maiaxolotl le Gourmand", file: "MaiaxolotlLeGourmand.png" },
    };
    const CLOWN = "maiaclown";
    const SLOTS = 4;
    const MINION = { hp: 20000, damage: 5000 };

    const client = () => window.BEYZONE_DB;
    const rpc = async (name, args) => {
        if (!client()) throw new Error("Supabase n'est pas configuré");
        const { data, error } = await client().rpc(name, args);
        if (error) throw new Error(error.message);
        return data;
    };

    let state = null; // raid_state() of the signed-in player
    let signedIn = false;
    let battle = null; // the fight in progress
    const watchers = new Set();
    const changed = () => watchers.forEach((fn) => fn());

    const load = async () => {
        if (!signedIn) return null;
        try {
            state = await rpc("raid_state");
        } catch (error) {
            console.error("[Beyzone] Raid :", error.message);
        }
        changed();
        return state;
    };

    const bossName = (raid) => BOSSES[raid?.boss]?.name ?? "Boss";
    const bossImage = (raid) => `${BOSS_DIR}${encodeURIComponent((BOSSES[raid?.boss] ?? BOSSES[CLOWN]).file)}`;
    const pct = (n) => `${Math.round(n * 100)} %`;
    // the candies of Maiaxolotl: the effect, in words (a log entry, or the one of the day)
    const candyText = (e) => ({
        heal: `soin de ${fmt(e.amount ?? 0)} PV (15 % des ${fmt(e.taken ?? 0)} dégâts subis la veille)`,
        resist: `+10 % de résistance ${e.kind === "m" ? "magique" : "physique"} (total : ${pct(e.total ?? 0.1)})`,
        rage: "dégâts du boss ×1,5 aujourd'hui",
        extra: "une attaque de plus aujourd'hui (4 au lieu de 3)",
        sleep: "une carte endormie par joueur aujourd'hui",
    })[e.effect] ?? "";

    // ---------- The phases, in words ----------
    const phaseText = (s) => {
        if (!s) return "";
        if (!s.raid) return "Aucun raid pour le moment.";
        const left = s.days - s.day;
        switch (s.phase) {
            case "prep": {
                const days = Math.max(1, s.prepDays - s.day + 1); // (the days left: it goes down)
                return `Préparation pendant ${days} jour${days > 1 ? "s" : ""}`;
            }
            case "fight": {
                const days = Math.max(1, left); // (the fight stops the day before the last of the month)
                return `Combat pendant ${days} jour${days > 1 ? "s" : ""}`;
            }
            case "won": return "Boss vaincu !";
            case "lost": return "Raid perdu.";
            default: return "";
        }
    };

    // ---------- Modal over the desktop ----------
    const openModal = (title, fill, { wide = false } = {}) => {
        const host = document.querySelector(".xp-desktop") ?? document.body;
        const body = h("div", { class: "raid-modal__body" });
        const close = () => {
            layer.remove();
            document.removeEventListener("keydown", onKey, true);
        };
        const onKey = (event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            close();
        };
        const layer = h(
            "div",
            { class: "raid-modal", onclick: (event) => event.target === layer && close() },
            h(
                "div",
                { class: `raid-modal__box${wide ? " is-wide" : ""}`, role: "dialog", "aria-label": title },
                h("div", { class: "raid-modal__title" }, h("span", {}, title), h("button", { type: "button", class: "xp-dialog__close", "aria-label": "Fermer", onclick: close })),
                body
            )
        );
        document.addEventListener("keydown", onKey, true);
        host.append(layer);
        fill(body, close);
        return { close, body };
    };

    // ---------- Weaknesses and statistics of the boss ----------
    const bossSheet = async () => {
        const s = state ?? (await load());
        if (!s?.raid) return;
        const list = await cards.load().catch(() => null);
        const raid = s.raid;
        openModal(bossName(raid), (body) => {
            body.append(
                h("img", { class: "raid-sheet__img", src: bossImage(raid), alt: "", draggable: "false" }),
                h("p", { class: "raid-sheet__hp" }, `${fmt(raid.hp)} / ${fmt(raid.maxHp)} PV`),
                h("ul", { class: "raid-sheet__list" },
                    h("li", {}, h("b", {}, "Dégâts du boss : "), `${fmt(raid.bossDamage)} par attaque, 3 attaques par jour sur des cartes au hasard.`),
                    h("li", {}, h("b", {}, "Faiblesse : "),
                        raid.weakness ? [h("span", { class: raid.weakness === "m" ? "raid-magic" : "raid-physical" }, KIND[raid.weakness]), " (dégâts ×1,5 avec une carte de ce type)."] : "aucune."),
                    h("li", {}, h("b", {}, "Résistance : "),
                        raid.resistance ? [h("span", { class: raid.resistance === "m" ? "raid-magic" : "raid-physical" }, KIND[raid.resistance]), " (dégâts ×0,5 avec une carte de ce type)."] : "aucune."),
                    raid.boss === CLOWN
                        ? h("li", {}, h("b", {}, "Sbires : "), `chaque jour de combat, le boss en invoque 2 (${fmt(MINION.hp)} PV, ${fmt(MINION.damage)} de dégâts par jour chacun). Il faut tous les tuer avant de pouvoir blesser le boss.`)
                        : h("li", {}, h("b", {}, "Bonbons : "), "chaque soir, le boss mange un bonbon au hasard : soin de 15 % des dégâts subis la veille, +10 % de résistance (cumulable) contre la magie ou le physique, dégâts ×1,5, une attaque de plus, ou une carte endormie par joueur.",
                            (raid.resistM > 0 || raid.resistP > 0) && ` Résistances gagnées : magie ${pct(raid.resistM)}, physique ${pct(raid.resistP)}.`,
                            raid.candy && ` Bonbon du jour : ${candyText(raid.candy)}.`),
                    h("li", {}, h("b", {}, "Coup critique : "), "dégâts ×2. ",
                        list ? list.rarities.map((r) => `${r.label} ${Math.round((r.crit ?? 0.05) * 1000) / 10} %`).join(" · ") : ""),
                    h("li", {}, h("b", {}, "Règles : "), "une attaque par jour et par carte. Une carte à 0 PV est morte jusqu'à la fin du raid, puis se repose pendant le raid suivant."),
                    h("li", {}, h("b", {}, "Récompense : "), `${fmt(s.reward.points)} pts et ${s.reward.packs} paquets pour tous les joueurs si le boss tombe avant la fin du mois.`)
                )
            );
        });
    };

    // ---------- The 4 cards of the team ----------
    const owned = async () => {
        const [list, response] = await Promise.all([cards.load(), rpc("collections"), cards.refreshStats()]);
        const me = response.find((p) => p.username === cards.me());
        const mine = [];
        for (const [id, count] of Object.entries(me?.cards ?? {})) {
            const card = list.byId.get(id);
            const stat = cards.statsOf(id);
            if (card && count > 0 && stat) mine.push({ card, stat });
        }
        return mine;
    };

    const saveTeam = async (picks) => {
        state = await rpc("raid_set_team", { picks });
        changed();
    };

    const pickCard = async (slot) => {
        if (!state?.raid) return;
        let mine = [];
        try {
            mine = await owned();
        } catch (error) {
            console.error("[Beyzone] Raid :", error.message);
        }
        const team = state.team.map((t) => t.card);
        const resting = new Set(state.rest ?? []);
        const list = await cards.load();
        let sort = "atk", way = -1, kind = "", collection = "";
        openModal(
            "Choisis une carte",
            (body, close) => {
                const grid = h("div", { class: "raid-pick__grid" });
                const note = h("p", { class: "raid-pick__note", role: "status" });
                const select = (label, options, value, onchange) =>
                    h("label", { class: "raid-pick__field" }, label,
                        h("select", { onchange: (e) => onchange(e.target.value) },
                            options.map(([v, l]) => h("option", { value: v, selected: v === value }, l))));
                const choose = async (id) => {
                    let picks;
                    if (slot < team.length) {
                        picks = [...team];
                        picks[slot] = id;
                        picks = picks.filter((c, i) => c !== id || i === slot);
                    } else picks = [...team.filter((c) => c !== id), id];
                    try {
                        await saveTeam(picks.slice(0, SLOTS));
                        close();
                    } catch (error) {
                        note.textContent = /locked/.test(error.message)
                            ? "Tu as déjà attaqué : ton équipe est verrouillée."
                            : /resting/.test(error.message) ? "Cette carte se repose." : /too late/.test(error.message) ? "Trop tard : la préparation est terminée." : "Impossible de choisir cette carte.";
                    }
                };
                // the card, big, to read its statistics; the green button chooses it
                const preview = (card, stat) => {
                    const layer = h("div", { class: "raid-preview", onclick: (event) => event.target === layer && layer.remove() },
                        h("div", { class: "raid-preview__box" },
                            h("div", { class: "raid-preview__card" }, cards.element(card, { animated: true, stats: stat })),
                            h("p", { class: "raid-preview__text" }, `${card.title} · ${card.rarity.label} · ${KIND[stat.kind]}`),
                            h("button", { type: "button", class: "raid-preview__ok", onclick: async () => { layer.remove(); await choose(card.id); } }, "Valider"),
                            h("button", { type: "button", class: "raid-preview__back", onclick: () => layer.remove() }, "Retour")));
                    body.parentElement.append(layer);
                };
                const draw = () => {
                    const rank = (c) => ORDER.indexOf(c.card.rarity.id);
                    const key = {
                        atk: (c) => c.stat.atk,
                        hp: (c) => c.stat.hp,
                        rarity: (c) => rank(c) * 1e6 + c.stat.atk,
                        collection: (c) => list.collections.findIndex((x) => x.name === c.card.collection) * -1e6 + c.stat.atk,
                        kind: (c) => (c.stat.kind === "m" ? 1 : 0) * 1e6 + c.stat.atk,
                    }[sort];
                    const shown = mine
                        .filter((c) => (!kind || c.stat.kind === kind) && (!collection || c.card.collection === collection))
                        .sort((a, b) => (key(a) - key(b)) * way || a.card.title.localeCompare(b.card.title));
                    grid.replaceChildren(
                        ...shown.map(({ card, stat }) => {
                            const taken = team.includes(card.id);
                            const rests = resting.has(card.id);
                            return h(
                                "button",
                                {
                                    type: "button",
                                    class: `raid-pick__card${taken ? " is-taken" : ""}${rests ? " is-resting" : ""}`,
                                    disabled: rests,
                                    title: rests ? "Repos : cette carte est morte pendant le dernier raid" : card.title,
                                    onclick: () => preview(card, stat),
                                },
                                cards.element(card, { stats: stat }),
                                taken && h("span", { class: "raid-pick__tag" }, "Dans l'équipe"),
                                rests && h("span", { class: "raid-pick__tag" }, "Repos")
                            );
                        })
                    );
                    if (!shown.length) grid.append(h("p", { class: "raid-pick__note" }, "Aucune carte."));
                };
                body.append(
                    h("div", { class: "raid-pick__bar" },
                        select("Trier par", [["atk", "Dégâts (ATTQ)"], ["hp", "PV"], ["rarity", "Rareté"], ["collection", "Collection"], ["kind", "Type de dégâts"]], sort, (v) => ((sort = v), draw())),
                        select("Ordre", [["-1", "Du meilleur au moins bon"], ["1", "Du moins bon au meilleur"]], String(way), (v) => ((way = Number(v)), draw())),
                        select("Type", [["", "Tous"], ["m", "Magie"], ["p", "Physique"]], kind, (v) => ((kind = v), draw())),
                        select("Collection", [["", "Toutes"], ...list.collections.map((c) => [c.name, c.name])], collection, (v) => ((collection = v), draw()))),
                    note,
                    grid,
                    team[slot] && button("Retirer cette carte", async () => {
                        try {
                            await saveTeam(team.filter((_, i) => i !== slot));
                            close();
                        } catch {
                            note.textContent = "Tu as déjà attaqué : ton équipe est verrouillée.";
                        }
                    })
                );
                draw();
            },
            { wide: true }
        );
    };

    // time before the next attack: the days change at midnight in Paris
    const untilMidnight = () => {
        const p = Object.fromEntries(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" })
            .formatToParts(new Date()).map((x) => [x.type, Number(x.value)]));
        return 86400 - (p.hour * 3600 + p.minute * 60 + p.second);
    };
    const clock = (sec) => [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, "0")).join(":");

    // ---------- The block of the Start menu ----------
    const mountBlock = (host) => {
        const frames = [];
        const phase = h("p", { class: "raid__phase" });
        const next = h("p", { class: "raid__next" });
        const stamp = h("span", { class: "raid__stamp", hidden: true, "aria-hidden": "true" });
        const bossFrame = h("button", { type: "button", class: "raid__boss", "aria-label": "Voir le boss", onclick: () => bossSheet() },
            h("img", { src: `${BOSS_DIR}${BOSSES[CLOWN].file}`, alt: "", draggable: "false" }), stamp);
        const slots = h("div", { class: "raid__slots" },
            Array.from({ length: SLOTS }, (_, i) => {
                const slot = h("button", { type: "button", class: "raid__slot", "aria-label": `Carte ${i + 1}`, onclick: () => pickCard(i) });
                frames.push(slot);
                return slot;
            }));
        const play = h("button", { type: "button", class: "raid__play", onclick: () => (battle ? leave() : enter()) });
        const note = h("p", { class: "raid__note", role: "status" });
        host.append(h("hr"), h("div", { class: "raid" }, h("h3", { class: "raid__title" }, "Raid du mois"), phase, next, bossFrame, slots, play, note));

        const draw = () => {
            const s = state;
            host.classList.toggle("is-guest", !signedIn);
            if (s?.raid) {
                const picture = bossFrame.querySelector("img");
                picture.src = bossImage(s.raid);
                picture.classList.toggle("is-portrait", s.raid.boss === "maiaxolotl"); // (a tall photo: cropped on the head)
            }
            phase.textContent = !signedIn ? "Connecte-toi pour participer." : phaseText(s);
            phase.classList.toggle("is-prep", signedIn && (s?.phase === "prep" || s?.phase === "fight"));
            // no raid (not started yet, or the one of the month is over): the days before the next one
            const waiting = signedIn && s && (!s.raid || s.raid.status !== "active");
            host.classList.toggle("is-waiting", Boolean(waiting));
            // the day of transition (the last of the month): the result is written on the boss, as a watermark
            const result = signedIn && s?.closing && s.raid && s.raid.status !== "active" ? (s.raid.status === "won" ? "Victoire" : "Défaite") : null;
            host.classList.toggle("is-closing", Boolean(result));
            stamp.hidden = !result;
            stamp.replaceChildren(...(result ? [h("span", {}, result)] : []));
            stamp.className = `raid__stamp${s?.raid?.status === "won" ? " is-won" : " is-lost"}`;
            next.hidden = !waiting;
            if (waiting) {
                const date = new Date(`${s.nextDate}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
                next.replaceChildren(h("b", {}, s.nextIn > 0 ? String(s.nextIn) : "0"), ` jour${s.nextIn > 1 ? "s" : ""} avant le prochain raid`, h("small", {}, date));
            }
            frames.forEach((frame, i) => {
                const entry = s?.team?.[i];
                frame.classList.toggle("is-filled", Boolean(entry));
                frame.classList.toggle("is-dead", Boolean(entry?.dead));
                const tooLate = s?.phase === "fight"; // (the preparation is over: the cards cannot be changed, nobody joins)
                frame.disabled = !signedIn || !s?.raid || s.raid.status !== "active" || s.locked || Boolean(battle) || tooLate;
                frame.replaceChildren(entry
                    ? h("img", { src: cards.thumbById(entry.card), alt: entry.card, draggable: "false" })
                    : h("span", { class: "raid__plus", "aria-hidden": "true" }, "+"));
                frame.title = entry ? `${entry.card} — ${fmt(entry.hp)} PV, ${fmt(entry.atk)} ATTQ ${KIND[entry.kind]?.toLowerCase()}` : "Choisir une carte";
            });
            const fightable = signedIn && s?.raid?.status === "active" && s.phase === "fight";
            play.hidden = !signedIn;
            play.classList.toggle("is-stop", Boolean(battle));
            const fasting = !battle && fightable && s.attackedToday;
            play.classList.toggle("is-fast", fasting);
            play.textContent = battle ? "Stop" : fasting ? `Prochaine attaque ${clock(untilMidnight())}` : "Jouer";
            play.disabled = fasting || (!battle && !(fightable && s.team.some((t) => !t.dead)));
            note.textContent = battle || !signedIn || !s?.raid || s.raid.status !== "active" ? ""
                : s.phase === "prep" ? "Le combat commence après la préparation."
                : !s.team.length ? (s.phase === "fight" ? "Trop tard : il fallait rejoindre le raid pendant la préparation." : "Choisis au moins une carte.")
                : s.team.every((t) => t.dead) ? "Toutes tes cartes sont mortes."
                : s.attackedToday ? "Toutes tes cartes ont attaqué aujourd'hui : prochaine attaque à minuit."
                : "";
            slots.classList.toggle("is-locked", Boolean(s?.locked));
        };
        watchers.add(draw);
        draw();
        // the countdown of the fast; at midnight the state is read again (a new attack is possible)
        setInterval(() => {
            if (!state?.attackedToday || battle) return;
            if (untilMidnight() >= 86399) load();
            else draw();
        }, 1000);
        document.addEventListener("xp:menu-open", () => signedIn && !battle && load());
    };

    // ---------- Sounds of the attacks (synthesized): the rarer the card, the richer; magic is bright, physical is heavy ----------
    let audio = null;
    const ctx = () => {
        try {
            audio ||= new (window.AudioContext || window.webkitAudioContext)();
            if (audio.state === "suspended") audio.resume();
            return audio;
        } catch {
            return null;
        }
    };
    const tone = (c, { freq, at = 0, dur = 0.2, type = "sine", vol = 0.2, to = null }) => {
        const t = c.currentTime + at;
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(gain).connect(c.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
    };
    let noiseBuffer = null;
    const hiss = (c, { at = 0, dur = 0.2, from = 3000, to = 300, vol = 0.2, q = 1 }) => {
        noiseBuffer ||= (() => {
            const buffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
            return buffer;
        })();
        const t = c.currentTime + at;
        const source = c.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;
        const filter = c.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = q;
        filter.frequency.setValueAtTime(from, t);
        filter.frequency.exponentialRampToValueAtTime(to, t + dur);
        const gain = c.createGain();
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        source.connect(filter).connect(gain).connect(c.destination);
        source.start(t);
        source.stop(t + dur + 0.02);
    };
    const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19]; // pentatonic
    const note = (base, step) => base * 2 ** (SCALE[step % SCALE.length] / 12);
    // the throw: before the card reaches the boss
    const soundLaunch = (level, kind) => {
        const c = ctx();
        if (!c) return;
        if (kind === "m") {
            const base = 330 + level * 40;
            for (let i = 0; i < 2 + level; i++) tone(c, { freq: note(base, i), at: i * 0.055, dur: 0.2, type: level > 2 ? "triangle" : "sine", vol: 0.13 });
        } else {
            hiss(c, { dur: 0.2 + level * 0.03, from: 2500 - level * 250, to: 250, vol: 0.22 + level * 0.02, q: 2 });
            if (level >= 3) tone(c, { freq: 220, dur: 0.35, type: "sawtooth", vol: 0.06, to: 110 });
        }
    };
    // the impact
    const soundHit = (level, kind, crit) => {
        const c = ctx();
        if (!c) return;
        if (kind === "m") {
            tone(c, { freq: 140 - level * 8, dur: 0.3 + level * 0.05, vol: 0.3, to: 45 });
            for (let i = 0; i < 1 + level; i++) tone(c, { freq: note(660 + level * 60, i * 2), at: 0.03 * i, dur: 0.5 + level * 0.08, type: "sine", vol: 0.1 });
            if (level >= 3) tone(c, { freq: 1800, dur: 0.7, type: "sine", vol: 0.06, to: 2400 });
        } else {
            tone(c, { freq: 170 - level * 12, dur: 0.18 + level * 0.04, type: "square", vol: 0.28, to: 38 });
            hiss(c, { dur: 0.12 + level * 0.03, from: 5000, to: 600, vol: 0.28, q: 0.7 });
            if (level >= 3) {
                tone(c, { freq: 820, dur: 0.6, type: "square", vol: 0.05 });
                tone(c, { freq: 1233, dur: 0.6, type: "square", vol: 0.04 });
            }
            if (level >= 5) hiss(c, { at: 0.05, dur: 0.9, from: 1800, to: 200, vol: 0.25, q: 0.5 });
        }
        if (crit) {
            tone(c, { freq: 1760, at: 0.02, dur: 0.35, vol: 0.12 });
            tone(c, { freq: 2637, at: 0.08, dur: 0.45, vol: 0.1 });
        }
    };

    // ---------- Music of the fight: it replaces the music of the desktop while the fight lasts ----------
    const FIGHT_VOLUME = 0.6;
    let fightMusic = null;
    const musicLevel = () => {
        try {
            const value = Number(JSON.parse(localStorage.getItem("beyzone.volume"))?.music ?? 1);
            return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
        } catch {
            return 1;
        }
    };
    const fightLevel = () => fightMusic && (fightMusic.volume = FIGHT_VOLUME * musicLevel());
    document.addEventListener("xp:music-level", fightLevel);
    const startMusic = () => {
        window.BeyzoneXmas?.hush(true);
        fightMusic ||= Object.assign(new Audio(new URL("../ressources/sounds/BossFight.wav", document.baseURI).href), { loop: true, preload: "auto" });
        fightMusic.currentTime = 0;
        fightLevel();
        fightMusic.play().catch(() => {});
    };
    const stopMusic = () => {
        fightMusic?.pause();
        window.BeyzoneXmas?.hush(false);
    };

    // ---------- The fight ----------
    const enter = async () => {
        if (battle || !signedIn) return;
        const s = (await load()) ?? state;
        if (!s?.raid || s.raid.status !== "active" || s.phase !== "fight") return;
        const list = await cards.load();
        const host = document.querySelector(".xp-desktop");
        if (!host || battle) return;
        document.dispatchEvent(new CustomEvent("xp:raid-battle", { detail: { on: true } }));
        document.dispatchEvent(new CustomEvent("xp:menu-close"));

        const hpFill = h("div", { class: "raid-hp__fill" });
        const hpText = h("span", { class: "raid-hp__text" });
        const info = h("p", { class: "raid-battle__info", role: "status" });
        const bossImg = h("img", { class: "raid-boss__img", src: bossImage(s.raid), alt: "", draggable: "false" });
        const minionRow = h("div", { class: "raid-minions" });
        const candyChip = h("p", { class: "raid-candy", hidden: true });
        const boss = h("div", { class: "raid-boss" },
            h("div", { class: "raid-hp" }, hpFill, hpText),
            candyChip,
            minionRow,
            h("div", { class: "raid-boss__frame" }, bossImg));
        // the red cross: above the hit points bar, on the right
        boss.prepend(h("div", { class: "raid-boss__top" },
            h("button", { type: "button", class: "raid-boss__quit", "aria-label": "Quitter le raid", onclick: (event) => (event.stopPropagation(), leave()) })));
        const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
        line.setAttribute("class", "raid-line");
        line.style.display = "none";
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "raid-link");
        svg.append(line);
        const hand = h("div", { class: "raid-hand" });
        const lineLabel = h("div", { class: "raid-line-label", hidden: true });
        const logList = h("div", { class: "raid-log__list", role: "log" });
        const logPanel = h("aside", { class: `raid-log${innerWidth >= 700 ? " is-open" : ""}`, onclick: (event) => event.stopPropagation() },
            h("div", { class: "raid-log__box" }, h("h3", {}, "Journal du combat"), logList));
        // the Journal button, then the journal under it: between the boss and the cards
        logPanel.prepend(h("button", { type: "button", class: "raid-log__tab", onclick: (event) => (event.stopPropagation(), logPanel.classList.toggle("is-open")) }, "Journal"));
        const layer = h("div", { class: "raid-battle" }, info, boss, logPanel, hand, svg, lineLabel);
        host.append(layer);

        let picked = null; // the card chosen to attack
        let busy = false;
        const seen = new Set();
        let lastHp = s.raid.hp;
        const nodes = new Map();
        const INFO = "Clique sur une carte, puis sur sa cible. Une attaque par carte et par jour.";
        const minionNodes = new Map();
        const logId = (e) => String(e.id);

        const text = (target, label, className, small) => {
            const box = layer.getBoundingClientRect();
            const rect = target.getBoundingClientRect();
            const pop = h("div", { class: `raid-float ${className}`, style: `left:${rect.left - box.left + rect.width / 2}px;top:${rect.top - box.top + rect.height * 0.3}px` },
                h("b", {}, label), small && h("small", {}, small));
            layer.append(pop);
            setTimeout(() => pop.remove(), 1700);
        };

        const showHp = (hp, max) => {
            hpFill.style.width = `${Math.max(0, (hp / max) * 100)}%`;
            hpText.textContent = `${fmt(Math.max(0, hp))} / ${fmt(max)} PV`;
        };

        const aim = (event) => {
            const from = nodes.get(picked);
            if (!from) return;
            const box = layer.getBoundingClientRect();
            const rect = from.getBoundingClientRect();
            line.setAttribute("x1", rect.left - box.left + rect.width / 2);
            line.setAttribute("y1", rect.top - box.top + rect.height / 2);
            line.setAttribute("x2", event.clientX - box.left);
            line.setAttribute("y2", event.clientY - box.top);
            line.style.display = "";
            // the damage of the card on the thread, halfway
            const entry = state.team.find((t) => t.card === picked);
            lineLabel.textContent = entry ? `${fmt(entry.atk)} ${entry.kind === "m" ? "magie" : "physique"}` : "";
            lineLabel.className = `raid-line-label ${entry?.kind === "m" ? "raid-magic" : "raid-physical"}`;
            lineLabel.style.left = `${(rect.left - box.left + rect.width / 2 + event.clientX - box.left) / 2}px`;
            lineLabel.style.top = `${(rect.top - box.top + rect.height / 2 + event.clientY - box.top) / 2}px`;
            lineLabel.hidden = false;
        };
        const cancel = () => {
            picked = null;
            layer.classList.remove("is-aiming");
            line.style.display = "none";
            lineLabel.hidden = true;
        };

        const drawMinions = () => {
            minionNodes.clear();
            const alive = state.minions ?? [];
            boss.classList.toggle("has-minions", alive.length > 0);
            bossImg.classList.toggle("is-shielded", alive.length > 0);
            minionRow.replaceChildren(
                ...alive.map((m) => {
                    const node = h("button", { type: "button", class: "raid-minion", "aria-label": "Sbire", onclick: (event) => {
                        event.stopPropagation();
                        if (picked && !busy) strike(picked, node, m.id);
                        else info.textContent = "Sbire : " + fmt(m.hp) + " PV. Tue tous les sbires avant le boss.";
                    } },
                        h("img", { src: bossImage(state.raid), alt: "", draggable: "false" }),
                        h("span", { class: "raid-minion__hp" }, h("i", { style: `width:${Math.max(0, (m.hp / m.maxHp) * 100)}%` })),
                        h("small", {}, fmt(m.hp)));
                    minionNodes.set(m.id, node);
                    return node;
                })
            );
        };

        // the journal: the attacks of all the players, in red the ones of the boss and its minions
        let logKey = "";
        const when = (at) => {
            const d = new Date(at);
            const zone = { timeZone: "Europe/Paris" };
            const day = d.toLocaleDateString("fr-FR", zone);
            const hour = d.toLocaleTimeString("fr-FR", { ...zone, hour: "2-digit", minute: "2-digit" });
            return day === new Date().toLocaleDateString("fr-FR", zone) ? hour : `${day.slice(0, 5)} ${hour}`;
        };
        const mult = (e) => [e.weak && "×1,5 faiblesse", e.resist && "×0,5 résistance", e.crit && "×2 critique"].filter(Boolean);
        // one line of detail (an action)
        const lineOf = (e) => {
            const title = (id) => list.byId.get(id)?.title ?? id;
            let body;
            if (e.kind === "boss") {
                body = e.event === "summon"
                    ? [h("b", {}, "Le boss invoque "), `${e.count} sbires !`]
                    : e.event === "candy"
                    ? [h("b", {}, "🍬 Le boss mange un bonbon : "), candyText(e),
                       e.effect === "sleep" && e.victims?.length ? ` — ${e.victims.map((v) => `${v.player} (${title(v.card)})`).join(", ")}` : ""]
                    : [h("b", {}, e.source === "minion" ? "Un sbire touche " : "Le boss touche "), `${e.player} : ${title(e.card)} `, h("b", {}, `−${fmt(e.damage)}`), e.dead ? " · carte morte" : ""];
            } else {
                body = [
                    h("b", {}, e.player === cards.me() ? "Toi" : e.player), ` · ${title(e.card)} → ${e.target === "minion" ? "sbire" : "boss"} `,
                    h("b", { class: e.type === "m" ? "raid-magic" : "raid-physical" }, `${fmt(e.damage)} ${e.type === "m" ? "magie" : "physique"}`),
                    mult(e).length ? ` (${mult(e).join(", ")})` : "",
                    e.killed ? " · sbire tué" : "",
                ];
            }
            return h("div", { class: `raid-log__item raid-log__line ${e.kind === "boss" ? "is-boss" : "is-player"}${e.player === cards.me() ? " is-me" : ""}` }, h("time", {}, when(e.at)), h("p", {}, body));
        };
        // the summary of a group: the attacks of one player (or the actions of the boss) in one line
        const summaryOf = (group) => {
            const entries = group.entries;
            if (group.boss) {
                const hits = entries.filter((e) => e.event !== "summon" && e.event !== "candy");
                const damage = hits.reduce((sum, e) => sum + (e.damage || 0), 0);
                const dead = hits.filter((e) => e.dead).length;
                const others = entries.length - hits.length;
                return [h("b", {}, "Le boss"), ` · ${hits.length} attaque${hits.length > 1 ? "s" : ""} · `, h("b", {}, `−${fmt(damage)}`),
                        dead ? ` · ${dead} carte${dead > 1 ? "s" : ""} morte${dead > 1 ? "s" : ""}` : "", others ? ` · ${others} événement${others > 1 ? "s" : ""}` : ""];
            }
            const damage = entries.reduce((sum, e) => sum + (e.damage || 0), 0);
            const magic = entries.filter((e) => e.type === "m").reduce((sum, e) => sum + (e.damage || 0), 0);
            const kills = entries.filter((e) => e.killed).length;
            return [h("b", {}, group.player === cards.me() ? "Toi" : group.player), ` · ${entries.length} attaque${entries.length > 1 ? "s" : ""} · `,
                    h("b", {}, fmt(damage)), " dégâts",
                    magic && damage - magic ? [" (", h("span", { class: "raid-magic" }, fmt(magic)), " / ", h("span", { class: "raid-physical" }, fmt(damage - magic)), ")"] : "",
                    kills ? ` · ${kills} sbire${kills > 1 ? "s" : ""} tué${kills > 1 ? "s" : ""}` : ""];
        };
        const openGroups = new Set(); // the groups unfolded by the player (kept when the list is drawn again)
        const drawLog = () => {
            const key = `${state.log[0]?.id}|${state.log.length}`;
            if (key === logKey) return;
            logKey = key;
            // the newest first: a group appears where its latest action is
            const groups = new Map();
            for (const e of state.log) {
                const id = e.kind === "boss" ? "@boss" : e.player;
                if (!groups.has(id)) groups.set(id, { id, boss: e.kind === "boss", player: e.player, entries: [] });
                groups.get(id).entries.push(e);
            }
            logList.replaceChildren(
                ...[...groups.values()].map((group) => {
                    const sum = h("summary", { class: `raid-log__item raid-log__sum ${group.boss ? "is-boss" : "is-player"}${group.player === cards.me() && !group.boss ? " is-me" : ""}` },
                        h("time", {}, when(group.entries[0].at)), h("p", {}, summaryOf(group)));
                    const details = h("details", { class: "raid-log__group" }, sum, ...group.entries.map(lineOf));
                    details.open = openGroups.has(group.id);
                    details.addEventListener("toggle", () => (details.open ? openGroups.add(group.id) : openGroups.delete(group.id)));
                    return details;
                }),
                ...(state.log.length ? [] : [h("p", { class: "raid-log__empty" }, "Aucune action pour le moment.")])
            );
        };

        const drawHand = () => {
            drawMinions();
            drawLog();
            candyChip.hidden = !state.raid.candy;
            if (state.raid.candy) candyChip.textContent = `🍬 Bonbon du jour : ${candyText(state.raid.candy)}`;
            nodes.clear();
            hand.replaceChildren(
                ...state.team.map((entry) => {
                    const card = list.byId.get(entry.card);
                    if (!card) return h("span");
                    const node = h(
                        "button",
                        {
                            type: "button",
                            class: `raid-hand__card${entry.dead ? " is-dead" : ""}${entry.asleep ? " is-asleep" : ""}${entry.attacked ? " is-done" : ""}${picked === entry.card ? " is-picked" : ""}`,
                            "aria-label": `${card.title}${entry.dead ? " (morte)" : ""}`,
                            disabled: entry.dead || entry.attacked || entry.asleep,
                            onclick: (event) => {
                                event.stopPropagation();
                                if (busy || entry.attacked || entry.asleep || state.raid.status !== "active") return;
                                if (picked === entry.card) cancel();
                                else {
                                    picked = entry.card;
                                    layer.classList.add("is-aiming");
                                }
                                // (only the highlight changes: the cards are not drawn again)
                                nodes.forEach((n, id) => n.classList.toggle("is-picked", id === picked));
                                info.textContent = picked ? ((state.minions ?? []).length ? "Clique sur un sbire pour l'attaquer." : "Clique sur le boss pour attaquer.") : INFO;
                                if (picked) aim(event);
                            },
                        },
                        cards.element(card, { stats: { hp: entry.hp, atk: entry.atk, kind: entry.kind } }),
                        entry.asleep && h("span", { class: "raid-hand__zzz", "aria-hidden": "true" }, "Zzz"),
                        // the hit points left, under the card
                        h("span", { class: "raid-hand__hp", title: `${fmt(entry.hp)} / ${fmt(entry.maxHp)} PV` },
                            h("i", { style: `width:${Math.max(0, Math.min(100, (entry.hp / entry.maxHp) * 100))}%` }),
                            h("b", {}, `${fmt(entry.hp)} / ${fmt(entry.maxHp)}`))
                    );
                    nodes.set(entry.card, node);
                    return node;
                })
            );
            info.textContent = state.raid.status === "won" ? `Boss vaincu ! +${fmt(state.reward.points)} pts et ${state.reward.packs} paquets pour tout le monde.`
                : state.raid.status === "lost" ? "Raid perdu."
                : state.attackedToday ? "Plus aucune carte disponible aujourd'hui (attaque faite ou endormie). Reviens demain !"
                : INFO;
        };
        layer.addEventListener("pointermove", (event) => picked && aim(event));
        layer.addEventListener("click", () => {
            if (!picked) return;
            cancel();
            nodes.forEach((n) => n.classList.remove("is-picked"));
            info.textContent = INFO;
        });

        // The attack: a shot made from the card, more spectacular as the card is rare
        const strike = async (id, targetNode = bossImg, targetId = null) => {
            const card = list.byId.get(id);
            const from = nodes.get(id);
            const level = Math.max(0, ORDER.indexOf(card.rarity.id));
            const colour = card.rarity.color;
            busy = true;
            cancel();
            let result;
            try {
                result = await rpc("raid_attack", { pick: id, target: targetId });
            } catch (error) {
                busy = false;
                await load();
                if (battle) {
                    drawHand();
                    info.textContent = /already attacked/.test(error.message) ? "Cette carte a déjà attaqué aujourd'hui." : /minions/.test(error.message) ? "Tue d'abord les sbires." : /asleep/.test(error.message) ? "Cette carte dort aujourd'hui." : "Attaque impossible.";
                }
                return;
            }
            const box = layer.getBoundingClientRect();
            const a = from.getBoundingClientRect();
            const b = targetNode.getBoundingClientRect();
            const x0 = a.left - box.left + a.width / 2, y0 = a.top - box.top + a.height / 2;
            const x1 = b.left - box.left + b.width / 2, y1 = b.top - box.top + b.height / 2;
            const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
            soundLaunch(level, from ? (state.team.find((t) => t.card === id)?.kind ?? "p") : "p");
            const shot = h("img", { class: "raid-shot", src: cards.thumbById(id), alt: "", style: `--c:${colour};--s:${2.4 + level * 0.5}rem` });
            layer.append(shot);
            await shot.animate(
                [{ transform: `translate(${x0}px,${y0}px) scale(.6)` }, { transform: `translate(${(x0 + x1) / 2}px,${(y0 + y1) / 2 - 40}px) scale(1.2) rotate(180deg)` }, { transform: `translate(${x1}px,${y1}px) scale(1) rotate(360deg)` }],
                { duration: calm ? 1 : 520, easing: "ease-in" }
            ).finished.catch(() => {});
            shot.remove();
            soundHit(level, result.kind, result.crit);
            // the impact: sparks (more of them for a rare card), rings, and from the legendary on a flash of the screen
            if (!calm) {
                const sparks = 6 + level * 6;
                for (let i = 0; i < sparks; i++) {
                    const angle = (i / sparks) * Math.PI * 2 + Math.random();
                    const power = 40 + Math.random() * (40 + level * 22);
                    const spark = h("i", { class: "raid-spark", style: `--c:${colour};left:${x1}px;top:${y1}px` });
                    layer.append(spark);
                    spark.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(angle) * power}px),calc(-50% + ${Math.sin(angle) * power}px)) scale(.2)`, opacity: 0 }],
                        { duration: 500 + level * 90, easing: "ease-out" }).finished.then(() => spark.remove(), () => spark.remove());
                }
                for (let r = 0; r <= Math.floor(level / 2); r++) {
                    const ring = h("i", { class: "raid-ring", style: `--c:${colour};left:${x1}px;top:${y1}px` });
                    layer.append(ring);
                    ring.animate([{ transform: "translate(-50%,-50%) scale(.2)", opacity: 1 }, { transform: `translate(-50%,-50%) scale(${2.5 + level * 0.5})`, opacity: 0 }],
                        { duration: 600, delay: r * 120, easing: "ease-out", fill: "backwards" }).finished.then(() => ring.remove(), () => ring.remove());
                }
                if (level >= 4) {
                    const flash = h("div", { class: "raid-flash", style: `--c:${colour}` });
                    layer.append(flash);
                    setTimeout(() => flash.remove(), 700);
                }
                targetNode.animate([{ translate: "0" }, { translate: "-9px" }, { translate: "9px" }, { translate: "0" }], { duration: 300 });
            }
            const mult = (result.weak ? 1.5 : result.resist ? 0.5 : 1) * (result.crit ? 2 : 1) * (1 - (result.cut ?? 0));
            const tag = [result.weak && "faiblesse", result.resist && "résistance", result.cut > 0 && "bonbon", result.crit && "critique"].filter(Boolean).join(" + ");
            text(targetNode, fmt(result.damage), `raid-float--${result.kind}${result.crit ? " is-crit" : ""}`, mult !== 1 ? `×${String(Number(mult.toFixed(2))).replace(".", ",")} ${tag}` : null);
            lastHp = result.hp;
            if (result.target === "boss") showHp(result.hp, result.maxHp);
            busy = false;
            await load();
            state.log.forEach((entry) => seen.add(logId(entry)));
            if (battle) drawHand();
        };
        bossImg.addEventListener("click", (event) => {
            event.stopPropagation();
            if (picked && !busy) {
                if ((state.minions ?? []).length) info.textContent = "Tue d'abord les sbires : le boss est protégé.";
                else strike(picked);
            } else bossSheet();
        });

        // What the others do: the bar follows (realtime + polling), and the hits of the boss on my cards
        const sync = async () => {
            await load();
            if (!battle || !state?.raid) return;
            showHp(state.raid.hp, state.raid.maxHp);
            if (busy) return;
            for (const entry of [...state.log].reverse()) {
                const id = logId(entry);
                if (seen.has(id)) continue;
                seen.add(id);
                if (entry.kind === "boss" && entry.player === cards.me()) {
                    const node = nodes.get(entry.card);
                    if (node) {
                        text(node, `-${fmt(entry.damage)}`, "raid-float--hurt", entry.dead ? "morte" : null);
                        node.animate([{ translate: "0 0" }, { translate: "0 -10px" }, { translate: "0 0" }], { duration: 280 });
                    }
                } else if (entry.kind === "player" && entry.player !== cards.me()) {
                    text(entry.target === "minion" ? minionRow : bossImg, fmt(entry.damage), `raid-float--${entry.type} is-other${entry.crit ? " is-crit" : ""}`, entry.player);
                }
            }
            drawHand();
        };
        state.log.forEach((entry) => seen.add(logId(entry)));
        showHp(s.raid.hp, s.raid.maxHp);
        drawHand();

        let channel = null;
        try {
            channel = client()
                .channel("raid-boss")
                .on("postgres_changes", { event: "UPDATE", schema: "public", table: "raid_minions" }, () => battle && !busy && sync())
                .on("postgres_changes", { event: "UPDATE", schema: "public", table: "raids" }, ({ new: row }) => {
                    if (!battle || row.id !== state?.raid?.id || busy) return;
                    showHp(row.hp, row.max_hp);
                    if (row.hp !== lastHp || row.status !== state.raid.status) sync();
                    lastHp = row.hp;
                })
                .subscribe();
        } catch {
            /* (without realtime, the polling below is enough) */
        }
        const timer = setInterval(() => !busy && sync(), 6000);

        startMusic();
        battle = {
            stop: () => {
                stopMusic();
                clearInterval(timer);
                if (channel) client().removeChannel(channel);
                layer.remove();
            },
        };
        changed();
    };

    const leave = () => {
        if (!battle) return;
        battle.stop();
        battle = null;
        document.dispatchEvent(new CustomEvent("xp:raid-battle", { detail: { on: false } }));
        load();
    };

    // ---------- Ranking ----------
    const ranking = (container) => {
        let alive = true;
        let tab = "boss";
        let data = { boss: null, global: null };
        let donName = null;
        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const scroll = h("div", { class: "cg__scroll" });
        const donHost = h("div", { class: "cg__don-host" });
        const root = h("div", { class: "cg cg--collection" }, message, donHost, scroll);
        container.append(root);
        const say = (t = "") => ((message.textContent = t), (message.hidden = !t));

        const draw = () => {
            const rows = (tab === "boss" ? data.boss?.rows : data.global) ?? [];
            const ranks = window.BeyzoneRank.ranks(rows, (a, b) => a.total === b.total);
            const raid = data.boss?.raid;
            const over = Boolean(raid) && raid.status !== "active";
            const rowOf = (player, rank) => {
                const mine = player.username === cards.me();
                return h("li", {},
                    h("div", { class: `cg__player${mine ? " is-me" : ""}${player.banner ? " has-banner" : ""} ${window.BeyzoneRank.tier(rank)}`.trim(), style: cards.bannerStyle(player.banner) },
                        h("span", { class: "cg__rank" }, String(rank)),
                        window.BeyzoneProfile.avatar(player.icon, player.username),
                        h("span", { class: "cg__who" },
                            h("span", { class: "cg__line" },
                                h("span", { class: "cg__name" }, player.username, mine && h("small", {}, " (toi)")),
                                window.BeyzoneAch?.medals(player.username),
                                tab === "boss"
                                    ? [over && rank === 1 && h("span", { class: "cg__perfect" }, "MVP"), player.lastHit && h("span", { class: "cg__perfect" }, "Last hit")]
                                    : [player.mvps > 0 && h("span", { class: "cg__perfect" }, `${player.mvps} MVP`), player.lasthits > 0 && h("span", { class: "cg__perfect" }, `${player.lasthits} Last hit`)]),
                            h("small", { class: "cg__sub" },
                                h("span", { class: "raid-magic" }, `${fmt(player.magic)} magie`), " · ",
                                h("span", { class: "raid-physical" }, `${fmt(player.physical)} physique`),
                                tab === "global" && ` · ${player.wins} raid${player.wins > 1 ? "s" : ""} gagné${player.wins > 1 ? "s" : ""} · ${player.losses} perdu${player.losses > 1 ? "s" : ""}`)),
                        h("span", { class: "cg__count" }, fmt(player.total), h("small", {}, "dégâts"))));
            };
            const tabs = h("div", { class: "raid-tabs", role: "tablist" },
                [["boss", "Boss du mois"], ["global", "Classement général"]].map(([id, label]) =>
                    h("button", { type: "button", role: "tab", "aria-selected": String(tab === id), class: `raid-tabs__tab${tab === id ? " is-on" : ""}`, onclick: () => ((tab = id), draw()) }, label)));
            donHost.replaceChildren(window.BeyzoneRank.box(donName, rows, ranks, rowOf));
            scroll.replaceChildren(
                ...[
                h("div", { class: "cg__head" }, h("h2", {}, "Classement Raid"), button("Actualiser", () => fetchAll())),
                tabs,
                tab === "boss" && raid ? h("p", { class: "raid-rank__boss" },
                    `${raid.id} · ${fmt(raid.hp)} / ${fmt(raid.maxHp)} PV · ${raid.status === "won" ? "vaincu" : raid.status === "lost" ? "perdu" : "en cours"}`) : null,
                h("ol", { class: "cg__players" }, rows.map((p, i) => rowOf(p, ranks[i])))
                ].filter(Boolean)
            );
            say(rows.length ? "" : "Personne n'a encore attaqué.");
        };

        const fetchAll = async () => {
            say("Chargement…");
            try {
                const [boss, global] = await Promise.all([
                    rpc("raid_ranking"), rpc("raid_ranking_global"),
                    cards.load().catch(() => null), window.BeyzoneAch?.loadMedals(),
                    window.BeyzoneRank.don().then((name) => (donName = name)),
                ]);
                if (!alive) return;
                data = { boss, global };
                draw();
            } catch (error) {
                console.error("[Beyzone] Classement Raid :", error.message);
                say("Impossible de charger le classement. Réessaie plus tard.");
            }
        };
        const unwatch = cards.watch(() => data.boss && draw());
        fetchAll();
        return () => {
            alive = false;
            unwatch();
            root.remove();
        };
    };

    window.BeyzoneRaid = { inBattle: () => Boolean(battle), mountBlock, leave };
    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Classement Raid": ranking };

    document.addEventListener("xp:session", ({ detail }) => {
        signedIn = Boolean(detail.username);
        if (!signedIn) {
            leave();
            state = null;
            changed();
        } else load();
    });
    const host = document.querySelector(".xp-raid-host");
    if (host) mountBlock(host);
})();
