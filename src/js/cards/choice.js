// Duplicates: a card already owned comes with new statistics (PV, ATTQ). The player picks, side by side,
// the ones he keeps; the other copy stays a simple duplicate (sold by "Vendre les doublons").
// BeyzoneChoice.run(host) asks for every choice waiting (host: a positioned element, the window of the pack).
(() => {
    "use strict";

    let running = false;

    const run = async (host) => {
        const cards = window.BeyzoneCards;
        if (running || !cards || !host.isConnected) return;
        running = true;
        try {
            const [list] = await Promise.all([cards.load(), cards.refreshStats()]);
            while (host.isConnected) {
                const waiting = cards.pending()[0];
                const card = waiting && list.byId.get(waiting.card);
                if (!waiting) break;
                if (!card) { // a card that does not exist any more: the copy is dropped
                    await cards.chooseStats(waiting.card, false).catch(() => {});
                    continue;
                }
                const left = cards.pending().length - 1;
                const keepNew = await new Promise((resolve) => {
                    const pick = (value) => () => {
                        layer.remove();
                        resolve(value);
                    };
                    const side = (label, stats, value) =>
                        cards.h(
                            "button",
                            { type: "button", class: "cg__choice-card", "aria-label": `${label} : garder cette carte`, onclick: pick(value) },
                            cards.h("span", { class: "cg__choice-label" }, label),
                            cards.element(card, { animated: false, stats })
                        );
                    const layer = cards.h(
                        "div",
                        { class: "cg__choice", role: "dialog", "aria-label": "Quelle carte garder ?" },
                        cards.h("p", { class: "cg__choice-title" }, `Doublon : ${card.title}`),
                        cards.h("p", { class: "cg__choice-hint" }, "Clique sur la carte que tu gardes pour le Raid du mois."),
                        cards.h(
                            "div",
                            { class: "cg__choice-row" },
                            side("Ma carte", cards.statsOf(waiting.card) ?? { hp: 0, atk: 0, kind: "p" }, false),
                            side("Nouvelle carte", waiting, true)
                        ),
                        left > 0 && cards.h("p", { class: "cg__choice-hint" }, `Encore ${left} doublon${left > 1 ? "s" : ""} à départager.`)
                    );
                    host.append(layer);
                });
                try {
                    await cards.chooseStats(waiting.card, keepNew);
                } catch (error) {
                    console.error("[Beyzone] Choix du doublon :", error.message);
                    break;
                }
            }
        } finally {
            running = false;
        }
    };

    window.BeyzoneChoice = { run };
})();
