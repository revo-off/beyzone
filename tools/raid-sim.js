// Simulation of the Raid du mois with the real cards of the players and the boss of the moment.
//   node tools/raid-sim.js [runs=500]
// Reads (public data, with the publishable key of js/config.js): the current boss (table raids) and the statistics of the cards of the
// players (rpc all_card_stats). Nothing is written by this script. The rules are those of supabase/jeux/raid.sql.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const config = (() => {
    const sandbox = { window: {} };
    require("vm").runInNewContext(fs.readFileSync(path.join(root, "src/js/config.js"), "utf8"), sandbox);
    return sandbox.window.BEYZONE_CONFIG;
})();
const cardsJson = JSON.parse(fs.readFileSync(path.join(root, "ressources/cards/cards.json"), "utf8"));
const RUNS = Number(process.argv[2]) || 500;

const crit = {};
for (const col of cardsJson.collections) for (const [rarity, ids] of Object.entries(col.cards)) {
    const r = cardsJson.rarities.find((x) => x.id === rarity);
    for (const id of ids) crit[id] = r.crit;
}
const headers = { apikey: config.supabaseKey, Authorization: `Bearer ${config.supabaseKey}`, "Content-Type": "application/json" };
const get = async (url, options) => {
    const res = await fetch(config.supabaseUrl + url, { headers, ...options });
    if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
    return res.json();
};

const rnd = (n) => Math.floor(Math.random() * n);
const pick = (array) => array[rnd(array.length)];
const fmt = (n) => Math.round(n).toLocaleString("fr-FR");

// One raid. players: [{ cards: [{ id, hp, atk, kind }] }], boss: the row of the table raids. show: every day attacks with this probability.
function simulate(players, boss, { attend = 1, fightDays = 25 } = {}) {
    const cards = players.flatMap((p, i) => p.cards.map((c) => ({ ...c, player: i, dead: false, asleep: false })));
    const minions = [];
    let hp = boss.max_hp, resistM = 0, resistP = 0;
    let takenYesterday = 0;
    for (let day = 1; day <= fightDays; day++) {
        // candy of the day (Maiaxolotl, from the second day of the fight)
        let rage = false, extra = false;
        cards.forEach((c) => (c.asleep = false));
        if (boss.boss === "maiaxolotl" && day > 1) {
            const effect = pick(["heal", "resist", "rage", "extra", "sleep"]);
            if (effect === "heal") hp = Math.min(boss.max_hp, hp + Math.round(takenYesterday * 0.05));
            else if (effect === "resist") { if (Math.random() < 0.5) resistM = Math.min(0.3, resistM + 0.05); else resistP = Math.min(0.3, resistP + 0.05); }
            else if (effect === "rage") rage = true;
            else if (effect === "extra") extra = true;
            else for (let i = 0; i < players.length; i++) {
                const alive = cards.filter((c) => c.player === i && !c.dead);
                if (alive.length) pick(alive).asleep = true;
            }
        }
        if (boss.boss === "maiaclown") for (let i = 0; i < 2; i++) minions.push({ hp: 20000, dmg: 5000, dead: false });
        const hit = (dmg) => {
            const alive = cards.filter((c) => !c.dead);
            if (!alive.length) return;
            const victim = pick(alive);
            victim.hp -= dmg;
            if (victim.hp <= 0) { victim.hp = 0; victim.dead = true; }
        };
        for (let k = 0; k < (extra ? 4 : 3); k++) hit(rage ? Math.round(boss.boss_damage * 1.5) : boss.boss_damage);
        for (const m of minions) if (!m.dead) hit(m.dmg);
        if (!cards.some((c) => !c.dead)) return { won: false, day, hp, reason: "all dead", alive: 0 };
        // the attacks of the players
        takenYesterday = 0;
        const attackers = cards.filter((c) => !c.dead && !c.asleep && Math.random() < attend);
        for (let i = attackers.length - 1; i > 0; i--) { const j = rnd(i + 1); [attackers[i], attackers[j]] = [attackers[j], attackers[i]]; }
        for (const c of attackers) {
            const critical = Math.random() < (crit[c.id] ?? 0.05);
            const target = minions.find((m) => !m.dead);
            if (target) {
                target.hp -= Math.round(c.atk * (critical ? 2 : 1));
                if (target.hp <= 0) target.dead = true;
            } else {
                const cut = c.kind === "m" ? resistM : resistP;
                const dmg = Math.round(c.atk * (c.kind === boss.weakness ? 1.5 : c.kind === boss.resistance ? 0.5 : 1) * (critical ? 2 : 1) * (1 - cut));
                hp -= dmg;
                takenYesterday += dmg;
                if (hp <= 0) return { won: true, day, hp: 0, alive: cards.filter((x) => !x.dead).length };
            }
        }
    }
    return { won: false, day: fightDays, hp, reason: "time", alive: cards.filter((x) => !x.dead).length };
}

