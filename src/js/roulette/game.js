// "Maiaroulette": a European roulette (0 green + 36 numbers, red or black) played with the points
// of the player (the same balance as the shop). Mobile first: the wheel on top, the betting table
// under it (red, black, the green 0 and the numbers), a row of chips, and "Lancer". The draw is
// made by the database (supabase/jeux/roulette.sql: roulette_spin): the browser only sends the
// bets, then plays the animation that lands on the pocket the server drew.
// Red / black pay 1 to 1, a number (the green 0 included) pays 35 to 1.
(() => {
    "use strict";

    // The pockets of a European wheel, clockwise from the 0
    const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
    const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
    const colorOf = (n) => (n === 0 ? "green" : REDS.has(n) ? "red" : "black");
    const FILL = { green: "#0b8a3a", red: "#c8102e", black: "#1a1a1a" };
    const CHIPS = [1, 5, 10, 50, 100, 500, 1000];
    const SPIN_MS = 5200;
    const MAX_BETS = 60;
    const SVG_NS = "http://www.w3.org/2000/svg";

    const fmt = (n) => n.toLocaleString("fr-FR");
    const plural = (n, word) => `${fmt(n)} ${word}${n > 1 ? "s" : ""}`;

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
    const s = (tag, props = {}, ...children) => {
        const node = document.createElementNS(SVG_NS, tag);
        for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
        node.append(...children);
        return node;
    };

    const REFUSED = {
        "not enough points": "Pas assez de points pour cette mise.",
        "sign in first": "Connecte-toi pour jouer.",
        "invalid bets": "Mise invalide.",
    };
    const explain = (error) =>
        Object.entries(REFUSED).find(([key]) => error.message.includes(key))?.[1] ||
        "La roulette est indisponible pour le moment.";

    // ---------- The wheel (SVG, 200 x 200) ----------
    const polar = (radius, deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        return [100 + radius * Math.cos(rad), 100 + radius * Math.sin(rad)];
    };
    const wheelSvg = () => {
        const step = 360 / WHEEL.length;
        const svg = s("svg", { viewBox: "0 0 200 200", class: "rl__wheel-svg", "aria-hidden": "true" });
        svg.append(s("circle", { cx: 100, cy: 100, r: 99, fill: "#5b3a1a" }));
        WHEEL.forEach((n, i) => {
            const a0 = i * step - step / 2;
            const a1 = a0 + step;
            const [x0, y0] = polar(94, a0);
            const [x1, y1] = polar(94, a1);
            const [x2, y2] = polar(62, a1);
            const [x3, y3] = polar(62, a0);
            svg.append(
                s("path", {
                    d: `M${x0} ${y0}A94 94 0 0 1 ${x1} ${y1}L${x2} ${y2}A62 62 0 0 0 ${x3} ${y3}Z`,
                    fill: FILL[colorOf(n)],
                    stroke: "#d4af37",
                    "stroke-width": ".6",
                })
            );
            const [tx, ty] = polar(77, i * step);
            svg.append(
                s("text", {
                    x: tx, y: ty, fill: "#fff", "font-size": "9", "font-weight": "700",
                    "text-anchor": "middle", "dominant-baseline": "central",
                    transform: `rotate(${i * step} ${tx} ${ty})`,
                }, String(n))
            );
        });
        svg.append(
            s("circle", { cx: 100, cy: 100, r: 60, fill: "#7a4f24", stroke: "#d4af37", "stroke-width": "1.5" }),
            s("circle", { cx: 100, cy: 100, r: 40, fill: "#c9a24a" }),
            s("circle", { cx: 100, cy: 100, r: 8, fill: "#f4e08a", stroke: "#8a6a1d" })
        );
        return svg;
    };

    // ---------- The game ----------
    function mount(container) {
        let alive = true;
        let state = null; // { balance, net, spins, best }
        let chip = CHIPS[2];
        let custom = false; // the free chip is selected
        let free = 0; // its value
        let bets = new Map(); // "red" | "black" | "n12" -> points
        let history = []; // the bets placed, in order (for "Annuler")
        let spinning = false;
        let wheelAngle = 0;
        let ballAngle = 0;
        const last = []; // the last pockets drawn, most recent first
        const timers = new Set();
        const later = (fn, ms) => {
            const id = setTimeout(() => {
                timers.delete(id);
                fn();
            }, ms);
            timers.add(id);
        };

        // --- DOM ---
        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const balanceNode = h("strong", { class: "rl__balance" }, "…");
        const netNode = h("small", { class: "rl__net" });
        const stakeNode = h("strong", {}, "0");
        const wheel = h("div", { class: "rl__wheel" }, wheelSvg());
        const ball = h("span", { class: "rl__ball" });
        const ring = h("div", { class: "rl__ring" }, ball);
        const pointer = h("span", { class: "rl__pointer", "aria-hidden": "true" });
        const result = h("div", { class: "rl__result", role: "status", "aria-live": "polite" });
        const historyNode = h("ol", { class: "rl__history", "aria-label": "Derniers tirages" });
        const stage = h("div", { class: "rl__stage" }, wheel, ring, pointer);

        const chipsNode = h("div", { class: "rl__chips", role: "radiogroup", "aria-label": "Valeur du jeton" });
        const cells = new Map(); // key -> button
        const cell = (key, label, cls, aria) => {
            const stack = h("span", { class: "rl__stack" });
            const node = h("button", { type: "button", class: `rl__cell ${cls}`, "aria-label": aria, onclick: () => place(key) }, h("span", { class: "rl__label" }, label), stack);
            cells.set(key, node);
            return node;
        };
        const board = h(
            "div",
            { class: "rl__board" },
            cell("n0", "0", "rl__cell--green rl__zero", "Vert, le 0 (paie 35 pour 1)"),
            h("div", { class: "rl__numbers" },
                Array.from({ length: 36 }, (_, i) => i + 1).map((n) =>
                    cell(`n${n}`, String(n), `rl__cell--${colorOf(n)}`, `${n}, ${colorOf(n) === "red" ? "rouge" : "noir"}`))),
            h("div", { class: "rl__outside" },
                cell("red", "Rouge", "rl__cell--red", "Rouge (paie 1 pour 1)"),
                cell("black", "Noir", "rl__cell--black", "Noir (paie 1 pour 1)"))
        );

        const undoButton = h("button", { type: "button", class: "xp-win-btn", onclick: () => undo() }, "Annuler");
        const clearButton = h("button", { type: "button", class: "xp-win-btn", onclick: () => clear() }, "Effacer");
        const spinButton = h("button", { type: "button", class: "xp-win-btn xp-win-btn--default rl__spin", onclick: () => spin() }, "Lancer");

        const scroll = h(
            "div",
            { class: "rl__scroll" },
            h("div", { class: "rl__inner" },
                h("div", { class: "rl__top" },
                    h("div", { class: "rl__wallet" }, h("span", {}, "Solde"), balanceNode, netNode),
                    h("div", { class: "rl__wallet rl__wallet--right" }, h("span", {}, "Mise"), stakeNode)),
                stage,
                result,
                historyNode,
                chipsNode,
                board,
                h("div", { class: "rl__actions" }, undoButton, clearButton, spinButton),
                h("p", { class: "rl__rules" }, "Rouge ou noir : mise ×2 · Un numéro (le 0 vert compris) : mise ×36"))
        );
        const root = h("div", { class: "cg rl" }, message, scroll);
        container.append(root);

        // --- Rendering ---
        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };
        const total = () => [...bets.values()].reduce((a, b) => a + b, 0);
        const available = () => (state ? state.balance - total() : 0);

        // the free chip: the player types the number of points of the chip
        const freeInput = h("input", {
            type: "number", inputmode: "numeric", min: "1", step: "1", placeholder: "pts",
            class: "rl__free-input", "aria-label": "Nombre de points du jeton libre",
            oninput: () => {
                const value = Math.floor(Number(freeInput.value));
                free = Number.isFinite(value) && value > 0 ? value : 0;
            },
        });
        const drawChips = () => {
            chipsNode.replaceChildren(
                ...CHIPS.map((value) =>
                    h("button", {
                        type: "button", role: "radio", "aria-checked": String(!custom && value === chip),
                        class: `rl__chip${!custom && value === chip ? " is-on" : ""}`,
                        onclick: () => { custom = false; chip = value; drawChips(); },
                    }, fmt(value))),
                h("button", {
                    type: "button", role: "radio", "aria-checked": String(custom),
                    class: `rl__chip rl__chip--free${custom ? " is-on" : ""}`,
                    onclick: () => { custom = true; drawChips(); freeInput.focus({ preventScroll: true }); },
                }, "Libre"),
                custom && freeInput
            );
            for (const node of chipsNode.children) node.disabled = spinning;
        };
        const drawBalance = (balance = state?.balance) => {
            balanceNode.textContent = balance == null ? "…" : `${fmt(balance)} pts`;
            if (state) {
                netNode.textContent = `${state.net >= 0 ? "+" : "−"}${fmt(Math.abs(state.net))} net · ${plural(state.spins, "tirage")}`;
                netNode.dataset.sign = state.net > 0 ? "up" : state.net < 0 ? "down" : "";
            }
        };
        const drawBets = () => {
            for (const [key, node] of cells) {
                const amount = bets.get(key);
                node.classList.toggle("has-bet", Boolean(amount));
                node.querySelector(".rl__stack").textContent = amount ? fmt(amount) : "";
            }
            stakeNode.textContent = `${fmt(total())} pts`;
            const idle = !spinning && state;
            undoButton.disabled = !idle || !history.length;
            clearButton.disabled = !idle || !bets.size;
            spinButton.disabled = !idle || !bets.size;
            for (const node of cells.values()) node.disabled = !idle;
            for (const node of chipsNode.children) node.disabled = spinning;
            drawBalance(state ? state.balance - total() : undefined);
        };
        const drawHistory = () =>
            historyNode.replaceChildren(
                ...last.map((n) => h("li", { class: `rl__dot rl__dot--${colorOf(n)}` }, String(n))));

        // --- Betting ---
        function place(key) {
            if (spinning || !state) return;
            const wanted = custom ? free : chip;
            if (wanted < 1) return say("Entre le nombre de points du jeton libre.");
            const amount = Math.min(wanted, available());
            if (amount < 1) return say("Pas assez de points pour miser plus.");
            if (!bets.has(key) && bets.size >= MAX_BETS) return;
            say();
            result.replaceChildren();
            bets.set(key, (bets.get(key) || 0) + amount);
            history.push([key, amount]);
            drawBets();
        }
        function undo() {
            const entry = history.pop();
            if (!entry) return;
            const [key, amount] = entry;
            const rest = (bets.get(key) || 0) - amount;
            if (rest > 0) bets.set(key, rest);
            else bets.delete(key);
            drawBets();
        }
        function clear() {
            bets = new Map();
            history = [];
            drawBets();
        }

        // --- The spin ---
        const payload = () =>
            [...bets].map(([key, amount]) =>
                key === "red" || key === "black" ? { type: key, amount } : { type: "number", n: Number(key.slice(1)), amount });

        const animate = (pocket) => {
            const step = 360 / WHEEL.length;
            const index = WHEEL.indexOf(pocket);
            // the wheel turns clockwise and stops with the pocket under the pointer (at the top)
            const wheelBase = wheelAngle - (wheelAngle % 360);
            wheelAngle = wheelBase + 360 * 5 + (360 - index * step);
            // the ball runs the other way and falls in the pocket (also at the top)
            const ballBase = ballAngle - (((ballAngle % 360) + 360) % 360);
            ballAngle = ballBase - 360 * 7;
            stage.classList.remove("is-landed");
            wheel.style.transition = `transform ${SPIN_MS}ms cubic-bezier(.15,.55,.1,1)`;
            ring.style.transition = `transform ${SPIN_MS - 400}ms cubic-bezier(.2,.5,.2,1)`;
            wheel.style.transform = `rotate(${wheelAngle}deg)`;
            ring.style.transform = `rotate(${ballAngle}deg)`;
            later(() => stage.classList.add("is-landed"), SPIN_MS - 1500);
            window.BeyzoneCasinoSound?.spin(SPIN_MS);
        };

        async function spin() {
            if (spinning || !bets.size || !state) return;
            const client = window.BEYZONE_DB;
            if (!client) return say("Supabase n'est pas configuré.");
            spinning = true;
            say();
            result.replaceChildren();
            drawBets();
            const { data, error } = await client.rpc("roulette_spin", { bets: payload() });
            if (!alive) return;
            if (error) {
                spinning = false;
                say(explain(error));
                load(); // (the balance may have changed)
                return drawBets();
            }
            animate(data.pocket);
            later(() => {
                spinning = false;
                state = { balance: data.balance, net: data.net, spins: data.spins, best: data.best };
                last.unshift(data.pocket);
                last.length = Math.min(last.length, 12);
                bets = new Map();
                history = [];
                drawHistory();
                if (data.gain > 0) window.BeyzoneCasinoSound?.win(data.gain >= data.stake * 5);
                else if (data.gain < 0) window.BeyzoneCasinoSound?.lose();
                const word = { red: "rouge", black: "noir", green: "vert" }[data.color];
                result.replaceChildren(
                    h("span", { class: `rl__dot rl__dot--${data.color} rl__dot--big` }, String(data.pocket)),
                    h("span", { class: "rl__verdict" },
                        h("strong", {}, `${data.pocket} ${word}`),
                        data.gain > 0
                            ? h("em", { class: "is-win" }, `Gagné ! +${fmt(data.gain)} pts`)
                            : data.gain === 0
                                ? h("em", {}, "Mise récupérée.")
                                : h("em", { class: "is-lose" }, `Perdu : −${fmt(-data.gain)} pts`)));
                document.dispatchEvent(new CustomEvent("xp:ach-sync")); // (an achievement may have been won: achievements.js)
                drawBets();
            }, SPIN_MS + 100);
        }

        const load = async () => {
            const client = window.BEYZONE_DB;
            const { data, error } = client
                ? await client.rpc("roulette_state")
                : { error: { message: "Supabase n'est pas configuré" } };
            if (!alive) return;
            if (error) {
                console.error("[Beyzone] Maiaroulette illisible :", error.message);
                return say("Impossible de charger la roulette. Réessaie plus tard.");
            }
            state = data;
            drawBets();
        };

        drawChips();
        drawBets();
        load();

        return () => {
            alive = false;
            timers.forEach(clearTimeout);
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Maiaroulette: mount };
})();
