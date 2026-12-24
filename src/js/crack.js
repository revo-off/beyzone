// Broken screen: every click on the desktop cracks the glass a bit more, with
// glitches like a dying LCD. At the 20th click an iron shutter falls; 3 seconds
// later the screen is repaired and it can start again.
// Purely visual: one overlay that never catches clicks (except the shutter,
// which blocks them while it is down). Clicks on the menu, the taskbar or inside a window (apps, login,
// games) do not count, so they stay usable.
(() => {
    "use strict";

    const STEPS = 20;
    const FALL = 900; // ms, the shutter falls
    const HOLD = 3000; // ms the shutter stays down before the repair
    const RISE = 1000; // ms, the shutter goes back up
    const NS = "http://www.w3.org/2000/svg";

    const rand = (min, max) => min + Math.random() * (max - min);
    const int = (min, max) => Math.floor(rand(min, max + 1));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");

    let layer = null; // the overlay
    let svg = null;
    let cracks = null; // <g> of the cracks
    let holes = null; // <g> of the holes
    let facets = null; // <g> of the pieces of glass
    let glitch = null; // stripes and ink blobs
    let shutter = null;
    let step = 0;
    let busy = false; // the shutter is down: clicks do nothing
    let size = { w: 0, h: 0 };
    let uid = 0;

    // ---------- sounds ----------
    // Glass and shutter are synthesized; the screen glitches use the files of
    // ressources/sounds (the same as the fake virus).
    const SOUND_DIR = "../ressources/sounds/";
    const GLITCHES = ["glitch.wav", "glitch2.mp3", "glitch3.wav", "glitch4.wav"];
    const QUIET_GLITCHES = ["glitch3.wav", "glitch4.wav"];
    let audioCtx = null;
    let noiseBuffer = null;

    const context = () => {
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === "suspended") audioCtx.resume();
            if (!noiseBuffer) {
                noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
                const data = noiseBuffer.getChannelData(0);
                for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
            }
            return audioCtx;
        } catch {
            return null;
        }
    };
    // A burst of filtered noise: gain curve and filter sweep over `seconds`
    const noise = (ctx, { seconds, type, from, to, volume, delay = 0, shake = 0 }) => {
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        const gain = ctx.createGain();
        const t0 = ctx.currentTime + delay;
        filter.frequency.setValueAtTime(from, t0);
        filter.frequency.exponentialRampToValueAtTime(to, t0 + seconds);
        gain.gain.setValueAtTime(volume, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
        if (shake) {
            // rattle of the slats
            const lfo = ctx.createOscillator();
            const depth = ctx.createGain();
            lfo.frequency.value = shake;
            depth.gain.value = volume * 0.8;
            lfo.connect(depth).connect(gain.gain);
            lfo.start(t0);
            lfo.stop(t0 + seconds);
        }
        source.connect(filter).connect(gain).connect(ctx.destination);
        source.start(t0);
        source.stop(t0 + seconds);
    };
    const thud = (ctx, delay, level = 1) => {
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.setValueAtTime(120, t0);
        osc.frequency.exponentialRampToValueAtTime(35, t0 + 0.35);
        gain.gain.setValueAtTime(0.7 * level, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.45);
        noise(ctx, { seconds: 0.25, type: "lowpass", from: 900, to: 120, volume: 0.5 * level, delay });
    };
    const glassSound = (level) => {
        const ctx = context();
        if (!ctx) return;
        // the higher the level, the louder and the lower the crash
        noise(ctx, { seconds: 0.18 + level * 0.012, type: "highpass", from: 5000 - level * 120, to: 1800, volume: 0.18 + level * 0.012 });
        if (level >= 8) noise(ctx, { seconds: 0.12, type: "bandpass", from: 3000, to: 900, volume: 0.15, delay: 0.05 });
    };
    const shutterSound = () => {
        const ctx = context();
        if (!ctx) return;
        noise(ctx, { seconds: FALL / 1000, type: "bandpass", from: 500, to: 2400, volume: 0.14, shake: 38 }); // (half of the first level)
        thud(ctx, FALL / 1000, 0.5);
    };
    const riseSound = () => {
        const ctx = context();
        if (!ctx) return;
        noise(ctx, { seconds: RISE / 1000, type: "bandpass", from: 2400, to: 600, volume: 0.2, shake: 30 });
    };
    const glitchSound = () => {
        const name = GLITCHES[int(0, GLITCHES.length - 1)];
        const audio = new Audio(SOUND_DIR + encodeURIComponent(name));
        audio.volume = 0.4 * (QUIET_GLITCHES.includes(name) ? 0.5 : 1); // (glitch3 and glitch4: half)
        audio.play().catch(() => {});
    };

    // ---------- elements ----------
    const svgNode = (tag, attrs = {}, parent) => {
        const node = document.createElementNS(NS, tag);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
        parent?.append(node);
        return node;
    };
    const div = (className, style = {}, parent) => {
        const node = document.createElement("div");
        node.className = className;
        Object.assign(node.style, style);
        parent?.append(node);
        return node;
    };

    const build = () => {
        layer = div("xp-crack");
        layer.setAttribute("aria-hidden", "true");
        svg = svgNode("svg", { class: "xp-crack__glass" }, layer);
        glitch = div("xp-crack__glitch", {}, layer);
        svgNode("defs", {}, svg); // clip paths of the holes (emptied with the cracks)
        const glow = svgNode("radialGradient", { id: "xp-crack-glow" }, svgNode("defs", {}, svg));
        svgNode("stop", { offset: "0", "stop-color": "#fff", "stop-opacity": ".95" }, glow);
        svgNode("stop", { offset: ".35", "stop-color": "#fff", "stop-opacity": ".4" }, glow);
        svgNode("stop", { offset: "1", "stop-color": "#fff", "stop-opacity": "0" }, glow);
        holes = svgNode("g", { class: "xp-crack__holes" }, svg);
        facets = svgNode("g", { class: "xp-crack__facets" }, svg);
        cracks = svgNode("g", { class: "xp-crack__lines" }, svg);
        shutter = div("xp-crack__shutter", {}, layer);
        div("xp-crack__bar", {}, shutter);
        document.body.append(layer);
    };

    // ---------- cracks ----------
    // Real glass: nearly straight cracks, thick near the impact and sharp at the
    // tip, rings around the impact, facets that catch the light, a dense star
    // in the middle.
    const at = (x, y, angle, distance) => [x + Math.cos(angle) * distance, y + Math.sin(angle) * distance];
    // A line from (x, y) in the direction `angle`, with small kinks
    const jagged = (x, y, angle, length, jitter = 0.07) => {
        const points = [[x, y]];
        let travelled = 0;
        let a = angle;
        while (travelled < length) {
            const seg = rand(26, 80);
            a += rand(-jitter, jitter) + (Math.random() < 0.12 ? rand(-0.35, 0.35) : 0); // sometimes a kink
            x += Math.cos(a) * seg;
            y += Math.sin(a) * seg;
            travelled += seg;
            points.push([x, y]);
        }
        return points;
    };
    const path = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
    const lengthOf = (points) =>
        points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);
    // The point of a polyline at a given distance from its start
    const along = (points, distance) => {
        let left = distance;
        for (let i = 1; i < points.length; i++) {
            const seg = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
            if (left <= seg) {
                const k = left / seg;
                return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k];
            }
            left -= seg;
        }
        return points[points.length - 1];
    };
    // A crack = a soft dark line under a white body that narrows to a point
    const crack = (points, width) => {
        if (points.length < 2) return;
        const left = [];
        const right = [];
        const n = points.length;
        const total = lengthOf(points) || 1;
        let run = 0;
        for (let i = 0; i < n; i++) {
            const [x, y] = points[i];
            if (i) run += Math.hypot(x - points[i - 1][0], y - points[i - 1][1]);
            const [px, py] = points[Math.max(0, i - 1)];
            const [nx, ny] = points[Math.min(n - 1, i + 1)];
            const len = Math.hypot(nx - px, ny - py) || 1;
            const w = Math.max(0.15, width * Math.pow(1 - run / total, 1.5)) / 2;
            left.push([x - ((ny - py) / len) * w, y + ((nx - px) / len) * w]);
            right.push([x + ((ny - py) / len) * w, y - ((nx - px) / len) * w]);
        }
        svgNode("path", { d: path(points), class: "xp-crack__shade", "stroke-width": width * 1.5 + 0.8 }, cracks);
        svgNode("path", { d: path(left.concat(right.reverse())) + "Z", class: "xp-crack__edge" }, cracks);
    };
    // A piece of glass between two cracks: it catches (or loses) the light
    const facet = (points) => {
        const light = Math.random() < 0.7;
        svgNode(
            "path",
            {
                d: path(points) + "Z",
                fill: light ? `rgba(255,255,255,${rand(0.04, 0.2).toFixed(2)})` : `rgba(0,10,40,${rand(0.06, 0.16).toFixed(2)})`,
            },
            facets
        );
    };

    const impact = (cx, cy, level) => {
        const reach = Math.min(size.w, size.h) * (0.2 + level * 0.034);
        const count = int(8, 12);
        const rays = [];
        const turn = rand(0, Math.PI * 2);
        for (let i = 0; i < count; i++) {
            // unequal cracks: some are long, some stop early
            const angle = turn + ((i + rand(-0.3, 0.3)) / count) * Math.PI * 2;
            const length = reach * (Math.random() < 0.3 ? rand(0.3, 0.55) : rand(0.7, 1.2));
            const points = jagged(cx, cy, angle, length);
            rays.push({ angle, points, length: lengthOf(points) });
        }
        rays.sort((a, b) => a.angle - b.angle);
        rays.forEach(({ points, length }) => {
            crack(points, rand(1.6, 2.8));
            // branches off the ray
            if (level >= 2) {
                for (let b = int(0, 2); b > 0; b--) {
                    const from = along(points, length * rand(0.25, 0.75));
                    const last = points[points.length - 1];
                    const base = Math.atan2(last[1] - cy, last[0] - cx);
                    const side = base + rand(0.35, 0.9) * (Math.random() < 0.5 ? -1 : 1);
                    crack(jagged(from[0], from[1], side, length * rand(0.15, 0.35), 0.12), rand(0.8, 1.3));
                }
            }
        });

        // rings around the impact: arcs from one ray to the next, crossing them
        const ringCount = Math.min(2 + Math.floor(level / 4), 5);
        const radii = [0.1, 0.2, 0.34, 0.52, 0.75].slice(0, ringCount).map((k) => reach * k * rand(0.9, 1.1));
        const sector = (i) => {
            const a1 = rays[i].angle;
            let a2 = rays[(i + 1) % rays.length].angle;
            if (a2 <= a1) a2 += Math.PI * 2;
            return [a1, a2];
        };
        radii.forEach((radius, ring) => {
            for (let i = 0; i < rays.length; i++) {
                if (Math.random() < 0.25) continue; // not every sector is broken at every ring
                if (rays[i].length < radius || rays[(i + 1) % rays.length].length < radius) continue;
                const [a1, a2] = sector(i);
                const steps = Math.max(2, Math.round(((a2 - a1) * radius) / 34));
                const arc = [];
                for (let s = 0; s <= steps; s++) {
                    arc.push(at(cx, cy, a1 + ((a2 - a1) * s) / steps + rand(-0.015, 0.015), radius * rand(0.97, 1.03)));
                }
                crack(arc, rand(0.9, 1.6) * (1 - ring * 0.12));
                if (ring === 0) facet([[cx, cy], ...arc]); // the first ring is cut in pieces
            }
        });
        // pieces between the first two rings
        if (radii.length > 1) {
            for (let i = 0; i < rays.length; i++) {
                if (Math.random() < 0.45) continue;
                const [a1, a2] = sector(i);
                const [inner, outer] = radii;
                facet([at(cx, cy, a1, inner), at(cx, cy, a1, outer), at(cx, cy, (a1 + a2) / 2, outer * 1.03), at(cx, cy, a2, outer), at(cx, cy, a2, inner)]);
            }
        }

        // the centre: a dense star, a glow and chips
        svgNode("circle", { cx, cy, r: reach * 0.16, fill: "url(#xp-crack-glow)" }, facets);
        const burst = 16 + int(0, 12);
        for (let i = 0; i < burst; i++) {
            crack(jagged(cx, cy, rand(0, Math.PI * 2), reach * rand(0.05, 0.16), 0.05), rand(0.6, 1.2));
        }
        for (let i = 0; i < 5; i++) {
            const [x, y] = at(cx, cy, rand(0, Math.PI * 2), rand(2, reach * 0.06));
            const s = rand(2, 5);
            svgNode("path", { d: `M${x} ${y}l${s} ${rand(-s, s)}l${rand(-s, 0)} ${s}Z`, class: "xp-crack__chip" }, cracks);
        }
    };

    // The glass is gone: a jagged hole on the blue screen of death, with cracks
    // starting from its points
    const hole = (cx, cy, level) => {
        const id = `xp-hole-${uid++}`;
        const radius = Math.min(size.w, size.h) * (0.08 + level * 0.008);
        const spikes = int(9, 13);
        const points = [];
        const tips = [];
        for (let i = 0; i < spikes * 2; i++) {
            const a = (i / (spikes * 2)) * Math.PI * 2 + rand(-0.05, 0.05);
            const tip = i % 2 === 0;
            const p = at(cx, cy, a, tip ? radius * rand(0.75, 1.4) : radius * rand(0.3, 0.55));
            points.push(p);
            if (tip) tips.push({ a, p });
        }
        const d = path(points) + "Z";
        const clip = svgNode("clipPath", { id }, svg.firstChild);
        svgNode("path", { d }, clip);
        const group = svgNode("g", { "clip-path": `url(#${id})` }, holes);
        svgNode("path", { d, class: "xp-crack__bsod" }, group);
        const fontSize = Math.max(9, radius * 0.17);
        ["A problem has been", "detected and Windows", "has been shut down", "STOP: 0x0000008E"].forEach((text, i) => {
            const t = svgNode("text", { x: cx - radius * 0.7, y: cy - radius * 0.3 + i * fontSize * 1.3, "font-size": fontSize, class: "xp-crack__text" }, group);
            t.textContent = text;
        });
        // the edge of the glass: bright, with a dark line inside
        svgNode("path", { d, class: "xp-crack__rim" }, cracks);
        svgNode("path", { d, class: "xp-crack__rim2" }, cracks);
        tips.forEach(({ a, p }) => crack(jagged(p[0], p[1], a + rand(-0.15, 0.15), radius * rand(0.6, 1.6), 0.08), rand(1.4, 2.4)));
    };

    // ---------- glitches ----------
    // Colour stripes of a broken panel, thin to wide
    const COLOURS = ["#ff2bd6", "#27e8ff", "#ffe600", "#7a5cff", "#45ff7a", "#ffffff", "#ff7a1a"];
    const stripes = () => {
        const stops = [];
        let x = 0;
        while (x < 100) {
            const w = rand(1, 7);
            const colour = COLOURS[int(0, COLOURS.length - 1)];
            stops.push(`${colour} ${x.toFixed(1)}% ${(x + w).toFixed(1)}%`);
            x += w;
        }
        return `linear-gradient(90deg, ${stops.join(",")})`;
    };

    const glitches = (level) => {
        // thin stripes, from the 9th click: few and short at first, then more
        if (level >= 9) {
            const late = level > 14;
            for (let i = 0; i < 1 + (level - 9) * 0.6; i++) {
                const wide = rand(0.3, late ? 4 : 1.4);
                const top = rand(-5, late ? 70 : 85);
                div(
                    "xp-crack__stripe",
                    {
                        left: `${rand(0, 100 - wide)}%`,
                        width: `${wide}%`,
                        top: `${top}%`,
                        height: `${late ? rand(20, 105 - top) : rand(6, 30)}%`,
                        background: stripes(),
                        opacity: late ? rand(0.6, 0.95) : rand(0.35, 0.7),
                        animationDelay: `${-rand(0, 2)}s`,
                    },
                    glitch
                );
            }
        }
        // slices of the real screen turned inside out
        if (level >= 9) {
            for (let i = 0; i < 1; i++) {
                div(
                    "xp-crack__invert",
                    {
                        left: `${rand(0, 90)}%`,
                        width: `${rand(1, 9)}%`,
                        top: `${rand(0, 70)}%`,
                        height: `${rand(10, 50)}%`,
                        backdropFilter: `invert(1) hue-rotate(${int(0, 360)}deg) saturate(2)`,
                    },
                    glitch
                );
            }
        }
        // black ink of the dead pixels
        if (level >= 11) {
            for (let i = 0; i < 2; i++) {
                const long = rand(18, 55);
                const thin = rand(1.2, 5);
                div(
                    "xp-crack__ink",
                    {
                        left: `${rand(-5, 95)}%`,
                        top: `${rand(-5, 95)}%`,
                        width: `${long}%`,
                        height: `${thin}%`,
                        transform: `rotate(${rand(-35, 35)}deg)`,
                        clipPath: `polygon(0 50%, ${rand(10, 30)}% 0, ${rand(50, 80)}% ${rand(20, 40)}%, 100% 50%, ${rand(50, 80)}% ${rand(60, 90)}%, ${rand(10, 30)}% 100%)`,
                    },
                    glitch
                );
            }
        }
        // a large dead area, pale with coloured stripes (the last clicks)
        if (level >= 15 && level % 2 === 1) {
            const area = div(
                "xp-crack__dead",
                {
                    left: `${rand(0, 55)}%`,
                    top: `${rand(0, 45)}%`,
                    width: `${rand(25, 45)}%`,
                    height: `${rand(35, 60)}%`,
                    clipPath: `polygon(${rand(0, 15)}% 0, 100% ${rand(0, 20)}%, ${rand(80, 100)}% 100%, 0 ${rand(75, 100)}%)`,
                },
                glitch
            );
            area.style.backgroundImage = `${stripes()}, linear-gradient(#f4f4ee, #dcdcd2)`;
            area.style.backgroundBlendMode = "multiply";
        }
    };

    // ---------- the show ----------
    const shake = (level) => {
        if (reduced.matches) return;
        const root = document.getElementById("root");
        if (!root?.animate) return;
        const d = 2 + level * 0.5;
        root.animate(
            [
                { transform: "none" },
                { transform: `translate(${rand(-d, d)}px, ${rand(-d, d)}px)` },
                { transform: `translate(${rand(-d, d)}px, ${rand(-d, d)}px)` },
                { transform: "none" },
            ],
            { duration: 180, easing: "steps(4)" }
        );
    };

    const clear = () => {
        cracks.replaceChildren();
        holes.replaceChildren();
        facets.replaceChildren();
        svg.firstChild.replaceChildren();
        glitch.replaceChildren();
        step = 0;
        layer.dataset.level = "0";
    };

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    // The last click: shutter down, 3 seconds, the screen is whole again
    const lastAct = async () => {
        busy = true;
        shutter.classList.remove("is-up");
        shutter.classList.add("is-down");
        shutterSound();
        await wait(FALL + HOLD);
        clear(); // under the shutter
        riseSound();
        shutter.classList.remove("is-down");
        shutter.classList.add("is-up");
        await wait(RISE);
        shutter.classList.remove("is-up");
        busy = false;
    };

    const onClick = (x, y) => {
        if (!layer) build();
        if (!step) {
            size = { w: innerWidth, h: innerHeight };
            svg.setAttribute("viewBox", `0 0 ${size.w} ${size.h}`);
        }
        step++;
        layer.dataset.level = String(step);
        document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: step >= STEPS ? "tout_casse" : "glace" } })); // (achievements.js)
        if (step >= STEPS) document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "glace" } }));
        // the first impacts are where the user clicks, then they spread out
        const cx = step <= 6 ? x : Math.min(size.w - 10, Math.max(10, x + rand(-0.18, 0.18) * size.w));
        const cy = step <= 6 ? y : Math.min(size.h - 10, Math.max(10, y + rand(-0.18, 0.18) * size.h));
        impact(cx, cy, step);
        if ([7, 12, 17].includes(step)) hole(cx, cy, step);
        glitches(step);
        shake(step);
        glassSound(step);
        if (step >= 10 && Math.random() < 0.45) glitchSound();
        if (step >= STEPS) lastAct();
    };

    // Counted: clicks on the background only (not the menu, the taskbar, a window or the fake virus)
    document.addEventListener(
        "click",
        (event) => {
            if (busy || document.querySelector(".windows__bg")) return;
            if (document.getElementById("root")?.classList.contains("is-drawing")) return; // (drawing in Paint: releasing the mouse is not a click)
            const { target } = event;
            if (!(target instanceof Element)) return;
            if (target.closest("dialog, .xp-virus, .xp-crack, .xp-menu, .xp-taskbar, .xp-xmas, .raid-battle, .raid-modal")) return; // (the Raid: its fight and its windows)
            onClick(event.clientX, event.clientY);
        },
        true
    );
})();
