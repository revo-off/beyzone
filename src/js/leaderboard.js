// "Classement" page of the start menu: players ranked by score, open to everyone.
// Reads the leaderboard() function of Supabase (see supabase/leaderboard.sql).
(() => {
    "use strict";

    let me = null; // username of the signed-in player
    let redraw = null; // set while the page is open
    document.addEventListener("xp:session", ({ detail }) => {
        me = detail.username;
        redraw?.();
    });

    const h = (tag, props = {}, ...children) => {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (value == null || value === false) continue;
            if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value === true ? "" : value);
        }
        node.append(...children.flat().filter((c) => c != null && c !== false));
        return node;
    };

    function mount(container) {
        let alive = true;
        let players = null;

        const message = h("p", { class: "lb__message", role: "status" });
        const list = h("ol", { class: "lb__list" });
        const refresh = h("button", { class: "xp-win-btn", type: "button", onclick: () => load() }, "Actualiser");
        const root = h(
            "div",
            { class: "lb" },
            h("div", { class: "lb__head" }, h("h2", {}, "Classement des joueurs"), refresh),
            message,
            list
        );
        container.append(root);

        const say = (text = "") => {
            message.textContent = text;
            message.hidden = !text;
        };

        const draw = () => {
            if (!players) return;
            let rank = 0;
            list.replaceChildren(
                ...players.map(({ username, score }, i) => {
                    // equal scores share the same rank
                    if (i === 0 || score !== players[i - 1].score) rank = i + 1;
                    const mine = username === me;
                    return h(
                        "li",
                        { class: `lb__row lb__row--${rank}${mine ? " is-me" : ""}` },
                        h("span", { class: "lb__rank" }, String(rank)),
                        h("span", { class: "lb__name" }, username, mine && h("small", {}, " (toi)")),
                        h("span", { class: "lb__score" }, `${score.toLocaleString("fr-FR")} ${Math.abs(score) > 1 ? "points" : "point"}`)
                    );
                })
            );
            say(players.length ? "" : "Aucun joueur pour le moment.");
        };

        const load = async () => {
            refresh.disabled = true;
            say("Chargement…");
            const client = window.BEYZONE_DB;
            const { data, error } = client
                ? await client.rpc("leaderboard")
                : { error: { message: "Supabase n'est pas configuré" } };
            if (!alive) return;
            refresh.disabled = false;
            if (error) {
                console.error("[Beyzone] Classement illisible :", error.message);
                say("Impossible de charger le classement. Réessaie plus tard.");
                return;
            }
            players = data;
            draw();
        };

        redraw = draw;
        load();

        return () => {
            alive = false;
            redraw = null;
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, Classement: mount };
})();
