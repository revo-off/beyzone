// "Classement Maiasino": players ranked by the points won minus the points lost at Maiaroulette and Maiajack, open
// to everyone. Reads casino_ranking() (see supabase/jeux/maiasino.sql). Same look as the Collection
// page (css/cards.css): the icon and the banner worn from the shop are shown.
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    const fmt = (n) => n.toLocaleString("fr-FR");
    const net = (player) => player.won - player.lost; // the score: the points won minus the points lost
    const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

    function mount(container) {
        let alive = true;
        let players = null;

        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const scroll = h("div", { class: "cg__scroll" });
        const root = h("div", { class: "cg cg--collection" }, message, scroll);
        container.append(root);

        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };

        const draw = () => {
            let rank = 0;
            const rows = players.map((player, i) => {
                // the same score shares the rank
                if (!players[i - 1] || net(players[i - 1]) !== net(player)) rank = i + 1;
                const mine = player.username === cards.me();
                return h(
                    "li",
                    {},
                    h(
                        "div",
                        {
                            class: `cg__player${mine ? " is-me" : ""}${player.banner ? " has-banner" : ""}`,
                            style: cards.bannerStyle(player.banner),
                        },
                        h("span", { class: "cg__rank" }, String(rank)),
                        cards.avatar(player.icon),
                        h("span", { class: "cg__who" },
                            h("span", { class: "cg__line" },
                                h("span", { class: "cg__name" }, player.username, mine && h("small", {}, " (toi)")),
                                window.BeyzoneAch?.medals(player.username)), // (the medals chosen: achievements.js)
                            h("small", { class: "cg__sub" },
                                `Blackjack ${player.jack_wins}V/${player.jack_losses}D${player.blackjacks > 0 ? ` · ${plural(player.blackjacks, "blackjack")} de 21` : ""}`),
                            h("small", { class: "cg__sub" },
                                `Roulette ${player.roulette_wins}V/${player.roulette_losses}D · ${`${fmt(player.greens)} ${player.greens > 1 ? "cases vertes" : "case verte"}`}`)),
                        h("span", { class: "cg__count cg__time" },
                            `${net(player) < 0 ? "−" : ""}${fmt(Math.abs(net(player)))} pts`,
                            h("small", {}, `+${fmt(player.won)} · −${fmt(player.lost)}`))
                    )
                );
            });
            scroll.replaceChildren(
                h("div", { class: "cg__head" }, h("h2", {}, "Classement Maiasino"), button("Actualiser", () => load())),
                h("ol", { class: "cg__players" }, rows)
            );
            say(players.length ? "" : "Aucune partie pour le moment.");
        };

        const load = async () => {
            say("Chargement…");
            const client = window.BEYZONE_DB;
            // (the list of the cards knows the special icons worn by the players)
            const [{ data, error }] = await Promise.all([
                client ? client.rpc("casino_ranking") : { error: { message: "Supabase n'est pas configuré" } },
                cards.load().catch(() => null),
                window.BeyzoneAch?.loadMedals(),
            ]);
            if (!alive) return;
            if (error) {
                console.error("[Beyzone] Classement Maiasino illisible :", error.message);
                say("Impossible de charger le classement. Réessaie plus tard.");
                return;
            }
            players = data;
            draw();
        };

        const unwatch = cards.watch(() => players && draw());
        load();

        return () => {
            alive = false;
            unwatch();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Classement Maiasino": mount };
})();
