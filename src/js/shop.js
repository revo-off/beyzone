// "Boutique": the points won (cards + Maiakart) buy cosmetics made from the cards:
//   - profile icons: shown in the rankings, and in the Start menu instead of the pawn
//   - banners: the background of the row of the player in the rankings
//   - Mega Maia-packs
// Prices by rarity are in ressources/cards/cards.json ("price"); a shiny icon or banner
// cannot be bought: owning the shiny card unlocks it. The purchases, the points and the
// worn items are all kept by the database (supabase/cards.sql: shop_buy, shop_equip).
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h, button } = cards;

    const fmt = (n) => n.toLocaleString("fr-FR");
    const points = (n) => `${fmt(n)} pt${n > 1 ? "s" : ""}`;

    const call = async (name, args) => {
        const client = window.BEYZONE_DB;
        if (!client) throw new Error("Supabase n'est pas configuré");
        const { data, error } = await client.rpc(name, args);
        if (error) throw new Error(error.message);
        return data;
    };
    const REFUSED = {
        "not enough points": "Pas assez de points.",
        "already owned": "Tu l'as déjà.",
        "not owned": "Tu ne l'as pas encore.",
    };
    const explain = (error) =>
        Object.entries(REFUSED).find(([key]) => error.message.includes(key))?.[1] ||
        "La boutique est indisponible pour le moment.";

    // The worn icon follows the player in the Start menu (see desktop.js)
    const announce = (id) =>
        document.dispatchEvent(new CustomEvent("xp:avatar", { detail: { url: id ? cards.thumbById(id) : null } }));
    const wornIcon = async () => {
        try {
            announce((await call("shop_state")).icon);
        } catch {
            announce(null);
        }
    };
    document.addEventListener("xp:session", ({ detail }) => (detail.username ? wornIcon() : announce(null)));
    if (cards.me()) wornIcon();

    function mount(container) {
        let alive = true;
        let list = null;
        let state = null;
        let tab = "icon"; // "icon", "banner" or "mega"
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

        // ---------- What a player has ----------
        const owns = (kind, card) =>
            state[`${kind}s`].includes(card.id) || (card.secret && (state.owned[card.id] || 0) > 0);
        const price = (card) => card.rarity.price;

        const apply = async (promise, success) => {
            try {
                state = await promise;
                if (!alive) return;
                say(success);
                announce(state.icon);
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
        const confirmable = (key, label, action, disabled = false) => {
            const asking = pending === key;
            return button(asking ? "Confirmer ?" : label, () => {
                if (pending === key) return action();
                pending = key;
                clearTimeout(pendingTimer);
                pendingTimer = setTimeout(() => {
                    pending = null;
                    if (alive) draw();
                }, 3000);
                draw();
            }, { class: `shop__buy${asking ? " is-asking" : ""}`, disabled: disabled || null });
        };

        // ---------- A cosmetic ----------
        const tile = (kind, card) => {
            const have = owns(kind, card);
            const worn = state[kind] === card.id;
            const locked = card.secret && !have; // a shiny not found: it stays secret
            const preview = locked
                ? h("span", { class: "shop__locked", "aria-hidden": "true" }, "?")
                : kind === "icon"
                    ? cards.avatar(card.id, "cg__avatar--shop")
                    : h("span", { class: "shop__banner", style: cards.bannerStyle(card.id), "aria-hidden": "true" });
            const cost = price(card);
            let action;
            if (worn) action = button("Retirer", () => equip(kind, null));
            else if (have) action = button("Équiper", () => equip(kind, card.id), { class: "xp-win-btn--default" });
            else if (locked) action = h("small", { class: "shop__hint" }, "Trouve la carte shiny pour la débloquer");
            else if (cost != null) {
                const missing = cost - state.balance;
                action = confirmable(`${kind}:${card.id}`, `Acheter · ${fmt(cost)}`, () => buy(kind, card.id), missing > 0);
                if (missing > 0) action.title = `Il te manque ${points(missing)}`;
            }
            return h(
                "li",
                { class: `shop__tile shop__tile--${kind}${worn ? " is-worn" : ""}`, style: `--rarity:${card.rarity.color}` },
                preview,
                h("strong", {}, locked ? "Shiny ?" : card.title),
                worn && h("span", { class: "shop__worn" }, "Équipé"),
                action
            );
        };

        const catalogue = (kind) => {
            const all = [...list.byId.values()];
            return list.rarities.map((rarity) => {
                const items = all.filter((card) => card.rarity.id === rarity.id);
                if (!items.length) return null;
                return h(
                    "section",
                    { class: "shop__section", style: `--rarity:${rarity.color}` },
                    h("h3", {}, rarity.label,
                        h("small", {}, rarity.price == null ? "débloquée en obtenant la carte" : points(rarity.price))),
                    h("ul", { class: `shop__grid shop__grid--${kind}` }, items.map((card) => tile(kind, card)))
                );
            });
        };

        const megaShop = () => {
            const rates = Object.entries(list.mega.rates)
                .map(([id, rate]) => `${rate} % ${list.rarities.find((r) => r.id === id)?.label.toLowerCase() || id}`)
                .join(", ");
            const missing = state.megaPrice - state.balance;
            const buyMega = confirmable("mega", `Acheter · ${fmt(state.megaPrice)}`, () => buy("mega"), missing > 0);
            if (missing > 0) buyMega.title = `Il te manque ${points(missing)}`;
            return h(
                "section",
                { class: "shop__mega" },
                h("div", { class: "shop__pack", "aria-hidden": "true" },
                    h("strong", {}, "Méga Maia-pack"), h("small", {}, "1 carte")),
                h("div", { class: "shop__mega-text" },
                    h("h3", {}, "Méga Maia-pack doré"),
                    h("p", {}, `Une carte au tirage : ${rates}.`),
                    h("p", {}, state.mega.available > 0
                        ? `Tu en as ${state.mega.available} à ouvrir (dans « Paquet du jour »).`
                        : "Il s'ouvre dans « Paquet du jour »."),
                    buyMega)
            );
        };

        // ---------- The page ----------
        const draw = () => {
            const tabs = [["icon", "Icônes"], ["banner", "Bannières"], ["mega", "Méga packs"]];
            const top = scroll.scrollTop;
            scroll.replaceChildren(
                h("div", { class: "cg__head cg__head--sticky" },
                    h("h2", {}, "Boutique"),
                    h("span", { class: "cg__count", title: "Points à dépenser" },
                        points(state.balance),
                        h("small", {}, `${fmt(state.score)} cartes · ${fmt(state.kart)} Maiakart · ${fmt(state.spent)} dépensés`))),
                h("div", { class: "shop__tabs", role: "tablist" },
                    tabs.map(([id, label]) =>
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
                h("p", { class: "shop__intro" },
                    tab === "icon" ? "L'icône remplace le pion du menu Démarrer et s'affiche dans les classements."
                        : tab === "banner" ? "La bannière devient le fond de ta ligne dans les classements."
                            : "Un Méga Maia-pack en plus de ceux que tu gagnes avec ton score."),
                ...(tab === "mega" ? [megaShop()] : catalogue(tab).filter(Boolean))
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
        load();

        return () => {
            alive = false;
            clearTimeout(pendingTimer);
            unwatch();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Boutique: mount };
})();
