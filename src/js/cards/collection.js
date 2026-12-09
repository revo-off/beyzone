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
        // Secret cards (shiny) are not counted: they only show once found
        const regular = (collection) => collection.cards.filter((card) => !card.secret);
        const total = () => list.collections.reduce((sum, collection) => sum + regular(collection).length, 0);
        const SECRET = "shiny";
        const available = () => list.collections.filter((collection) => regular(collection).length);
        const progress = (found, max) => h("progress", { max, value: found, "aria-label": `${found} sur ${max}` });

        const sameScore = (a, b) => a.complete === b.complete && a.found === b.found && a.secrets === b.secrets;

        // ---------- Ranking ----------
        let rankingScroll = 0;
        const ranking = () => {
            opened = null;
            let rank = 0;
            const rows = players.map((player, i) => {
                if (i === 0 || !sameScore(player, players[i - 1])) rank = i + 1;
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
                        progress(player.found, total()),
                        h("small", { class: "cg__sub" },
                            `${player.found} / ${total()} cartes`,
                            player.secrets > 0 && ` · ${player.secrets} secrète${player.secrets > 1 ? "s" : ""}`)),
                    h("span", { class: "cg__count", title: "Collections complètes" },
                        `${player.complete} / ${available().length}`,
                        h("small", {}, "complètes"))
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
                const own = (card) => player.cards[card.id];
                const found = regular(collection).filter(own).length;
                const secrets = collection.cards.filter((card) => card.secret && own(card)).length;
                // no slot for a secret card that is not found yet
                const shown = collection.cards.filter((card) => !card.secret || own(card));
                if (!shown.length) return null;
                // found / total of each rarity (secret ones: only the number found)
                const chips = list.rarities.map((rarity) => {
                    const all = collection.cards.filter((card) => card.rarity.id === rarity.id);
                    const mine = all.filter(own).length;
                    if (rarity.id === SECRET ? !mine : !all.length) return null;
                    return h("li", { class: mine === all.length && !rarity.secret ? "is-full" : "", style: `--rarity:${rarity.color}` },
                        rarity.label, h("b", {}, rarity.id === SECRET ? String(mine) : `${mine}/${all.length}`));
                });
                return h(
                    "details",
                    { class: "cg__collection" },
                    h("summary", {},
                        h("span", { class: "cg__title" }, `Collection ${collection.name}`,
                            h("span", {}, `${found} / ${regular(collection).length}`)),
                        progress(found, regular(collection).length),
                        h("ul", { class: "cg__chips" }, chips)),
                    h("div", { class: "cg__grid" }, shown.map((card) => {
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
                    h("span", { class: "cg__count" },
                        `${player.complete} / ${available().length}`, h("small", {}, "complètes"))),
                ...sections.filter(Boolean)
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
                .map((row) => {
                    const owned = (card) => row.cards[card.id] > 0; // cards removed from the list since are not counted
                    return {
                        ...row,
                        found: list.collections.reduce((sum, c) => sum + regular(c).filter(owned).length, 0),
                        secrets: [...list.byId.values()].filter((card) => card.secret && owned(card)).length,
                        complete: available().filter((c) => regular(c).every(owned)).length,
                    };
                })
                .sort((a, b) => b.complete - a.complete || b.found - a.found || b.secrets - a.secrets
                    || a.username.localeCompare(b.username));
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
