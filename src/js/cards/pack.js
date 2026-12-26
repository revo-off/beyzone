// "Paquet du jour": one pack of cards a day, plus a golden Mega Maia-pack (one
// card) at each score threshold. The draw, the daily limit and
// the points are all done by the database (supabase/cards.sql); this page only
// plays the show.
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    const BIG = ["shiny", "legendaire", "epic"]; // extra effects when revealed
    const SOUNDS = "../ressources/sounds/"; // relative to index.html
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function mount(container) {
        let alive = true;
        let timer = 0; // countdown
        let frame = 0; // particles
        let particles = [];
        let list = null;
        const sound = (file, volume, loop = false) => {
            const audio = new Audio(SOUNDS + file);
            audio.preload = "auto";
            audio.volume = volume;
            audio.loop = loop;
            return audio;
        };
        const sfx = {
            next: sound("nextcard.wav", 0.5), // on to the next card
            flip: sound("cardflip.ogg", 0.6), // a card is turned over
            legend: sound("legendary_open.wav", 0.7), // a legendary or shiny card is revealed
            open: sound("packopen.ogg", 0.6), // the pack opens
            idle: sound("notopennedpack.mp3", 0.3, true), // a pack waits to be opened
            clown: sound("clown.mp3", 0.35), // a common card in a Mega pack (half of the former volume)
        };
        // refused without a prior click: stays silent
        const play = (audio) => {
            audio.currentTime = 0;
            audio.play().catch(() => {});
        };
        const stop = (audio) => {
            audio.pause();
            audio.currentTime = 0;
        };
        // The sound of the rare cards (cards.hoverSound) is shared with the collection.
        // The waiting sound of the closed pack grows from 10 % to 50 % of the volume (in 10 s),
        // until the pack is completely open.
        const IDLE_FROM = 0.1, IDLE_TO = 0.5, IDLE_RAMP = 10000; // ms
        let rampTimer = 0;
        const startIdle = () => {
            if (!sfx.idle.paused) return; // already playing
            const since = Date.now();
            sfx.idle.volume = IDLE_FROM;
            play(sfx.idle);
            clearInterval(rampTimer);
            rampTimer = setInterval(() => {
                const part = Math.min(1, (Date.now() - since) / IDLE_RAMP);
                sfx.idle.volume = IDLE_FROM + (IDLE_TO - IDLE_FROM) * part;
                if (part === 1) clearInterval(rampTimer);
            }, 100);
        };
        const stopIdle = () => {
            clearInterval(rampTimer);
            stop(sfx.idle);
        };

        const stage = h("div", { class: "cg__stage" });
        const bar = h("div", { class: "cg__bar" });
        const sky = h("canvas", { class: "cg__particles", "aria-hidden": "true" });
        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const foot = h("div", { class: "cg__foot" }); // Mega pack waiting + gauge of the thresholds
        const root = h("div", { class: "cg cg--pack" }, message, stage, bar, foot, sky);
        container.append(root);

        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };

        // ---------- Particles ----------
        // colour: one colour, or a list to pick from; ring: the sparks all go at the
        // same speed (a circle that opens); at (x, y) of the page area
        const emit = (x, y, colour, count, power = 1, ring = false, scale = 1) => {
            const colours = [].concat(colour);
            const turn = Math.random() * Math.PI * 2;
            for (let i = 0; i < count; i++) {
                const angle = ring ? turn + (i / count) * Math.PI * 2 : Math.random() * Math.PI * 2;
                const speed = (ring ? 300 : 80 + Math.random() * 380) * power;
                particles.push({
                    x,
                    y,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed - 80,
                    life: (0.7 + Math.random() * 0.9) * (scale > 1 ? 1.35 : 1),
                    size: (1.5 + Math.random() * 3.5) * scale,
                    colour: i % 4 === 0 ? "#fff" : colours[i % colours.length],
                });
            }
            if (frame) return;
            sky.width = root.clientWidth;
            sky.height = root.clientHeight;
            const ctx = sky.getContext("2d");
            let last = performance.now();
            const draw = (now) => {
                const delta = Math.min(0.05, (now - last) / 1000);
                last = now;
                ctx.clearRect(0, 0, sky.width, sky.height);
                particles = particles.filter((p) => (p.life -= delta) > 0);
                for (const p of particles) {
                    p.vy += 320 * delta;
                    p.vx *= 1 - 1.5 * delta;
                    p.x += p.vx * delta;
                    p.y += p.vy * delta;
                    ctx.globalAlpha = Math.min(1, p.life * 1.5);
                    ctx.fillStyle = p.colour;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                    ctx.fill();
                }
                frame = particles.length ? requestAnimationFrame(draw) : 0;
                if (!frame) ctx.clearRect(0, 0, sky.width, sky.height);
            };
            frame = requestAnimationFrame(draw);
        };
        const burst = (node, colour, count, power = 1) => {
            if (calm()) return;
            const origin = root.getBoundingClientRect();
            const box = node.getBoundingClientRect();
            emit(box.left - origin.left + box.width / 2, box.top - origin.top + box.height / 2, colour, count, power);
        };

        const flash = (colour = "#fff") => {
            if (calm()) return;
            const light = h("div", { class: "cg__flash", style: `--rarity:${colour}`, "aria-hidden": "true" });
            root.append(light);
            setTimeout(() => light.remove(), 900);
        };

        // ---------- Database ----------
        const call = async (name) => {
            const client = window.BEYZONE_DB;
            if (!client) throw new Error("Supabase n'est pas configuré");
            const { data, error } = await client.rpc(name);
            if (error) throw new Error(error.message);
            // achievements.js: the medals won by the cards are told once they are seen (no spoiler):
            // when the cards are claimed (all turned over, or "Passer"); the Mega pack, at its flip
            if (name === "claim_pack") document.dispatchEvent(new CustomEvent("xp:ach-sync"));
            return data;
        };
        const fail = (error, retry) => {
            console.error("[Beyzone] Paquet du jour :", error.message);
            say("Le paquet est indisponible pour le moment.");
            bar.replaceChildren(button("Réessayer", retry));
        };

        // ---------- Gauge of the Mega Maia-packs ----------
        // A golden pack at each threshold of the score (every 5 000 points, see
        // "mega" in cards.json): the bar goes from the last one to the next.
        const fmt = (n) => n.toLocaleString("fr-FR");
        let gauge = null; // { mega, score } of the last state
        let busy = false; // a pack is being opened: the Mega button waits
        let balance = null; // the points the player can spend (shop_state): from the price of a Mega pack, the shop is offered
        let megaPrice = 100000;
        const refreshBalance = async () => {
            try {
                const shop = await call("shop_state");
                if (!alive) return;
                balance = shop.balance;
                megaPrice = shop.megaPrice ?? megaPrice;
                drawFoot();
            } catch {
                /* (no button: the rest works without) */
            }
        };
        let bonus = 0; // welcome packs still to open (an account that never opened a pack has 3)
        const drawFoot = () => {
            if (!gauge || !list?.mega) return foot.replaceChildren();
            const { mega, score } = gauge;
            const share = Math.max(0, Math.min(1, (score - mega.previous) / (mega.next - mega.previous)));
            foot.replaceChildren(...[
                mega.available > 0 && !busy &&
                    button(
                        `Méga Maia-pack doré à ouvrir${mega.available > 1 ? ` (×${mega.available})` : ""}`,
                        () => megaPack(),
                        { class: "cg__mega" }
                    ),
                // no Mega pack to open, but enough points to buy one: the shop of the Mega packs
                !(mega.available > 0) && !busy && balance != null && balance >= megaPrice &&
                    button(
                        `Acheter un Méga Maia-pack (${fmt(balance)} pts)`,
                        () => {
                            window.BeyzoneShopTab = "mega"; // (read by the shop when it opens)
                            document.dispatchEvent(new CustomEvent("xp:open-app", { detail: { name: "Boutique" } })); // (desktop.js)
                        },
                        { class: "cg__mega cg__mega--shop" }
                    ),
                h("div", { class: "cg__gauge" },
                    h("div", { class: "cg__gauge-text" },
                        h("span", {}, `Méga Maia-pack à ${fmt(mega.next)} points`),
                        h("strong", {}, `${fmt(score)} / ${fmt(mega.next)}`)),
                    h("div", {
                        class: "cg__gauge-bar",
                        role: "progressbar",
                        "aria-label": "Points avant le prochain Méga Maia-pack",
                        "aria-valuemin": String(mega.previous),
                        "aria-valuemax": String(mega.next),
                        "aria-valuenow": String(score),
                    }, h("i", { style: `width:${(share * 100).toFixed(1)}%` })))
            ].filter(Boolean));
        };
        const setGauge = (state) => {
            if (state?.mega) gauge = { mega: state.mega, score: state.score };
            if (state && state.bonus != null) bonus = state.bonus;
            drawFoot();
            if (state?.mega) refreshBalance();
        };

        // ---------- Next pack ----------
        const countdown = (seconds) => {
            const target = Date.now() + seconds * 1000;
            const clock = h("strong", {});
            const tick = () => {
                const left = Math.max(0, Math.round((target - Date.now()) / 1000));
                const part = (n) => String(n).padStart(2, "0");
                clock.textContent = `${part(Math.floor(left / 3600))}:${part(Math.floor(left / 60) % 60)}:${part(left % 60)}`;
                if (!left) {
                    clearInterval(timer);
                    refresh();
                }
            };
            clearInterval(timer);
            timer = setInterval(tick, 1000);
            tick();
            return h("p", { class: "cg__next" }, "Prochain paquet dans ", clock);
        };

        // ---------- The closed pack ----------
        // gold: the Mega Maia-pack (golden, one card), otherwise the pack of the day
        const closedPack = (gold = false) => {
            stopParty(); // (the clowns of the previous Mega pack, if "Continuer" was not used)
            clearInterval(timer);
            say();
            startIdle();
            busy = gold;
            drawFoot();
            const pack = h(
                "button",
                {
                    type: "button",
                    class: `pack${gold ? " pack--gold" : ""}`,
                    "aria-label": gold ? "Ouvrir mon Méga Maia-pack" : "Ouvrir mon paquet du jour",
                },
                h("span", { class: "pack__top", "aria-hidden": "true" }),
                gold && h("span", { class: "pack__light", "aria-hidden": "true" }), // light of the tear
                h("span", { class: "pack__body", "aria-hidden": "true" },
                    h("strong", {}, gold ? "Méga Maia-pack" : "Maia-card"),
                    h("img", { src: "../ressources/stickers/maiaclown.png", alt: "", draggable: "false" }),
                    h("small", {}, gold ? "1 carte" : `${list.cardsPerPack} cartes`))
            );
            const open = button(gold ? "Ouvrir mon Méga Maia-pack" : "Ouvrir mon paquet", () => openPack(pack, open, gold), {
                class: "xp-win-btn--default",
            });
            pack.addEventListener("click", () => openPack(pack, open, gold));
            stage.replaceChildren(
                ...[h("div", { class: "cg__rays", "aria-hidden": "true" }), pack,
                    gold && h("p", { class: "cg__say", role: "status", hidden: true })].filter(Boolean)
            );
            bar.replaceChildren(...[
                open,
                gold && button("Retour", () => refresh(), { class: "cg__back" }),
                !gold && bonus > 0 &&
                    h("p", { class: "cg__next" }, `Paquets de bienvenue : ${bonus} à ouvrir`),
            ].filter(Boolean));
        };

        // the golden pack: lets go of the pack of the day on screen
        const megaPack = () => {
            if (opening) return;
            closedPack(true);
        };

        let opening = false;
        const openPack = async (pack, trigger, gold = false) => {
            if (opening) return;
            stopParty();
            opening = true;
            trigger.disabled = true;
            // no way back once the pack is being opened (it would start over in the middle)
            bar.querySelectorAll(".cg__back").forEach((back) => back.remove());
            say();
            // the waiting sound goes on until the pack is open. The golden pack takes
            // its time: it opens, goes back, opens again... (see yoyo)
            let show = null;
            if (gold) {
                pack.classList.add("is-yoyo");
                show = yoyo(pack, stage.querySelector(".cg__say"));
                // "Passer l'animation": jumps to the last second of the opening
                if (!calm()) {
                    const skip = button("Passer l'animation", () => show.skip(), { class: "cg__skip" });
                    bar.append(skip);
                    show.done.then(() => skip.remove());
                }
            } else {
                pack.classList.add("is-charging");
            }
            let state;
            try {
                // the shaking lasts at least this long
                [state] = await Promise.all([call(gold ? "open_mega_pack" : "open_pack"), gold ? show.done : wait(calm() ? 0 : 1700)]);
            } catch (error) {
                opening = false;
                show?.cancel();
                if (alive) {
                    pack.classList.remove("is-charging", "is-yoyo");
                    fail(error, gold ? refresh : closedPack); // (closedPack starts the waiting sound again)
                }
                return;
            }
            if (!alive) return;
            // the GIFs load during the tear
            for (const id of state.cards) {
                const card = list.byId.get(id);
                if (card) new Image().src = cards.gifOf(card);
            }
            pack.classList.add("is-open");
            stopIdle();
            play(sfx.open);
            flash();
            burst(pack, "#ffe27a", 170, 1.5);
            if (gold) goldOpening(pack);
            await wait(calm() ? 0 : 800);
            opening = false;
            if (alive) pile(state, gold);
        };

        // ---------- A shiny card: blue fireworks and a show ----------
        const BLUES = ["#2f7bff", "#7fe6ff", "#4dd2ff", "#8a9bff", "#b9f2ff"];
        const fireworkTimers = [];
        const later = (fn, ms) => fireworkTimers.push(setTimeout(fn, ms));
        const fw = (file, volume) => {
            const audio = new Audio(SOUNDS + encodeURIComponent(file));
            audio.volume = volume;
            audio.play().catch(() => {});
        };
        // a rocket climbs from the bottom to (x, y) then opens in blue
        const rocket = (x, y) => {
            const height = root.clientHeight;
            const trail = h("div", { class: "cg__rocket", "aria-hidden": "true",
                style: `left:${x}px;top:${height}px;--rise:${y - height}px` });
            root.append(trail);
            fw("fw_launch.wav", 0.18);
            later(() => {
                trail.remove();
                if (!alive) return;
                emit(x, y, BLUES, 130, 1.3, false, 1.15); // the burst
                emit(x, y, BLUES, 40, 1.2, true, 1.3); // and its ring
                fw(`fw_boom ${1 + Math.floor(Math.random() * 6)}.wav`, 0.3);
                flash(BLUES[Math.floor(Math.random() * BLUES.length)]);
            }, 650);
        };
        const shinyShow = (node) => {
            if (calm()) return;
            const width = root.clientWidth;
            const height = root.clientHeight;
            // blue rays turning behind the cards, a banner, the card glows
            const rays = h("div", { class: "cg__rays cg__rays--shiny", "aria-hidden": "true" });
            stage.prepend(rays);
            const banner = h("div", { class: "cg__shiny", "aria-hidden": "true" }, h("strong", {}, "SHINY !"));
            root.append(banner);
            node.classList.add("is-shiny-reveal");
            stage.classList.add("is-shaking-hard");
            later(() => stage.classList.remove("is-shaking-hard"), 1400);
            later(() => banner.remove(), 2800);
            later(() => rays.classList.add("is-leaving"), 4200);
            later(() => rays.remove(), 5200);
            // fireworks: eight rockets over three seconds, then a final bouquet
            for (let i = 0; i < 8; i++) {
                later(() => alive && rocket(width * (0.12 + Math.random() * 0.76), height * (0.12 + Math.random() * 0.33)), 250 + i * 380);
            }
            later(() => {
                if (!alive) return;
                for (const k of [0.25, 0.5, 0.75]) rocket(width * k, height * (0.2 + Math.random() * 0.15));
            }, 3600);
        };

        // ---------- A common card in a Mega pack: it rains clowns, party lights ----------
        const BEAMS = ["#ff2bd6", "#27e8ff", "#ffe600", "#7a5cff", "#45ff7a", "#ff7a1a", "#ff3b3b"];
        let party = null; // the show in progress: it lasts until "Continuer"
        const endParty = () => {
            const gone = party;
            party = null;
            if (!gone) return;
            gone.classList.add("is-leaving");
            later(() => gone.remove(), 1000);
        };
        const stopParty = () => {
            stop(sfx.clown);
            endParty();
        };
        const clownShow = () => {
            endParty(); // (the sound is started by the caller: not stopped here)
            if (calm()) return;
            const width = root.clientWidth;
            const height = root.clientHeight;
            const show = h("div", { class: "cg__party", "aria-hidden": "true" });
            // coloured beams swinging from the top, like in a club
            BEAMS.forEach((colour, i) => {
                show.append(h("i", {
                    class: "cg__beam",
                    style: [
                        `left:${(i + 0.5) * (100 / BEAMS.length)}%`,
                        `--c:${colour}`,
                        `--a1:${-30 - Math.random() * 25}deg`,
                        `--a2:${30 + Math.random() * 25}deg`,
                        `--t:${1.1 + Math.random() * 1.1}s`,
                        `animation-delay:${-Math.random() * 2}s`,
                    ].join(";"),
                }));
            });
            // a rain of clowns
            for (let i = 0; i < 34; i++) {
                const size = 2.2 + Math.random() * 2.8;
                show.append(h("img", {
                    class: "cg__clown",
                    src: "../ressources/stickers/maiaclown.png",
                    alt: "",
                    draggable: "false",
                    style: [
                        `left:${Math.random() * 96}%`,
                        `width:${size}rem`,
                        `--drop:${height + 140}px`,
                        `--spin:${(Math.random() < 0.5 ? -1 : 1) * (120 + Math.random() * 360)}deg`,
                        `animation-duration:${2.2 + Math.random() * 1.8}s`,
                        `animation-delay:${Math.random() * 2.4}s`,
                    ].join(";"),
                }));
            }
            root.append(show);
            party = show;
        };

        // ---------- A legendary card: a golden explosion on the card ----------
        const GOLDS = ["#ffd21f", "#ffe27a", "#fff3a8", "#ffb300", "#ff9d00"];
        const goldBlast = (node) => {
            if (calm()) return;
            const origin = root.getBoundingClientRect();
            const box = node.getBoundingClientRect();
            const x = box.left - origin.left + box.width / 2;
            const y = box.top - origin.top + box.height / 2;
            const blast = h("div", { class: "cg__blast", "aria-hidden": "true", style: `left:${x}px;top:${y}px` },
                h("i", { class: "cg__blast-core" }), h("i", { class: "cg__blast-ring" }),
                h("i", { class: "cg__blast-ring cg__blast-ring--late" }));
            root.append(blast);
            node.classList.add("is-gold-reveal");
            emit(x, y, GOLDS, 150, 1.5, false, 1.2); // the explosion
            emit(x, y, GOLDS, 44, 1.3, true, 1.4); // and its shock wave
            later(() => emit(x, y, GOLDS, 70, 0.8), 180); // the sparks that follow
            later(() => blast.remove(), 1400);
            goldConfetti();
        };
        // golden confetti falling from the sky
        const goldConfetti = () => {
            const height = root.clientHeight;
            const rain = h("div", { class: "cg__confettis", "aria-hidden": "true" });
            for (let i = 0; i < 110; i++) {
                rain.append(h("i", {
                    class: "cg__confetti",
                    style: [
                        `left:${Math.random() * 100}%`,
                        `width:${0.3 + Math.random() * 0.35}rem`,
                        `height:${0.55 + Math.random() * 0.55}rem`,
                        `background:${GOLDS[i % GOLDS.length]}`,
                        `--drop:${height + 60}px`,
                        `--sway:${(Math.random() - 0.5) * 120}px`,
                        `--spin:${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720)}deg`,
                        `animation-duration:${2.6 + Math.random() * 2}s`,
                        `animation-delay:${Math.random() * 1.6}s`,
                    ].join(";"),
                }));
            }
            root.append(rain);
            later(() => rain.remove(), 6500);
        };

        // ---------- The Mega pack opens... or not ----------
        // The golden pack tears open to 80 %, goes back to 50 %, up to 70 %, down to
        // 20 % and finally opens for good: ten seconds of coming and going.
        // [opening reached (0 to 1), ms to get there, what the pack "says"]
        const YOYO = [
            [0.8, 2600, "Ça s'ouvre…"],
            [0.5, 1200, "Non, attends…"],
            [0.7, 1000, "Ah si, ça revient !"],
            [0.2, 1800, "Ah… non."],
            [1, 3400, "Cette fois c'est la bonne !"],
        ];
        const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
        const yoyo = (pack, caption) => {
            let cancelled = false;
            let frameId = 0;
            let skipNow = () => {};
            const done = new Promise((resolve) => {
                if (calm()) return resolve();
                const say = (text) => {
                    caption.textContent = text;
                    caption.hidden = false;
                    caption.classList.remove("is-pop");
                    void caption.offsetWidth; // restarts the little pop
                    caption.classList.add("is-pop");
                };
                let from = 0;
                let index = 0;
                let start = performance.now();
                let shown = 0; // the opening shown now
                let limit = null; // a step cut short (the skip): its duration
                say(YOYO[0][2]);
                // skip: straight to the last second of the animation, from where the pack is now
                skipNow = () => {
                    const last = YOYO.length - 1;
                    const now = performance.now();
                    if (index === last && (limit ?? YOYO[last][1]) - (now - start) <= 1000) return;
                    if (index !== last) say(YOYO[last][2]);
                    index = last;
                    from = shown;
                    start = now;
                    limit = 1000;
                };
                const tick = (now) => {
                    if (cancelled || !alive) return resolve();
                    const [to, base] = YOYO[index];
                    const ms = limit ?? base;
                    const t = Math.min(1, (now - start) / ms);
                    const p = from + (to - from) * ease(t);
                    shown = p;
                    pack.style.setProperty("--open", p.toFixed(3));
                    // golden sparks leak from the tear, more and more
                    if (Math.random() < 0.3 + p * 0.6) {
                        const origin = root.getBoundingClientRect();
                        const box = pack.getBoundingClientRect();
                        emit(box.left - origin.left + box.width * (0.12 + Math.random() * 0.76),
                            box.top - origin.top + box.height * 0.16, GOLDS, 2 + Math.round(p * 5), 0.4 + p * 0.5, false, 0.8);
                    }
                    if (t >= 1) {
                        from = to;
                        index++;
                        limit = null;
                        start = now;
                        if (index >= YOYO.length) return resolve();
                        say(YOYO[index][2]);
                    }
                    frameId = requestAnimationFrame(tick);
                };
                frameId = requestAnimationFrame(tick);
            });
            return {
                done,
                skip: () => skipNow(),
                cancel: () => {
                    cancelled = true;
                    cancelAnimationFrame(frameId);
                    pack.style.removeProperty("--open");
                    caption.hidden = true;
                },
            };
        };
        // the pack finally opens: gold everywhere
        const goldOpening = (pack) => {
            stage.querySelector(".cg__say")?.setAttribute("hidden", "");
            if (calm()) return;
            flash("#ffd21f");
            stage.classList.add("is-shaking");
            later(() => stage.classList.remove("is-shaking"), 800);
            burst(pack, GOLDS, 240, 1.8);
            later(() => burst(pack, GOLDS, 140, 1.1), 250);
            const origin = root.getBoundingClientRect();
            const box = pack.getBoundingClientRect();
            emit(box.left - origin.left + box.width / 2, box.top - origin.top + box.height / 2, GOLDS, 50, 1.4, true, 1.4);
            goldConfetti();
        };

        // ---------- The five cards ----------
        const effects = (node, card) => {
            const big = BIG.includes(card.rarity.id);
            if (card.rarity.id === "legendaire" || card.rarity.id === "shiny") play(sfx.legend);
            if (card.rarity.id === "legendaire") goldBlast(node);
            if (card.rarity.id === "shiny") shinyShow(node);
            burst(node, card.rarity.color, big ? 140 : 45, big ? 1.3 : 0.7);
            if (!big) return;
            flash(card.rarity.color);
            stage.classList.add("is-shaking");
            setTimeout(() => stage.classList.remove("is-shaking"), 600);
        };
        const pointsOf = (drawn) => drawn.reduce((sum, card) => sum + card.rarity.points, 0);
        const drawnOf = (state) => state.cards.map((id) => list.byId.get(id)).filter(Boolean);
        // For each card opened: is it the first copy (NEW), or how many copies
        // the player has now, this one included (x2 at the second one).
        // `owned` is the collection (with this pack once it is granted).
        const tagsOf = (state, drawn) => {
            if (!state.owned) return drawn.map(() => null); // database not updated yet
            const inPack = {};
            drawn.forEach((card) => (inPack[card.id] = (inPack[card.id] || 0) + 1));
            const seen = {};
            return drawn.map((card) => {
                const before = (state.owned[card.id] || 0) - (state.claimed ? inPack[card.id] : 0);
                const earlier = seen[card.id] || 0; // same card earlier in this pack
                seen[card.id] = earlier + 1;
                return { isNew: before + earlier === 0, copies: before + earlier + 1 };
            });
        };

        // Face-down pile: touch to turn the top card, touch again for the next
        // mega: the Mega pack, whose card is granted at once (nothing to claim)
        const pile = (state, mega = false) => {
            say();
            stopIdle();
            busy = true;
            drawFoot();
            const drawn = drawnOf(state);
            const tags = tagsOf(state, drawn);
            let top = 0;
            let saved = mega ? Promise.resolve(state) : null; // promise of the state once the cards are granted
            let turnedAt = 0;
            const progress = h("p", { class: "cg__next", role: "status" });

            const hovers = [];
            const slots = drawn.map((card, i) => {
                const node = cards.element(card, { animated: true, down: true, tags: tags[i] });
                cards.tilt(node);
                const slot = h("button", { type: "button", class: "cg__stacked", style: `--i:${i}` }, node);
                hovers[i] = cards.hoverSound(slot, card, () => i === top && !node.classList.contains("is-down"));
                // a finger sliding over the card only tilts it
                let from = null;
                slot.addEventListener("pointerdown", (event) => (from = [event.clientX, event.clientY]));
                slot.addEventListener("click", (event) => {
                    const slid = from && event.detail &&
                        Math.hypot(event.clientX - from[0], event.clientY - from[1]) > 14;
                    if (i === top && !slid) touch();
                });
                return slot;
            });

            const arrange = () => {
                slots.forEach((slot, i) => {
                    slot.style.setProperty("--depth", i - top);
                    slot.classList.toggle("is-top", i === top);
                    slot.classList.toggle("is-gone", i < top);
                    slot.tabIndex = i === top ? 0 : -1;
                });
                const down = slots[top].firstElementChild.classList.contains("is-down");
                slots[top].setAttribute("aria-label", down ? `Retourner la carte ${top + 1}` : `${drawn[top].title}, ${drawn[top].rarity.label}`);
                const action = down ? "touche pour la retourner" : top < drawn.length - 1 ? "touche pour la suivante" : "touche pour voir ton paquet";
                progress.textContent = `Carte ${top + 1} / ${drawn.length} : ${action}`;
            };

            const touch = async () => {
                const node = slots[top].firstElementChild;
                if (node.classList.contains("is-down")) {
                    node.classList.remove("is-down");
                    play(sfx.flip);
                    turnedAt = Date.now();
                    effects(node, drawn[top]);
                    cards.cardSound(drawn[top]); // the sound of some cards (67...), shared with the viewer
                    if (mega && drawn[top].rarity.id === "commune") {
                        play(sfx.clown); // too bad!
                        clownShow();
                        document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "megaclown" } })); // (achievements.js)
                    }
                    if (mega) document.dispatchEvent(new CustomEvent("xp:ach-sync")); // (the card of the Mega pack is seen)
                    hovers[top](); // the pointer is already over it
                    // once the flip is over, the card shimmers by itself
                    setTimeout(() => node.classList.add("is-idle"), 700);
                    // every card has been seen: they are granted now
                    if (top === drawn.length - 1 && !mega) saved = claim();
                    arrange();
                } else if (Date.now() - turnedAt > 450) { // not by a double tap
                    cards.stopRare();
                    play(sfx.next);
                    if (top < drawn.length - 1) {
                        top++;
                        arrange();
                        slots[top].focus({ preventScroll: true });
                    } else {
                        const done = await saved;
                        if (done && alive) summary(done, true, mega);
                    }
                }
            };

            const skip = button("Passer", async () => {
                skip.disabled = true;
                const done = await (saved ??= claim());
                if (done && alive) summary(done, true, mega);
            });
            stage.replaceChildren(h("div", { class: "cg__deck" }, slots));
            bar.replaceChildren(progress, skip);
            arrange();
        };

        // all the cards are seen: they join the collection, points are added
        const claim = async () => {
            try {
                const state = await call("claim_pack");
                if (alive) {
                    gauge = { mega: state.mega, score: state.score }; // the points are in: the gauge moves
                }
                return state;
            } catch (error) {
                if (alive) fail(error, refresh);
                return null;
            }
        };

        // The cards side by side. fresh: they were just opened; mega: the Mega pack
        const summary = (state, fresh = false, mega = false, last = false) => {
            say();
            stopIdle();
            cards.stopRare();
            busy = false;
            setGauge(state);
            const drawn = drawnOf(state);
            // the NEW / xN stickers only just after the opening: later, the duplicates sold would look new
            const tags = fresh ? tagsOf(state, drawn) : drawn.map(() => null);
            const total = pointsOf(drawn);
            const hand = h("div", { class: "cg__hand" }, drawn.map((card, i) => {
                const slot = h(
                    "button",
                    {
                        type: "button",
                        class: `cg__slot${fresh ? " is-dealt" : ""}`,
                        style: `--i:${i}`,
                        "aria-label": `${card.title}, ${card.rarity.label}`,
                        onclick: () => cards.view(root, card, null, tags[i], true),
                    },
                    cards.element(card, { animated: true, tags: tags[i], stats: true })
                );
                cards.hoverSound(slot, card);
                return slot;
            }));
            stage.replaceChildren(hand);
            bar.replaceChildren(
                h("p", { class: `cg__gain${fresh ? " is-new" : ""}` },
                    mega
                        ? `Méga Maia-pack : +${total} points ! Score : ${state.score}`
                        : last ? `Dernière carte ouverte (Méga Maia-pack) : +${total} points. Score : ${state.score}`
                        : fresh ? `+${total} points ! Score : ${state.score}` : `Paquet du jour : +${total} points. Score : ${state.score}`),
                mega
                    ? button("Continuer", () => { stopParty(); refresh(); }, { class: "xp-win-btn--default" })
                    : state.bonus > 0
                        // welcome packs: the next one can be opened right away
                        ? button(`Ouvrir le paquet suivant (${state.bonus} restant${state.bonus > 1 ? "s" : ""})`, () => closedPack(), {
                              class: "xp-win-btn--default",
                          })
                        : countdown(state.secondsLeft)
            );
            // duplicates: which statistics are kept (choice.js); the stats of the cards appear when they are known
            window.BeyzoneChoice?.run(root);
        };

        const refresh = async () => {
            stopParty();
            say("Chargement…");
            bar.replaceChildren();
            let state;
            try {
                [list, state] = await Promise.all([cards.load(), call("pack_status")]);
            } catch (error) {
                if (alive) fail(error, refresh);
                return;
            }
            if (!alive) return;
            busy = false;
            setGauge(state);
            if (!state.cards) closedPack();
            // nothing left to open and the last pack opened is a Mega pack: its card is the one shown
            else if (state.claimed && state.megaLast && !(state.bonus > 0) && list.byId.has(state.megaLast))
                summary({ ...state, cards: [state.megaLast] }, false, false, true);
            else if (state.claimed) summary(state);
            else pile(state);
        };

        refresh();

        return () => {
            alive = false;
            Object.values(sfx).forEach(stop);
            clearInterval(rampTimer);
            fireworkTimers.forEach(clearTimeout);
            cards.stopRare();
            clearInterval(timer);
            cancelAnimationFrame(frame);
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Paquet du jour": mount };
})();
