// "Maiajack": a blackjack against an AI dealer, played with the points of the player (the same
// balance and the same chips as Maiaroulette, free chip included). Mobile first. The deck and the
// dealer's play are on the server (supabase/jeux/jack.sql): the browser only sends the bet and the
// actions (hit, stand, double), then shows the cards it gets back.
// 21 wins, blackjack pays 3 to 2, the dealer stands on 17, double on the first two cards.
(() => {
    "use strict";

    const CHIPS = [1, 5, 10, 50, 100, 500, 1000];
    const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
    const SUITS = ["♠", "♥", "♦", "♣"];
    const REVEAL_MS = 550;
    const sound = { deals: (n) => { for (let k = 0; k < n; k++) setTimeout(() => window.BeyzoneCasinoSound?.deal(), k * 160); }, deal: () => window.BeyzoneCasinoSound?.deal(), win: (big) => window.BeyzoneCasinoSound?.win(big), lose: () => window.BeyzoneCasinoSound?.lose() };

    const fmt = (n) => n.toLocaleString("fr-FR");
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

    // Same count as the server (the aces are 11, then 1 while the hand is over 21)
    const value = (hand) => {
        let total = 0;
        let aces = 0;
        for (const card of hand) {
            const rank = card % 13;
            if (rank === 0) { aces++; total += 11; } else total += rank >= 9 ? 10 : rank + 1;
        }
        while (total > 21 && aces > 0) { total -= 10; aces--; }
        return total;
    };

    const REFUSED = {
        "not enough points": "Pas assez de points pour cette mise.",
        "sign in first": "Connecte-toi pour jouer.",
        "invalid bet": "Mise invalide.",
        "hand in progress": "Une main est déjà en cours.",
        "no hand in progress": "Aucune main en cours.",
        "cannot double": "Tu ne peux pas doubler maintenant.",
    };
    const explain = (error) =>
        Object.entries(REFUSED).find(([key]) => error.message.includes(key))?.[1] ||
        "Le blackjack est indisponible pour le moment.";

    const card = (n, { hidden = false } = {}) => {
        if (hidden) return h("span", { class: "jk__card jk__card--back", "aria-label": "Carte cachée" });
        const red = Math.floor(n / 13) === 1 || Math.floor(n / 13) === 2;
        return h("span", { class: `jk__card${red ? " is-red" : ""}`, "aria-label": `${RANKS[n % 13]} ${SUITS[Math.floor(n / 13)]}` },
            h("b", {}, RANKS[n % 13]), h("i", {}, SUITS[Math.floor(n / 13)]));
    };

    function mount(container) {
        let alive = true;
        let state = null; // { balance, net, hands, wins, best, current }
        let chip = CHIPS[2];
        let custom = false;
        let free = 0;
        let bet = 0; // the bet being prepared
        let busy = false;
        let view = { player: [], dealer: [], hole: false, result: null };

        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        // --- DOM ---
        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const balanceNode = h("strong", {}, "…");
        const netNode = h("small", { class: "rl__net" });
        const betNode = h("strong", {}, "0 pts");
        const dealerCards = h("div", { class: "jk__hand" });
        const playerCards = h("div", { class: "jk__hand" });
        const dealerTotal = h("span", { class: "jk__total" });
        const playerTotal = h("span", { class: "jk__total" });
        const result = h("div", { class: "jk__result", role: "status", "aria-live": "polite" });
        const chipsNode = h("div", { class: "rl__chips", role: "radiogroup", "aria-label": "Valeur du jeton" });
        const freeInput = h("input", {
            type: "number", inputmode: "numeric", min: "1", step: "1", placeholder: "pts",
            class: "rl__free-input", "aria-label": "Nombre de points du jeton libre",
            oninput: () => {
                const n = Math.floor(Number(freeInput.value));
                free = Number.isFinite(n) && n > 0 ? n : 0;
            },
        });
        const clearButton = h("button", { type: "button", class: "xp-win-btn", onclick: () => { bet = 0; draw(); } }, "Effacer");
        const dealButton = h("button", { type: "button", class: "xp-win-btn xp-win-btn--default rl__spin", onclick: () => deal() }, "Distribuer");
        const hitButton = h("button", { type: "button", class: "xp-win-btn xp-win-btn--default", onclick: () => act("hit") }, "Tirer");
        const standButton = h("button", { type: "button", class: "xp-win-btn", onclick: () => act("stand") }, "Rester");
        const doubleButton = h("button", { type: "button", class: "xp-win-btn", onclick: () => act("double") }, "Doubler");
        const betActions = h("div", { class: "rl__actions" }, clearButton, dealButton);
        const playActions = h("div", { class: "rl__actions" }, hitButton, standButton, doubleButton);

        const scroll = h("div", { class: "rl__scroll" },
            h("div", { class: "rl__inner" },
                h("div", { class: "rl__top" },
                    h("div", { class: "rl__wallet" }, h("span", {}, "Solde"), balanceNode, netNode),
                    h("div", { class: "rl__wallet rl__wallet--right" }, h("span", {}, "Mise"), betNode)),
                h("div", { class: "jk__table" },
                    h("div", { class: "jk__seat" }, h("span", { class: "jk__who" }, "Croupier", dealerTotal), dealerCards),
                    result,
                    h("div", { class: "jk__seat" }, h("span", { class: "jk__who" }, "Toi", playerTotal), playerCards)),
                chipsNode, betActions, playActions,
                h("p", { class: "rl__rules" }, "Blackjack : mise ×2,5 · Victoire : mise ×2 · Le croupier reste à 17")));
        const root = h("div", { class: "cg rl jk" }, message, scroll);
        container.append(root);

        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };
        const playing = () => Boolean(state?.current);
        const available = () => (state ? state.balance - (playing() ? 0 : bet) : 0);

        const drawChips = () => {
            chipsNode.replaceChildren(
                ...CHIPS.map((n) => h("button", {
                    type: "button", role: "radio", "aria-checked": String(!custom && n === chip),
                    class: `rl__chip${!custom && n === chip ? " is-on" : ""}`,
                    onclick: () => { custom = false; chip = n; add(n); drawChips(); },
                }, fmt(n))),
                h("button", {
                    type: "button", role: "radio", "aria-checked": String(custom),
                    class: `rl__chip rl__chip--free${custom ? " is-on" : ""}`,
                    onclick: () => { custom = true; drawChips(); freeInput.focus({ preventScroll: true }); },
                }, "Libre"),
                custom && freeInput,
                custom && h("button", { type: "button", class: "xp-win-btn", onclick: () => add(free) }, "Miser")
            );
            lock();
        };
        // a chip adds its points to the bet being prepared (the free chip: with "Miser")
        const add = (n) => {
            if (busy || playing() || !state) return;
            if (n < 1) return say("Entre le nombre de points du jeton libre.");
            const amount = Math.min(n, available());
            if (amount < 1) return say("Pas assez de points pour miser plus.");
            say();
            result.replaceChildren();
            bet += amount;
            draw();
        };
        const lock = () => {
            for (const node of chipsNode.children) node.disabled = busy || playing();
        };

        const draw = () => {
            const cur = state?.current;
            const hand = (cards, hole) => cards.map((c) => card(c)).concat(hole ? [card(0, { hidden: true })] : []);
            dealerCards.replaceChildren(...hand(view.dealer, view.hole));
            playerCards.replaceChildren(...hand(view.player, false));
            dealerTotal.textContent = view.dealer.length && !view.hole ? ` · ${value(view.dealer)}` : "";
            playerTotal.textContent = view.player.length ? ` · ${value(view.player)}` : "";
            const shownBet = cur ? cur.bet : bet;
            betNode.textContent = `${fmt(shownBet)} pts`;
            if (state) {
                balanceNode.textContent = `${fmt(state.balance)} pts`;
                netNode.textContent = `${state.net >= 0 ? "+" : "−"}${fmt(Math.abs(state.net))} net · ${fmt(state.wins)}/${fmt(state.hands)} gagnées`;
                netNode.dataset.sign = state.net > 0 ? "up" : state.net < 0 ? "down" : "";
            }
            betActions.hidden = playing() || (busy && !bet);
            playActions.hidden = !playing();
            clearButton.disabled = busy || !bet;
            dealButton.disabled = busy || !bet || !state;
            for (const b of [hitButton, standButton]) b.disabled = busy;
            doubleButton.disabled = busy || !cur?.canDouble || state.balance < cur.bet;
            lock();
        };

        const WORDS = {
            blackjack: ["Blackjack !", "is-win"], win: ["Gagné !", "is-win"], push: ["Égalité, mise rendue.", ""],
            lose: ["Perdu.", "is-lose"], bust: ["Tu dépasses 21 : perdu.", "is-lose"],
        };

        // The server answered: a hand in progress, or a hand over (data.result: the dealer's cards come one by one)
        async function show(data) {
            if (!data.result) {
                const before = view.player.length + view.dealer.length;
                const now = data.current.player.length + data.current.dealer.length;
                if (now > before) sound.deals(before === 0 ? now : 1); // (the first deal: the four cards one after the other)
                state = data;
                view = { player: data.current.player, dealer: data.current.dealer, hole: true, result: null };
                return draw();
            }
            busy = true;
            if (data.player.length > view.player.length) sound.deals(view.player.length ? 1 : 4); // (a card drawn, or the first deal of a blackjack)
            view = { player: data.player, dealer: data.dealer.slice(0, 1), hole: true, result: null };
            state = { ...data, current: null, balance: state.balance }; // (the balance is shown at the end)
            draw();
            await wait(REVEAL_MS);
            for (let n = 1; n < data.dealer.length && alive; n++) {
                view = { ...view, dealer: data.dealer.slice(0, n + 1), hole: false };
                sound.deal();
                draw();
                await wait(REVEAL_MS);
            }
            if (!alive) return;
            view = { ...view, dealer: data.dealer, hole: false };
            state = data;
            busy = false;
            bet = 0;
            document.dispatchEvent(new CustomEvent("xp:ach-sync")); // (an achievement may have been won: achievements.js)
            if (data.gain > 0) sound.win(data.result === "blackjack");
            else if (data.gain < 0) sound.lose();
            const [text, cls] = WORDS[data.result];
            result.replaceChildren(
                h("strong", { class: cls }, text),
                data.gain > 0 ? h("em", { class: "is-win" }, `+${fmt(data.gain)} pts`)
                    : data.gain < 0 ? h("em", { class: "is-lose" }, `−${fmt(-data.gain)} pts`) : null);
            draw();
        }

        const call = async (name, args) => {
            const client = window.BEYZONE_DB;
            if (!client) return say("Supabase n'est pas configuré.");
            busy = true;
            say();
            draw();
            const { data, error } = await client.rpc(name, args);
            if (!alive) return;
            if (error) {
                busy = false;
                say(explain(error));
                await load(); // (the hand may have changed)
                return;
            }
            busy = false;
            await show(data);
        };
        function deal() {
            if (busy || playing() || !bet) return;
            result.replaceChildren();
            return call("jack_deal", { bet });
        }
        function act(action) {
            if (busy || !playing()) return;
            return call("jack_act", { action });
        }

        async function load() {
            const client = window.BEYZONE_DB;
            const { data, error } = client
                ? await client.rpc("jack_state")
                : { error: { message: "Supabase n'est pas configuré" } };
            if (!alive) return;
            if (error) {
                console.error("[Beyzone] Maiajack illisible :", error.message);
                return say("Impossible de charger le blackjack. Réessaie plus tard.");
            }
            if (data.current) { // a hand left in progress: it goes on
                state = data;
                view = { player: data.current.player, dealer: data.current.dealer, hole: true, result: null };
            } else {
                state = data;
                view = { player: [], dealer: [], hole: false, result: null };
            }
            draw();
        }

        drawChips();
        draw();
        load();

        return () => {
            alive = false;
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Maiajack: mount };
})();
