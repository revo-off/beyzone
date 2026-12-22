// "Boutique": the points won (cards + Maiakart) buy cosmetics:
//   - profile icons made from the cards: shown in the rankings, and in the Start menu
//     instead of the pawn (plus a special icon, see "specials" in cards.json)
//   - banners made from the cards: the background of the row of the player in the rankings
//   - wallpapers (ressources/background): the background of the desktop
//   - Mega Maia-packs
// Prices by rarity are in ressources/cards/cards.json ("price"); a shiny icon or banner
// cannot be bought: owning the shiny card unlocks it. The purchases, the points and the
// worn items are all kept by the database (supabase/cards.sql: shop_buy, shop_equip).
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    const BACKGROUND = "../ressources/background/"; // relative to index.html
    const fmt = (n) => n.toLocaleString("fr-FR");
    const points = (n) => `${fmt(n)} pt${n > 1 ? "s" : ""}`;
    const wallpaperTitle = (name) => name.replace(/^BG\b/, "Fond d'écran");

    const call = async (name, args) => {
        const client = window.BEYZONE_DB;
        if (!client) throw new Error("Supabase n'est pas configuré");
        const { data, error } = await client.rpc(name, args);
        if (error) throw new Error(error.message);
        if (name === "shop_buy") document.dispatchEvent(new CustomEvent("xp:ach-sync")); // (achievements.js: the whole shop bought?)
        return data;
    };
    const REFUSED = {
        "not enough points": "Pas assez de points.",
        "already owned": "Tu l'as déjà.",
        "not owned": "Tu ne l'as pas encore.",
        "not available now": "Cet objet n'est en vente qu'en décembre.",
    };
    const explain = (error) =>
        Object.entries(REFUSED).find(([key]) => error.message.includes(key))?.[1] ||
        "La boutique est indisponible pour le moment.";

    // The worn icon follows the player in the Start menu (see desktop.js), the worn
    // wallpaper is the background of the page
    const announce = (id) =>
        document.dispatchEvent(new CustomEvent("xp:avatar", { detail: { url: id ? cards.thumbById(id) : null } }));
    const wallpaper = (name) => {
        document.body.style.backgroundImage = name
            ? `url("${new URL(`${BACKGROUND}wall/${encodeURIComponent(name)}.webp`, document.baseURI).href}")`
            : "";
    };
    // list: the cards.json (a wallpaper removed from the shop since is not worn any more)
    const wear = (state, list) => {
        announce(state?.icon);
        wallpaper(list?.shop?.wallpapers?.includes(state?.wallpaper) ? state.wallpaper : null);
    };
    const worn = async () => {
        try {
            const list = await cards.load(); // (knows the special icons)
            wear(await call("shop_state"), list);
        } catch {
            wear(null);
        }
    };
    document.addEventListener("xp:session", ({ detail }) => (detail.username ? worn() : wear(null)));
    if (cards.me()) worn();

    function mount(container) {
        let alive = true;
        let list = null;
        let state = null;
        let tab = window.BeyzoneShopTab || "icon"; // "icon", "banner", "wallpaper" or "mega" (the Paquet du jour can open it on "mega")
        window.BeyzoneShopTab = null;
        let pending = null; // "kind:item" waiting for its confirmation
        let pendingTimer = 0;

        const message = h("p", { class: "cg__message", role: "status", hidden: true });
        const scroll = h("div", { class: "cg__scroll" });
        const root = h("div", { class: "cg cg--collection cg--shop" }, message, scroll);
        container.append(root);

        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };

        const apply = async (promise, success) => {
            try {
                state = await promise;
                if (!alive) return;
                say(typeof success === "function" ? success(state) : success);
                wear(state, list);
                draw();
            } catch (error) {
                console.error("[Beyzone] Boutique :", error.message);
                if (alive) say(explain(error));
            }
        };
        const buy = (kind, item) => {
            clearTimeout(pendingTimer);
            pending = null;
            return apply(call("shop_buy", { kind, item }), "C'est à toi !");
        };
        const equip = (kind, item) => apply(call("shop_equip", { kind, item }), item ? "Équipé !" : "Retiré.");

        // Two clicks to buy: the first one asks for the confirmation (it fades after 3 s)
        const confirmable = (key, label, action, missing = 0) => {
            const asking = pending === key;
            const node = button(asking ? "Confirmer ?" : label, () => {
                if (pending === key) return action();
                pending = key;
                clearTimeout(pendingTimer);
                pendingTimer = setTimeout(() => {
                    pending = null;
                    if (alive) draw();
                }, 3000);
                draw();
            }, { class: `shop__buy${asking ? " is-asking" : ""}`, disabled: missing > 0 || null });
            if (missing > 0) node.title = `Il te manque ${points(missing)}`;
            return node;
        };


        // A banner is shown as the row of the ranking of the player (same markup, same style)
        const previewRow = (id) => {
            const me = cards.me() || "Toi";
            return h("div", { class: "cg__player has-banner shop__row", style: cards.bannerStyle(id), "aria-hidden": "true" },
                h("span", { class: "cg__rank" }, "1"),
                cards.avatar(state.icon),
                h("span", { class: "cg__who" },
                    h("span", { class: "cg__line" }, h("span", { class: "cg__name" }, me)),
                    h("progress", { max: 50, value: 20 }),
                    h("small", { class: "cg__sub" }, "20 / 50 cartes · 4 paquets ouverts")),
                h("span", { class: "cg__count" }, `${fmt(state.score)} pts`, h("small", {}, "0 / 3 complètes")));
        };

        // Not unlocked yet: blurred, grey, with a padlock over it
        const shut = (picture, unlocked) =>
            unlocked ? picture : h("span", { class: "shop__shut", title: "Pas encore débloqué" }, picture);

        // ---------- A cosmetic ----------
        // item: { id, title, color, preview (node), have, locked, needCard, price }
        const tile = (kind, item) => {
            const isWorn = state[kind] === item.id;
            let action;
            if (isWorn) action = button("Retirer", () => equip(kind, null));
            else if (item.have) action = button("Équiper", () => equip(kind, item.id), { class: "xp-win-btn--default" });
            else if (item.locked) action = h("small", { class: "shop__hint" }, "Trouve la carte shiny pour la débloquer");
            else if (item.needCard) action = h("small", { class: "shop__hint" }, "Obtiens la carte pour l'acheter");
            else if (item.price != null) {
                action = confirmable(`${kind}:${item.id}`, `Acheter · ${fmt(item.price)}`, () => buy(kind, item.id), item.price - state.balance);
            }
            return h(
                "li",
                { class: `shop__tile shop__tile--${kind}${isWorn ? " is-worn" : ""}`, style: `--rarity:${item.color}` },
                item.preview,
                h("strong", {}, item.title),
                isWorn && h("span", { class: "shop__worn" }, "Équipé"),
                action
            );
        };

        const cardItem = (kind, card) => {
            const have = state[`${kind}s`].includes(card.id) || (card.secret && (state.owned[card.id] || 0) > 0);
            const locked = card.secret && !have; // a shiny not found: it stays secret
            const picture = kind === "icon"
                ? cards.avatar(card.id, "cg__avatar--shop")
                : previewRow(card.id);
            // the icon and the banner of a card are seen (and sold) once the card is owned
            const unlocked = have || (state.owned[card.id] || 0) > 0;
            const preview = shut(picture, unlocked);
            return {
                id: card.id,
                title: locked ? "Shiny ?" : card.title,
                color: card.rarity.color,
                preview,
                have,
                locked,
                needCard: !unlocked,
                price: card.rarity.price ?? null,
            };
        };

        const section = (title, note, color, kind, items) =>
            h("section", { class: "shop__section", style: `--rarity:${color}` },
                h("h3", {}, title, h("small", {}, note)),
                h("ul", { class: `shop__grid shop__grid--${kind}` }, items.map((item) => tile(kind, item))));

        const catalogue = (kind) => {
            // no banner of a GIF card: its picture is one frame of an animation
            const all = [...list.byId.values()].filter((card) => kind !== "banner" || cards.hasBanner(card));
            const sections = [];
            if (kind === "icon") {
                // the special icons, outside of the rarities
                // (a seasonal icon is sold while the Christmas mode is on, and the server sells it in December only;
                // the players who own it still see it)
                const christmas = Boolean(window.BeyzoneXmas?.active());
                const specials = (list.shop?.specials || [])
                    .filter((special) => !special.xmasOnly || christmas || state.icons.includes(special.id))
                    .map((special) => ({
                    id: special.id,
                    title: special.title,
                    color: "#ff7a1a",
                    preview: shut(cards.avatar(special.id, "cg__avatar--shop"), state.icons.includes(special.id)),
                    have: state.icons.includes(special.id),
                    price: special.price,
                }));
                if (specials.length) sections.push(section("Édition spéciale", "icône exclusive", "#ff7a1a", kind, specials));
            }
            for (const rarity of list.rarities) {
                const items = all.filter((card) => card.rarity.id === rarity.id).map((card) => cardItem(kind, card))
                    .filter((item) => !item.locked); // a shiny not found is not shown: nobody must know they exist
                if (!items.length) continue;
                sections.push(section(rarity.label, rarity.price == null ? "débloquée en obtenant la carte" : points(rarity.price),
                    rarity.color, kind, items));
            }
            return sections;
        };

        const wallpapers = () => {
            const items = (list.shop?.wallpapers || []).map((name) => ({
                id: name,
                title: wallpaperTitle(name),
                color: "#2c5fbb",
                preview: h("img", {
                    class: "shop__wall",
                    src: `${BACKGROUND}thumbs/${encodeURIComponent(name)}.webp`,
                    alt: "",
                    draggable: "false",
                    loading: "lazy",
                }),
                have: state.wallpapers.includes(name),
                price: list.shop.wallpaperPrice,
            }));
            return [section("Fonds d'écran", points(list.shop.wallpaperPrice), "#2c5fbb", "wallpaper", items)];
        };

        // The duplicates (the copies beyond the first of each card), sold for a part of their points
        const sellDuplicates = () => {
            const rate = state.sellRate;
            const { copies, value } = state.duplicates;
            return h(
                "section",
                { class: "shop__mega shop__sell" },
                h("div", { class: "shop__mega-text" },
                    h("h3", {}, "Vendre mes doublons"),
                    h("p", {}, `Tu gardes un exemplaire de chaque carte. Chaque doublon est racheté ${Math.round(rate * 100)} % de ses points, selon sa rareté.`),
                    h("p", {}, copies > 0
                        ? `Tu as ${copies} doublon${copies > 1 ? "s" : ""} à vendre.`
                        : "Tu n'as aucun doublon à vendre pour le moment."),
                    // irreversible: two clicks, like a purchase
                    copies > 0
                        ? confirmable("sell", `Vendre ${copies} doublon${copies > 1 ? "s" : ""} · +${fmt(value)} pts`, () => sell())
                        : button("Rien à vendre", () => {}, { class: "shop__buy", disabled: true }))
            );
        };
        const sell = () =>
            apply(call("shop_sell_duplicates"), (done) => `Doublons vendus : +${fmt(done.gained)} pts !`);

        const megaShop = () => {
            return h(
                "section",
                { class: "shop__mega" },
                h("div", { class: "shop__pack", "aria-hidden": "true" },
                    h("strong", {}, "Méga Maia-pack"), h("small", {}, "1 carte")),
                h("div", { class: "shop__mega-text" },
                    h("h3", {}, "Méga Maia-pack doré"),
                    h("p", {}, "Une carte au tirage."),
                    h("p", {}, state.mega.available > 0
                        ? `Tu en as ${state.mega.available} à ouvrir (dans « Paquet du jour »).`
                        : "Il s'ouvre dans « Paquet du jour »."),
                    // always paid, even for the dev
                    confirmable("mega", `Acheter · ${fmt(state.megaPrice)}`, () => buy("mega"), state.megaPrice - state.balance))
            );
        };

        // ---------- The page ----------
        const TABS = [["icon", "Icônes"], ["banner", "Bannières"], ["wallpaper", "Fonds d'écran"], ["mega", "Méga packs"]];
        const INTRO = {
            icon: "L'icône remplace le pion du menu Démarrer et s'affiche dans les classements.",
            banner: "La bannière devient le fond de ta ligne dans les classements.",
            wallpaper: "Le fond d'écran remplace celui du bureau.",
            mega: "Un Méga Maia-pack en plus de ceux que tu gagnes avec ton score, et la vente de tes doublons.",
        };
        const draw = () => {
            const top = scroll.scrollTop;
            scroll.replaceChildren(
                h("div", { class: "cg__head cg__head--sticky" },
                    h("h2", {}, "Boutique"),
                    h("span", { class: "cg__count shop__total", title: "Points à dépenser" },
                        points(state.balance),
                        h("small", {}, `${fmt(state.score)} Maiapacks · ${fmt(state.kart)} Maiakart · ${fmt(state.squive)} Maia-squive · ${fmt(state.ach || 0)} Achievements`),
                        h("small", { class: "shop__spent" }, `${fmt(state.spent)} dépensés`))),
                h("div", { class: "shop__tabs", role: "tablist" },
                    TABS.map(([id, label]) =>
                        h("button", {
                            type: "button",
                            role: "tab",
                            "aria-selected": String(tab === id),
                            class: `shop__tab${tab === id ? " is-on" : ""}`,
                            onclick: () => {
                                tab = id;
                                pending = null;
                                say();
                                draw();
                                scroll.scrollTop = 0;
                            },
                        }, label))),
                h("p", { class: "shop__intro" }, INTRO[tab]),
                ...(tab === "mega" ? [megaShop(), sellDuplicates()] : tab === "wallpaper" ? wallpapers() : catalogue(tab))
            );
            scroll.scrollTop = top;
        };

        const load = async () => {
            say("Chargement…");
            try {
                [list, state] = await Promise.all([cards.load(), call("shop_state")]);
            } catch (error) {
                console.error("[Beyzone] Boutique :", error.message);
                if (alive) say("La boutique est indisponible pour le moment.");
                return;
            }
            if (!alive) return;
            say();
            draw();
        };

        const unwatch = cards.watch(() => state && draw());
        const unwatchXmas = window.BeyzoneXmas?.onChange(() => state && draw()); // (the Christmas mode is switched: the seasonal icon comes or goes)
        load();

        return () => {
            alive = false;
            clearTimeout(pendingTimer);
            unwatch();
            unwatchXmas?.();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Boutique: mount };
})();
