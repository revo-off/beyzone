// "Collection" page: players ranked by score (with their completion and the number
// of packs opened), then, for one player, the cards of each collection.
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    function mount(container) {
        let alive = true;
        let list = null;
        let players = null;
        let opened = null; // username shown in detail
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
        // Secret cards (shiny) are not counted: they only show once found
        const regular = (collection) => collection.cards.filter((card) => !card.secret);
        const total = () => list.collections.reduce((sum, collection) => sum + regular(collection).length, 0);
        const SECRET = "shiny";
        const available = () => list.collections.filter((collection) => regular(collection).length);
        const progress = (found, max) => h("progress", { max, value: found, "aria-label": `${found} sur ${max}` });

        // The ranking: first the collection (the different cards owned, the shiny ones counted), then the
        // points. The same collection and the same points share the rank.
        const owned = (player) => player.found + player.secrets;
        const sameScore = (a, b) => owned(a) === owned(b) && a.score === b.score && a.complete === b.complete;
        const points = (score) => `${score.toLocaleString("fr-FR")} pt${score > 1 ? "s" : ""}`;
        const packsText = (n) => `${n} paquet${n > 1 ? "s" : ""} ouvert${n > 1 ? "s" : ""}`;
        const openedText = (n) => `${n} carte${n > 1 ? "s" : ""} ouverte${n > 1 ? "s" : ""}`; // copies included
        const megasText = (n) => `${n} Méga pack${n > 1 ? "s" : ""}`;
        const shinyText = (n) => `${n} shiny`; // (the number of secret cards found)

        // ---------- Ranking ----------
        let rankingScroll = 0;
        const ranking = () => {
            opened = null;
            const ranks = window.BeyzoneRank.ranks(players, (a, b) => sameScore(a, b));
            const rowOf = (player, rank) => {
                const mine = player.username === cards.me();
                return h("li", {}, h(
                    "button",
                    {
                        type: "button",
                        class: `cg__player${mine ? " is-me" : ""}${player.banner ? " has-banner" : ""} ${window.BeyzoneRank.tier(rank)}`.trim(),
                        style: cards.bannerStyle(player.banner),
                        onclick: () => {
                            rankingScroll = scroll.scrollTop;
                            detail(player);
                        },
                    },
                    h("span", { class: "cg__rank" }, String(rank)),
                    window.BeyzoneProfile.avatar(player.icon, player.username),
                    h("span", { class: "cg__who" },
                        h("span", { class: "cg__line" },
                            h("span", { class: "cg__name" }, player.username, mine && h("small", {}, " (toi)")),
                            window.BeyzoneAch?.medals(player.username), // (the medals chosen: achievements.js)
                            // secret cards found: cyan sticker, like the "Perfect !" of Maiakart
                            player.secrets > 0 && h("span", { class: "cg__perfect cg__perfect--secret" }, shinyText(player.secrets))),
                        progress(player.found, total()),
                        h("small", { class: "cg__sub" },
                            `${player.found} / ${total()} cartes${player.secrets ? ` + ${player.secrets} shiny` : ""}`, // (the shiny ones count in the rank: shown beside the number)
                            ` · ${openedText(player.opened)}`,
                            ` · ${packsText(player.packs)}`,
                            ` · ${megasText(player.megas)}`)),
                    h("span", { class: "cg__count", title: "Score" },
                        points(player.score),
                        h("small", {}, `${player.complete} / ${available().length} complètes`))
                ));
            };
            const rows = players.map((player, i) => rowOf(player, ranks[i]));
            donHost.replaceChildren(window.BeyzoneRank.box(donName, players, ranks, rowOf));
            scroll.replaceChildren(
                h("div", { class: "cg__head" }, h("h2", {}, "Classement des joueurs"), button("Actualiser", () => load())),
                h("ol", { class: "cg__players" }, rows)
            );
            scroll.scrollTop = rankingScroll;
            say(players.length ? "" : "Aucun joueur pour le moment.");
        };

        // ---------- One player ----------
        const detail = (player) => {
            opened = player.username;
            donHost.replaceChildren(); // (the box belongs to the ranking)
            // a shiny card of another player is seen only by those who have it too:
            // the others get it censored, and cannot open it
            const viewer = players.find((p) => p.username === cards.me());
            const censored = (card) => card.secret && player !== viewer && !(viewer?.cards[card.id] > 0);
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
                // finished, but some secret cards are still to be found (no number: it stays a secret)
                const secretsLeft = collection.cards.some((card) => card.secret && !own(card));
                const finished = regular(collection).length > 0 && found === regular(collection).length;
                return h(
                    "details",
                    { class: "cg__collection" },
                    h("summary", {},
                        h("span", { class: "cg__title" }, `Collection ${collection.name}`,
                            finished && secretsLeft &&
                                h("span", { class: "cg__secret" }, "★ Il reste des cartes secrètes à trouver !"),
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
                                h("strong", {}, card.title),
                                h("small", {}, `${card.rarity.label} · manquante`)
                            );
                        }
                        if (censored(card)) {
                            return h(
                                "div",
                                {
                                    class: "cg__owned cg__censored",
                                    role: "img",
                                    "aria-label": "Carte shiny censurée : tu ne l'as pas encore",
                                    title: "Censuré : trouve cette carte pour la voir",
                                },
                                cards.element(card),
                                h("span", { class: "cg__censor" }, "Censuré")
                            );
                        }
                        const owned = h(
                            "button",
                            {
                                type: "button",
                                class: "cg__owned",
                                "aria-label": `${card.title}, ${card.rarity.label}, ${count} exemplaire(s)`,
                                onclick: () => cards.view(root, card, `Possédée ${count} fois`, null, statsOf(player, viewer, card)),
                            },
                            cards.element(card, { stats: statsOf(player, viewer, card) }),
                            count > 1 && h("span", { class: "cg__copies" }, `×${count}`)
                        );
                        cards.hoverSound(owned, card);
                        return owned;
                    }))
                );
            });
            scroll.replaceChildren(
                h("div", { class: "cg__head cg__head--sticky" },
                    h("div", { class: "cg__head-left" },
                        button("← Retour", ranking),
                        cards.avatar(player.icon, "cg__avatar--head"),
                        h("h2", {}, player.username)),
                    h("span", { class: "cg__count" },
                        points(player.score),
                        h("small", {}, `${player.complete} / ${available().length} complètes`),
                        h("small", {}, openedText(player.opened)),
                        h("small", {}, packsText(player.packs)),
                        h("small", {}, megasText(player.megas)))),
                ...sections.filter(Boolean)
            );
            scroll.scrollTop = 0;
        };

        let allStats = {}; // { username: { card: { hp, atk, kind } } }
        const statsOf = (player, viewer, card) => (player === viewer ? true : allStats[player.username]?.[card.id] ?? null);
        const load = async () => {
            say("Chargement…");
            let rows;
            try {
                const client = window.BEYZONE_DB;
                if (!client) throw new Error("Supabase n'est pas configuré");
                const [config, response, statsResponse] = await Promise.all([cards.load(), client.rpc("collections"), client.rpc("all_card_stats"), window.BeyzoneAch?.loadMedals(), window.BeyzoneRank.don().then((name) => (donName = name))]);
                if (response.error) throw new Error(response.error.message);
                list = config;
                allStats = statsResponse?.data ?? {}; // (without the statistics, the cards just show none)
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
                        score: row.score || 0,
                        packs: row.packs || 0,
                        megas: row.megas || 0,
                        // every card opened, the copies included (cards removed from the list since are not counted)
                        // (the duplicates sold are cards opened too)
                        opened: Object.entries(row.cards).reduce((sum, [id, n]) => sum + (list.byId.has(id) ? n : 0), 0) + (row.sold || 0),
                        found: list.collections.reduce((sum, c) => sum + regular(c).filter(owned).length, 0),
                        secrets: [...list.byId.values()].filter((card) => card.secret && owned(card)).length,
                        complete: available().filter((c) => regular(c).every(owned)).length,
                    };
                })
                .sort((a, b) => owned(b) - owned(a) || b.score - a.score || b.complete - a.complete
                    || a.username.localeCompare(b.username));
            ranking();
        };

        const unwatch = cards.watch(() => players && !opened && ranking());
        load();

        return () => {
            alive = false;
            unwatch();
            cards.stopRare();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Collection: mount };
})();
