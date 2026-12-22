// What the rankings share: the shared ranks, the gold / silver / bronze of the first three, and the "Don Maia"
// box fixed at the top of each ranking (the account chosen by supabase/don-maia.sql). Styles in css/rank.css.
// Use: BeyzoneRank.don()                       -> the username of the Don Maia (or null)
//      BeyzoneRank.ranks(players, same)        -> the rank of each player (the same score shares the rank)
//      BeyzoneRank.tier(rank)                  -> "is-gold" | "is-silver" | "is-bronze" | ""
//      BeyzoneRank.box(name, players, ranks, rowOf) -> the box (an empty fragment: no Don Maia, or not in this ranking)
(() => {
    "use strict";

    const { h } = window.BeyzoneCards;

    const don = async () => {
        const client = window.BEYZONE_DB;
        if (!client) return null;
        const { data, error } = await client.rpc("don_maia");
        if (error) {
            console.warn("[Beyzone] Don Maia illisible :", error.message); // (the rankings work without it)
            return null;
        }
        return data || null;
    };

    const ranks = (players, same) => {
        let rank = 0;
        return players.map((player, i) => {
            if (i === 0 || !same(players[i - 1], player)) rank = i + 1;
            return rank;
        });
    };

    const tier = (rank) => (rank === 1 ? "is-gold" : rank === 2 ? "is-silver" : rank === 3 ? "is-bronze" : "");

    // The box stays in view while the list scrolls (sticky), with its real rank and score
    const box = (name, players, ranksList, rowOf) => {
        const i = name ? players.findIndex((player) => player.username.toLowerCase() === name.toLowerCase()) : -1;
        if (i < 0) return document.createDocumentFragment(); // (nothing to show)
        return h(
            "section",
            { class: "cg__don", "aria-label": "Don Maia" },
            h("h3", { class: "cg__don-title" }, h("span", { "aria-hidden": "true" }, "♛"), " Don Maia ", h("span", { "aria-hidden": "true" }, "♛")),
            h("ol", { class: "cg__players" }, rowOf(players[i], ranksList[i]))
        );
    };

    window.BeyzoneRank = { don, ranks, tier, box };
})();
