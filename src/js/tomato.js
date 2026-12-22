// The tomatoes of the Don Maia: hover "Don Maia" = tomato cursor; one click = 3 tomatoes. While there are some in stock,
// each left click throws one from the bottom middle of the screen (flight, splat that stays 10 s, sounds).
// A tomato that hits the profile of the Don Maia gives the "revolution" achievement, and an Elmo per hit, kept until
// the ranking is left. Styles in css/tomato.css.
(() => {
    "use strict";

    const GIVEN = 3;       // tomatoes per click on the title
    const STAY = 10000;    // ms a splat stays on the screen
    const FADE = 1500;     // ms to fade away
    const FLIGHT = 520;    // ms of a throw
    const ELMO = "../ressources/stickers/elmo.gif"; // relative to index.html

    let stock = 0;
    let layer = null;
    let badge = null;
    const elmos = new Set();
    let watcher = 0;

    const root = document.documentElement;
    const rand = (min, max) => min + Math.random() * (max - min);

    // ---------- Sounds (synthesised: no file) ----------
    let audio = null;
    const context = () => {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return null;
        audio = audio || new Context();
        if (audio.state === "suspended") audio.resume();
        return audio;
    };
    const noise = (ctx, seconds) => {
        const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        return source;
    };
    const sound = (kind) => {
        try {
            const ctx = context();
            if (!ctx) return;
            const now = ctx.currentTime;
            if (kind === "throw") { // whoosh: noise sweeping up then down
                const source = noise(ctx, 0.5);
                const filter = ctx.createBiquadFilter();
                const gain = ctx.createGain();
                filter.type = "bandpass";
                filter.Q.value = 1.2;
                filter.frequency.setValueAtTime(400, now);
                filter.frequency.exponentialRampToValueAtTime(2400, now + 0.25);
                filter.frequency.exponentialRampToValueAtTime(700, now + 0.5);
                gain.gain.setValueAtTime(0.0001, now);
                gain.gain.exponentialRampToValueAtTime(0.5, now + 0.2);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
                source.connect(filter).connect(gain).connect(ctx.destination);
                source.start(now);
            } else if (kind === "splat") { // wet squash: low thump + noise burst
                const thump = ctx.createOscillator();
                const thumpGain = ctx.createGain();
                thump.type = "sine";
                thump.frequency.setValueAtTime(190, now);
                thump.frequency.exponentialRampToValueAtTime(45, now + 0.22);
                thumpGain.gain.setValueAtTime(0.9, now);
                thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
                thump.connect(thumpGain).connect(ctx.destination);
                thump.start(now);
                thump.stop(now + 0.3);
                const source = noise(ctx, 0.45);
                const filter = ctx.createBiquadFilter();
                const gain = ctx.createGain();
                filter.type = "lowpass";
                filter.frequency.setValueAtTime(3200, now);
                filter.frequency.exponentialRampToValueAtTime(300, now + 0.4);
                gain.gain.setValueAtTime(0.8, now);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
                source.connect(filter).connect(gain).connect(ctx.destination);
                source.start(now);
            } else { // "pick": a little pop when the tomatoes are handed out
                const pop = ctx.createOscillator();
                const gain = ctx.createGain();
                pop.type = "triangle";
                pop.frequency.setValueAtTime(300, now);
                pop.frequency.exponentialRampToValueAtTime(700, now + 0.1);
                gain.gain.setValueAtTime(0.4, now);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
                pop.connect(gain).connect(ctx.destination);
                pop.start(now);
                pop.stop(now + 0.16);
            }
        } catch {
            /* (no sound: the game goes on) */
        }
    };

    // ---------- Display ----------
    const ensureLayer = () => {
        if (!layer?.isConnected) {
            layer = document.createElement("div");
            layer.className = "tomato-layer";
            document.body.append(layer);
        }
        return layer;
    };
    const showStock = () => {
        root.classList.toggle("has-tomato", stock > 0);
        if (stock <= 0) {
            badge?.remove();
            badge = null;
            return;
        }
        if (!badge?.isConnected) {
            badge = document.createElement("div");
            badge.className = "tomato-stock";
            document.body.append(badge);
        }
        badge.textContent = `🍅 × ${stock}`;
    };

    const TOMATO_SVG =
        '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><circle cx="16" cy="18" r="12" fill="#d8201f" stroke="#7a0e0e" stroke-width="1.6"/>' +
        '<ellipse cx="11.5" cy="13" rx="4" ry="2.6" fill="#fff" fill-opacity=".45" transform="rotate(-30 11.5 13)"/>' +
        '<path d="M16 7.5l-5-2.7 3.4.3L16 1.5l1.6 3.6 3.4-.3zM16 7.5l-5.5 1 3.2-3.2zM16 7.5l5.5 1-3.2-3.2z" fill="#2f9a2f" stroke="#145214" stroke-width="1" stroke-linejoin="round"/></svg>';

    const splatSvg = () => {
        let shapes = '<circle cx="50" cy="50" r="22" fill="#c4161c"/>';
        for (let i = 0; i < 11; i++) {
            const angle = rand(0, Math.PI * 2);
            const dist = rand(18, 40);
            const size = rand(4, 12);
            shapes += `<circle cx="${(50 + Math.cos(angle) * dist).toFixed(1)}" cy="${(50 + Math.sin(angle) * dist).toFixed(1)}" r="${size.toFixed(1)}" fill="#c4161c"/>`;
            shapes += `<ellipse cx="${(50 + Math.cos(angle) * dist * 0.62).toFixed(1)}" cy="${(50 + Math.sin(angle) * dist * 0.62).toFixed(1)}" rx="${(size * 1.3).toFixed(1)}" ry="${(size * 0.6).toFixed(1)}" transform="rotate(${((angle * 180) / Math.PI).toFixed(0)} ${(50 + Math.cos(angle) * dist * 0.62).toFixed(1)} ${(50 + Math.sin(angle) * dist * 0.62).toFixed(1)})" fill="#c4161c"/>`;
        }
        shapes += '<circle cx="50" cy="50" r="12" fill="#8f0f14" fill-opacity=".55"/>';
        for (let i = 0; i < 5; i++) shapes += `<ellipse cx="${rand(36, 64).toFixed(1)}" cy="${rand(36, 64).toFixed(1)}" rx="2.2" ry="1.4" fill="#ffd966"/>`;
        shapes += '<ellipse cx="42" cy="40" rx="7" ry="3" fill="#fff" fill-opacity=".3" transform="rotate(-30 42 40)"/>';
        return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${shapes}</svg>`;
    };

    const splat = (x, y) => {
        const host = ensureLayer();
        const spot = document.createElement("div");
        spot.className = "tomato-splat";
        spot.innerHTML = splatSvg();
        const turn = rand(0, 360);
        const scale = rand(0.85, 1.25);
        spot.style.transform = `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${scale})`;
        host.append(spot);
        const pop = spot.animate(
            [
                { transform: `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${scale * 0.2})`, opacity: 0.6 },
                { transform: `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${scale * 1.15})`, opacity: 1, offset: 0.4 },
                { transform: `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${scale})`, opacity: 1 },
            ],
            { duration: 220, easing: "ease-out", fill: "forwards" }
        );
        pop.onfinish = () => {
            pop.cancel();
            spot.style.opacity = "1";
            const away = spot.animate([{ opacity: 1 }, { opacity: 1, offset: STAY / (STAY + FADE) }, { opacity: 0 }], {
                duration: STAY + FADE,
                fill: "forwards",
            });
            away.onfinish = () => spot.remove();
        };
        for (let i = 0; i < 9; i++) { // the explosion: droplets flying out
            const drop = document.createElement("div");
            drop.className = "tomato-drop";
            host.append(drop);
            const angle = rand(0, Math.PI * 2);
            const far = rand(40, 130);
            const size = rand(0.6, 1.6);
            const fly = drop.animate(
                [
                    { transform: `translate(${x}px, ${y}px) scale(${size})`, opacity: 1 },
                    { transform: `translate(${x + Math.cos(angle) * far}px, ${y + Math.sin(angle) * far + 25}px) scale(${size * 0.4})`, opacity: 0 },
                ],
                { duration: rand(350, 650), easing: "cubic-bezier(.1,.7,.4,1)", fill: "forwards" }
            );
            fly.onfinish = () => drop.remove();
        }
    };

    // ---------- Elmo ----------
    const boxPresent = () => [...document.querySelectorAll(".cg__don")].some((box) => box.getClientRects().length > 0);
    const clearElmos = () => {
        elmos.forEach((elmo) => elmo.remove());
        elmos.clear();
        clearInterval(watcher);
        watcher = 0;
    };
    const elmo = () => {
        const image = document.createElement("img");
        image.className = "tomato-elmo";
        image.alt = "";
        image.src = ELMO;
        const width = Math.min(112, window.innerWidth * 0.3);
        image.style.transform = `translate(${rand(0, Math.max(0, window.innerWidth - width)).toFixed(0)}px, ${rand(0, Math.max(0, window.innerHeight - width)).toFixed(0)}px) rotate(${rand(-20, 20).toFixed(0)}deg)`;
        ensureLayer().append(image);
        elmos.add(image);
        // they leave with the ranking
        if (!watcher) watcher = setInterval(() => { if (!boxPresent()) clearElmos(); }, 400);
    };

    // ---------- Hit ----------
    const hits = (x, y) =>
        [...document.querySelectorAll(".cg__don .cg__player")].some((row) => {
            const rect = row.getBoundingClientRect();
            return rect.width > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        });

    // ---------- Throw ----------
    const toss = (tx, ty) => {
        const host = ensureLayer();
        const fly = document.createElement("div");
        fly.className = "tomato-fly";
        fly.innerHTML = TOMATO_SVG;
        host.append(fly);
        const sx = window.innerWidth / 2;
        const sy = window.innerHeight + 30;
        const lift = Math.min(260, Math.hypot(tx - sx, ty - sy) * 0.3);
        const frames = [];
        const STEPS = 14;
        for (let i = 0; i <= STEPS; i++) {
            const t = i / STEPS;
            const e = 1 - Math.pow(1 - t, 1.5); // (leaves fast, slows down at the end)
            const x = sx + (tx - sx) * e;
            const y = sy + (ty - sy) * e - 4 * lift * e * (1 - e);
            frames.push({ transform: `translate(${x}px, ${y}px) rotate(${(e * 540).toFixed(0)}deg) scale(${(1.5 - 0.95 * e).toFixed(2)})` });
        }
        sound("throw");
        const flight = fly.animate(frames, { duration: FLIGHT, easing: "linear", fill: "forwards" });
        flight.onfinish = () => {
            fly.remove();
            sound("splat");
            splat(tx, ty);
            if (hits(tx, ty)) {
                elmo();
                document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "revolution" } })); // (achievements.js)
            }
        };
    };

    // ---------- Clicks ----------
    document.addEventListener(
        "click",
        (event) => {
            if (stock > 0) { // a throw: the click does nothing else
                event.preventDefault();
                event.stopPropagation();
                stock -= 1;
                showStock();
                toss(event.clientX, event.clientY);
                return;
            }
            if (event.target.closest?.(".cg__don-title")) { // one click on "Don Maia": the stock
                stock = GIVEN;
                showStock();
                sound("pick");
            }
        },
        true
    );
})();
