// "Classement Maia-squive": players ranked by their best score (the rows x the multiplier), open
// to everyone. Reads squive_ranking() (see supabase/jeux/squive.sql). Same look as the Collection
// page (css/cards.css): the icon and the banner worn from the shop are shown.
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

    function mount(container) {
        let alive = true;
        let players = null;
        let donName = null; // the Don Maia (box at the top)

        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const scroll = h("div", { class: "cg__scroll" });
        const donHost = h("div", { class: "cg__don-host" }); // (the Don Maia box: outside of the list, so it never scrolls away)
        const root = h("div", { class: "cg cg--collection" }, message, donHost, scroll);
        container.append(root);

        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };

        const draw = () => {
            // the same score shares the rank
            const ranks = window.BeyzoneRank.ranks(players, (a, b) => a.best_score === b.best_score);
            const rowOf = (player, rank) => {
                const mine = player.username === cards.me();
                return h(
                    "li",
                    {},
                    h(
                        "div",
                        {
                            class: `cg__player${mine ? " is-me" : ""}${player.banner ? " has-banner" : ""} ${window.BeyzoneRank.tier(rank)}`.trim(),
                            style: cards.bannerStyle(player.banner),
                        },
                        h("span", { class: "cg__rank" }, String(rank)),
                        window.BeyzoneProfile.avatar(player.icon, player.username),
                        h("span", { class: "cg__who" },
                            h("span", { class: "cg__line" },
                                h("span", { class: "cg__name" }, player.username, mine && h("small", {}, " (toi)")),
                                window.BeyzoneAch?.medals(player.username)), // (the medals chosen: achievements.js)
                            h("small", { class: "cg__sub" },
                                `${plural(player.best_hops, "rangée")} · ${plural(player.games, "partie")}`)),
                        h("span", { class: "cg__count cg__time" }, `${player.best_score.toLocaleString("fr-FR")} pts`)
                    )
                );
            };
            const rows = players.map((player, i) => rowOf(player, ranks[i]));
            donHost.replaceChildren(window.BeyzoneRank.box(donName, players, ranks, rowOf));
            scroll.replaceChildren(
                h("div", { class: "cg__head" }, h("h2", {}, "Classement Maia-squive"), button("Actualiser", () => load())),
                h("ol", { class: "cg__players" }, rows)
            );
            say(players.length ? "" : "Aucune partie pour le moment.");
        };

        const load = async () => {
            say("Chargement…");
            const client = window.BEYZONE_DB;
            // (the list of the cards knows the special icons worn by the players)
            const [{ data, error }] = await Promise.all([
                client ? client.rpc("squive_ranking") : { error: { message: "Supabase n'est pas configuré" } },
                cards.load().catch(() => null),
                window.BeyzoneAch?.loadMedals(),
                window.BeyzoneRank.don().then((name) => (donName = name)),
            ]);
            if (!alive) return;
            if (error) {
                console.error("[Beyzone] Classement Maia-squive illisible :", error.message);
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

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Classement Maia-squive": mount };
})();
