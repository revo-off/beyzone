// "Collection" page: players ranked by number of different cards found, then,
// for one player, the found and missing cards of each collection.
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    function mount(container) {
        let alive = true;
        let list = null;
        let players = null;
        let opened = null; // username shown in detail

        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const scroll = h("div", { class: "cg__scroll" });
        const root = h("div", { class: "cg cg--collection" }, message, scroll);
        container.append(root);

        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };
        const total = () => list.byId.size;
        const progress = (found, max) => h("progress", { max, value: found, "aria-label": `${found} sur ${max}` });

        // ---------- Ranking ----------
        let rankingScroll = 0;
        const ranking = () => {
            opened = null;
            let rank = 0;
            const rows = players.map((player, i) => {
                if (i === 0 || player.found !== players[i - 1].found) rank = i + 1;
                const mine = player.username === cards.me();
                return h("li", {}, h(
                    "button",
                    {
                        type: "button",
                        class: `cg__player${mine ? " is-me" : ""}`,
                        onclick: () => {
                            rankingScroll = scroll.scrollTop;
                            detail(player);
                        },
                    },
                    h("span", { class: "cg__rank" }, String(rank)),
                    h("span", { class: "cg__who" },
                        h("span", { class: "cg__name" }, player.username, mine && h("small", {}, " (toi)")),
                        progress(player.found, total())),
                    h("span", { class: "cg__count" }, `${player.found} / ${total()}`)
                ));
            });
            scroll.replaceChildren(
                h("div", { class: "cg__head" }, h("h2", {}, "Collections des joueurs"), button("Actualiser", () => load())),
                h("ol", { class: "cg__players" }, rows)
            );
            scroll.scrollTop = rankingScroll;
            say(players.length ? "" : "Aucun joueur pour le moment.");
        };

        // ---------- One player ----------
        const detail = (player) => {
            opened = player.username;
            const sections = list.collections.map((collection) => {
                const found = collection.cards.filter((card) => player.cards[card.id]).length;
                return h(
                    "section",
                    {},
                    h("h3", {}, `Collection ${collection.name}`, h("span", {}, `${found} / ${collection.cards.length}`)),
                    h("div", { class: "cg__grid" }, collection.cards.map((card) => {
                        const count = player.cards[card.id] || 0;
                        if (!count) {
                            return h(
                                "div",
                                { class: "cg__missing", style: `--rarity:${card.rarity.color}` },
                                h("span", { "aria-hidden": "true" }, "?"),
                                h("strong", {}, card.id),
                                h("small", {}, `${card.rarity.label} · manquante`)
                            );
                        }
                        return h(
                            "button",
                            {
                                type: "button",
                                class: "cg__owned",
                                "aria-label": `${card.id}, ${card.rarity.label}, ${count} exemplaire(s)`,
                                onclick: () => cards.view(root, card, `Possédée ${count} fois`),
                            },
                            cards.element(card),
                            count > 1 && h("span", { class: "cg__copies" }, `×${count}`)
                        );
                    }))
                );
            });
            scroll.replaceChildren(
                h("div", { class: "cg__head cg__head--sticky" },
                    button("← Retour", ranking),
                    h("h2", {}, player.username),
                    h("span", { class: "cg__count" }, `${player.found} / ${total()}`)),
                ...sections
            );
            scroll.scrollTop = 0;
        };

        const load = async () => {
            say("Chargement…");
            let rows;
            try {
                const client = window.BEYZONE_DB;
                if (!client) throw new Error("Supabase n'est pas configuré");
                const [config, response] = await Promise.all([cards.load(), client.rpc("collections")]);
                if (response.error) throw new Error(response.error.message);
                list = config;
                rows = response.data;
            } catch (error) {
                console.error("[Beyzone] Collections illisibles :", error.message);
                if (alive) say("Impossible de charger les collections. Réessaie plus tard.");
                return;
            }
            if (!alive) return;
            say();
            players = rows
                .map((row) => ({
                    ...row,
                    // cards removed from the list since are not counted
                    found: Object.keys(row.cards).filter((id) => list.byId.has(id)).length,
                }))
                .sort((a, b) => b.found - a.found || a.username.localeCompare(b.username));
            ranking();
        };

        const unwatch = cards.watch(() => players && !opened && ranking());
        load();

        return () => {
            alive = false;
            unwatch();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Collection: mount };
})();
