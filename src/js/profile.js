// The profile of a player: a window (modal) opened by a click, or a tap, on his profile picture in the
// rankings. It shows the picture and the name, the day the account was created, the collections (score,
// cards found, complete collections, packs), the stats of Maiakart and Maia-squive, and the medals he
// obtained: their name and the day, never how to win them (the way is only told to their owner, in the
// "Achievements" app). Read from player_profile() (see supabase/profile.sql), open to everyone.
// Use: BeyzoneProfile.avatar(icon, username)  the picture, ready to be clicked
//      BeyzoneProfile.open(username)
// Styles in css/profile.css. Mobile first: the window fills the width of a phone.
(() => {
    "use strict";

    const cards = window.BeyzoneCards;
    const { h } = cards;

    const fmt = (n) => (n ?? 0).toLocaleString("fr-FR");
    const plural = (n, word) => `${fmt(n)} ${word}${n > 1 ? "s" : ""}`;
    const dayText = (day) => (day ? day.split("-").reverse().join("/") : "");
    const clock = (ms) => {
        const t = new Date(ms);
        return `${t.getUTCMinutes()}'${String(t.getUTCSeconds()).padStart(2, "0")}"${String(t.getUTCMilliseconds()).padStart(3, "0")}`;
    };

    let dialog = null;
    let token = 0; // a window opened later cancels the answer of an earlier one

    const close = () => {
        token++;
        dialog?.close();
    };
    const ensure = () => {
        if (dialog) return dialog;
        dialog = h("dialog", { class: "pf", "aria-label": "Profil du joueur" });
        // a click on the dark background closes it
        dialog.addEventListener("click", (event) => event.target === dialog && close());
        dialog.addEventListener("close", () => dialog.replaceChildren());
        document.body.append(dialog);
        return dialog;
    };

    const row = (label, value) => h("li", {}, h("span", {}, label), h("b", {}, value));
    const section = (title, rows, extra) =>
        h("section", { class: "pf__section" }, h("h3", {}, title), rows && h("ul", { class: "pf__stats" }, rows), extra);

    function content(data, list) {
        const regular = (collection) => collection.cards.filter((card) => !card.secret);
        const available = list.collections.filter((collection) => regular(collection).length);
        const own = (card) => (data.cards[card.id] || 0) > 0;
        const total = list.collections.reduce((sum, collection) => sum + regular(collection).length, 0);
        const found = list.collections.reduce((sum, collection) => sum + regular(collection).filter(own).length, 0);
        const secrets = [...list.byId.values()].filter((card) => card.secret && own(card)).length;
        const complete = available.filter((collection) => regular(collection).every(own)).length;
        const opened = Object.entries(data.cards).reduce((sum, [id, n]) => sum + (list.byId.has(id) ? n : 0), 0) + (data.sold || 0);

        const bar = (value, max) => h("progress", { max, value, "aria-label": `${value} sur ${max}` });
        const collections = section(
            "Collections",
            [
                row("Score", `${fmt(data.score)} pt${data.score > 1 ? "s" : ""}`),
                row("Cartes trouvées", `${found} / ${total}`),
                row("Collections complètes", `${complete} / ${available.length}`),
                row("Cartes ouvertes", fmt(opened)),
                row("Paquets ouverts", fmt(data.packs)),
                row("Méga packs ouverts", fmt(data.megas)),
                secrets > 0 && row("Cartes shiny", fmt(secrets)),
            ],
            h("div", { class: "pf__collections" },
                bar(found, total),
                available.map((collection) => {
                    const n = regular(collection).filter(own).length;
                    return h("div", { class: "pf__collection" },
                        h("span", {}, collection.name), bar(n, regular(collection).length), h("small", {}, `${n}/${regular(collection).length}`));
                }))
        );

        const k = data.kart;
        const kart = section(
            "Maiakart",
            k.races
                ? [
                      row("Courses", fmt(k.races)),
                      row("Arrivées", fmt(k.finishes)),
                      k.perfects > 0 && row("Courses parfaites", fmt(k.perfects)),
                      row("Meilleur temps", k.bestTime != null ? clock(k.bestTime) : "Pas d'arrivée"),
                      row("Meilleur score", `${fmt(k.bestScore)} pts`),
                      row("Points gagnés", `${fmt(k.total)} pts`),
                  ]
                : null,
            !k.races && h("p", { class: "pf__none" }, "Aucune course pour le moment.")
        );

        const s = data.squive;
        const squive = section(
            "Maia-squive",
            s.games
                ? [
                      row("Parties", fmt(s.games)),
                      row("Meilleur score", `${fmt(s.bestScore)} pts`),
                      row("Meilleure traversée", plural(s.bestHops, "rangée")),
                      row("Points gagnés", `${fmt(s.total)} pts`),
                  ]
                : null,
            !s.games && h("p", { class: "pf__none" }, "Aucune partie pour le moment.")
        );

        const medals = window.BeyzoneAch?.earned(data.done) || [];
        const achievements = section(
            `Achievements · ${medals.length}`,
            null,
            medals.length
                ? h("ul", { class: "pf__medals" },
                      medals.map(({ key, title, day }) =>
                          h("li", { title: `${title} · obtenue le ${dayText(day)}` },
                              h("img", { src: window.BeyzoneAch.medalUrl(key), alt: "", width: 56, height: 56, draggable: "false" }),
                              h("span", {}, title))))
                : h("p", { class: "pf__none" }, "Aucun achievement pour le moment.")
        );

        return [collections, kart, squive, achievements];
    }

    async function open(username) {
        const mine = ++token;
        const box = ensure();
        const closeButton = h("button", { type: "button", class: "xp-dialog__close pf__close", "aria-label": "Fermer", onclick: close });
        box.replaceChildren(closeButton, h("p", { class: "pf__loading", role: "status" }, "Chargement…"));
        if (!box.open) box.showModal();

        let data;
        let list;
        try {
            const client = window.BEYZONE_DB;
            if (!client) throw new Error("Supabase n'est pas configuré");
            const [config, response] = await Promise.all([cards.load(), client.rpc("player_profile", { target: username })]);
            if (response.error) throw new Error(response.error.message);
            if (!response.data) throw new Error("profil introuvable");
            list = config;
            data = response.data;
        } catch (error) {
            console.error("[Beyzone] Profil illisible :", error.message);
            if (mine === token) box.replaceChildren(closeButton, h("p", { class: "pf__loading", role: "status" }, "Impossible de charger ce profil. Réessaie plus tard."));
            return;
        }
        if (mine !== token) return;
        box.replaceChildren(
            closeButton,
            h("header", { class: `pf__head${data.banner ? " has-banner" : ""}`, style: cards.bannerStyle(data.banner) },
                cards.avatar(data.icon, "pf__avatar"),
                h("div", {}, h("h2", {}, data.username), h("small", {}, `Compte créé le ${dayText(data.created)}`))),
            h("div", { class: "pf__body" }, content(data, list))
        );
        box.querySelector(".pf__body").scrollTop = 0;
        closeButton.focus({ preventScroll: true });
    }

    // The picture of a ranking, clickable: a tap on a phone, a click (with a hint on hover) on a computer.
    // (in the Collection ranking the row is a button too: the click must not open the player's cards)
    const avatar = (icon, username) => {
        const node = cards.avatar(icon, "pf__open");
        node.setAttribute("role", "button");
        node.setAttribute("tabindex", "0");
        node.setAttribute("title", `Voir le profil de ${username}`);
        node.setAttribute("aria-label", `Voir le profil de ${username}`);
        node.addEventListener("click", (event) => {
            event.stopPropagation();
            open(username);
        });
        node.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            open(username);
        });
        return node;
    };

    window.BeyzoneProfile = { open, avatar };
})();