const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
function report(label, players, boss, options) {
    const runs = Array.from({ length: RUNS }, () => simulate(players, boss, options));
    const won = runs.filter((r) => r.won);
    const days = won.map((r) => r.day);
    const left = runs.filter((r) => !r.won).map((r) => r.hp / boss.max_hp);
    console.log(`${label.padEnd(44)} victoire ${String(Math.round((won.length / RUNS) * 100)).padStart(3)} %` +
        (won.length ? `  · jour ${median(days)} de combat (de ${Math.min(...days)} à ${Math.max(...days)})` : "") +
        (left.length ? `  · boss restant à la défaite : ${Math.round((median(left) || 0) * 100)} %` : ""));
}

(async () => {
    const [boss] = await get("/rest/v1/raids?select=*&order=id.desc&limit=1");
    if (!boss) throw new Error("aucun raid en cours");
    const all = await get("/rest/v1/rpc/all_card_stats", { method: "POST", body: "{}" });
    console.log(`Boss ${boss.id} (${boss.boss}) : ${fmt(boss.max_hp)} PV (${fmt(boss.hp)} restants), ${fmt(boss.boss_damage)} dégâts/coup, faiblesse ${boss.weakness ?? "aucune"}, résistance ${boss.resistance ?? "aucune"}, statut ${boss.status}`);
    const everyone = Object.entries(all).map(([name, stats]) => ({
        name, cards: Object.entries(stats ?? {}).map(([id, s]) => ({ id, hp: s.hp, atk: s.atk, kind: s.kind })).filter((c) => c.hp > 0),
    })).filter((p) => p.cards.length);
    console.log(`${everyone.length} joueurs avec des cartes, ${everyone.reduce((n, p) => n + p.cards.length, 0)} cartes.\n`);
    const team = (p, score) => ({ ...p, cards: [...p.cards].sort((a, b) => score(b) - score(a)).slice(0, 4) });
    const byAtk = (c) => c.atk;
    const byBoth = (c) => c.atk + c.hp;
    for (const [name, score] of [["équipe : 4 plus fortes ATTQ", byAtk], ["équipe : 4 meilleures (ATTQ+PV)", byBoth]]) {
        const teams = everyone.map((p) => team(p, score));
        const power = teams.reduce((n, p) => n + p.cards.reduce((m, c) => m + c.atk, 0), 0);
        console.log(`== ${name} — ATTQ cumulée d'un jour complet : ${fmt(power)} (le boss a ${fmt(boss.hp)} PV)`);
        for (const [who, share] of [["tous les joueurs", 1], ["la moitié des joueurs", 0.5], ["un quart des joueurs", 0.25]]) {
            for (const attend of [1, 0.6]) {
                const group = teams.filter(() => Math.random() < share);
                report(`${who}, attaquent ${attend === 1 ? "tous les jours" : "60 % des jours"}`, group, boss, { attend });
            }
        }
        console.log();
    }
    // the boss HP at which the raid is won half of the time (all the players, every day)
    const teamsAll = everyone.map((p) => team(p, byBoth));
    const half = (attend, kind = boss) => {
        let low = 100000, high = 40000000;
        for (let i = 0; i < 18; i++) {
            const mid = (low + high) / 2;
            const b = { ...kind, max_hp: mid, hp: mid };
            const won = Array.from({ length: 120 }, () => simulate(teamsAll, b, { attend }).won).filter(Boolean).length;
            if (won / 120 >= 0.5) low = mid; else high = mid;
        }
        return Math.round(low);
    };
    console.log(`PV du boss battu une fois sur deux (tous les joueurs) : ${fmt(half(1))} en attaquant tous les jours, ${fmt(half(0.6))} en attaquant 60 % des jours\n`);
    // how many cards survive
    const sample = Array.from({ length: 200 }, () => simulate(teamsAll, { ...boss, max_hp: 1e12 }, {}));
    console.log(`Cartes encore vivantes au bout des 25 jours (boss impossible à vaincre, pour voir l'usure) : ${Math.round(sample.reduce((n, r) => n + r.alive, 0) / sample.length)} sur ${teamsAll.reduce((n, p) => n + p.cards.length, 0)}\n`);
    const other = boss.boss === "maiaclown" ? "maiaxolotl" : "maiaclown";
    console.log(`Pour comparer, avec l'autre boss (${other}) aux mêmes PV et dégâts :`);
    const teams = everyone.map((p) => team(p, byBoth));
    report("tous les joueurs, tous les jours", teams, { ...boss, boss: other, hp: boss.max_hp }, { attend: 1 });
})().catch((error) => { console.error("Erreur :", error.message); process.exit(1); });
