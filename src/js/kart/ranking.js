// "Classement Maiakart": players ranked by the best time of a finished race (then by
// their best score), open to everyone. Reads kart_ranking() (see supabase/jeux/kart.sql).
// Same look as the Collection page (css/cards.css).
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    const clock = (ms) => {
        const t = new Date(ms);
        return `${t.getUTCMinutes()}'${String(t.getUTCSeconds()).padStart(2, "0")}"${String(t.getUTCMilliseconds()).padStart(3, "0")}`;
    };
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
            // the same time shares the rank; no time yet, no rank
            const ranks = window.BeyzoneRank.ranks(players, (a, b) => a.best_time === b.best_time);
            const rowOf = (player, rank) => {
                const finished = player.best_time != null;
                const mine = player.username === cards.me();
                return h(
                    "li",
                    {},
                    h(
                        "div",
                        {
                            class: `cg__player${mine ? " is-me" : ""}${player.banner ? " has-banner" : ""} ${finished ? window.BeyzoneRank.tier(rank) : ""}`.trim(),
                            style: cards.bannerStyle(player.banner),
                        },
                        h("span", { class: "cg__rank" }, finished ? String(rank) : "–"),
                        window.BeyzoneProfile.avatar(player.icon, player.username),
                        h("span", { class: "cg__who" },
                            h("span", { class: "cg__line" },
                                h("span", { class: "cg__name" }, player.username, mine && h("small", {}, " (toi)")),
                                window.BeyzoneAch?.medals(player.username), // (the medals chosen: achievements.js)
                                // a race finished without touching any vehicle
                                player.perfects > 0 && h("span", { class: "cg__perfect", title: plural(player.perfects, "course parfaite") }, "Perfect !")),
                            h("small", { class: "cg__sub" },
                                plural(player.races, "course"),
                                player.finishes > 0 && ` · ${plural(player.finishes, "arrivée")}`,
                                ` · record ${player.best_score.toLocaleString("fr-FR")} pts`)),
                        // the time first: it is what the ranking is made on
                        finished
                            ? h("span", { class: "cg__count cg__time" },
                                clock(player.best_time),
                                player.best_time_score != null && h("small", {}, `${player.best_time_score.toLocaleString("fr-FR")} pts`),
                                player.best_time_hits > 0 && h("small", {}, plural(player.best_time_hits, "choc")))
                            : h("span", { class: "cg__count cg__time is-none" }, "Pas d'arrivée")
                    )
                );
            };
            const rows = players.map((player, i) => rowOf(player, ranks[i]));
            donHost.replaceChildren(window.BeyzoneRank.box(donName, players, ranks, rowOf));
            scroll.replaceChildren(
                h("div", { class: "cg__head" }, h("h2", {}, "Classement Maiakart"), button("Actualiser", () => load())),
                h("ol", { class: "cg__players" }, rows)
            );
            say(players.length ? "" : "Aucune course pour le moment.");
        };

        const load = async () => {
            say("Chargement…");
            const client = window.BEYZONE_DB;
            // (the list of the cards knows the special icons worn by the players)
            const [{ data, error }] = await Promise.all([
                client ? client.rpc("kart_ranking") : { error: { message: "Supabase n'est pas configuré" } },
                cards.load().catch(() => null),
                window.BeyzoneAch?.loadMedals(),
                window.BeyzoneRank.don().then((name) => (donName = name)),
            ]);
            if (!alive) return;
            if (error) {
                console.error("[Beyzone] Classement Maiakart illisible :", error.message);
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

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Classement Maiakart": mount };
})();
