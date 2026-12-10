// "Classement Maiakart": players ranked by their best score (then by the time of
// that race), open to everyone. Reads kart_ranking() (see supabase/kart.sql).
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
                // same score and same time share the rank
                const previous = players[i - 1];
                if (!previous || previous.best_score !== player.best_score || previous.best_score_time !== player.best_score_time) {
                    rank = i + 1;
                }
                const mine = player.username === cards.me();
                return h(
                    "li",
                    {},
                    h(
                        "div",
                        { class: `cg__player${mine ? " is-me" : ""}` },
                        h("span", { class: "cg__rank" }, String(rank)),
                        h("span", { class: "cg__who" },
                            h("span", { class: "cg__line" },
                                h("span", { class: "cg__name" }, player.username, mine && h("small", {}, " (toi)")),
                                // a race finished without touching any vehicle
                                player.perfects > 0 && h("span", { class: "cg__perfect", title: plural(player.perfects, "course parfaite") }, "Perfect !")),
                            h("small", { class: "cg__sub" },
                                player.best_time != null ? `Meilleure arrivée ${clock(player.best_time)}` : "Pas encore d'arrivée",
                                ` · ${plural(player.races, "course")}`,
                                player.finishes > 0 && ` · ${plural(player.finishes, "arrivée")}`)),
                        h("span", { class: "cg__count" },
                            `${player.best_score.toLocaleString("fr-FR")} pts`,
                            h("small", {}, `en ${clock(player.best_score_time)}`),
                            player.best_score_hits > 0 && h("small", {}, plural(player.best_score_hits, "choc")))
                    )
                );
            });
            scroll.replaceChildren(
                h("div", { class: "cg__head" }, h("h2", {}, "Classement Maiakart"), button("Actualiser", () => load())),
                h("ol", { class: "cg__players" }, rows)
            );
            say(players.length ? "" : "Aucune course pour le moment.");
        };

        const load = async () => {
            say("Chargement…");
            const client = window.BEYZONE_DB;
            const { data, error } = client
                ? await client.rpc("kart_ranking")
                : { error: { message: "Supabase n'est pas configuré" } };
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
