// "par revo." easter egg: confetti from the tag, then fireworks writing GIFOU,
// with their sounds. Started by `xp:party` { x, y } (see desktop.js). One canvas
// that never catches clicks and removes itself when the show is over.
// `xp:party-intent` (pointer over the tag) starts loading the sounds early.
(() => {
    "use strict";

    const WORD = "GIFOU";
    const COLOURS = ["#ffe600", "#ff4da6", "#5cff5c", "#ff8a1f", "#66e0ff"]; // one per letter
    const RISE = 0.7; // seconds for a rocket to go up
    const SPREAD = 0.75; // seconds for the sparks to form the letter
    const FADE_AT = 3.8;
    const END = 5.3;

    const random = (min, max) => min + Math.random() * (max - min);
    let stop = null; // stops the show in progress
    let runs = 0; // changes with each click

    // ---------- sounds ----------
    // Each rocket (so each letter) plays one sound of each kind, picked at random:
    // the launch, the whistle while it climbs, the explosion when the letter opens.
    // To add one, put the file in ressources/sounds and write its name below.
    const SOUND_DIR = "../ressources/sounds/"; // relative to index.html
    const SOUNDS = {
        launch: ["fw_launch.wav"],
        whistle: ["fw_whistle 1.wav", "fw_whistle 2.wav", "fw_whistle 3.wav"],
        boom: ["fw_boom 1.wav", "fw_boom 2.wav", "fw_boom 3.wav", "fw_boom 4.wav", "fw_boom 5.wav", "fw_boom 6.wav"],
    };
    const VOLUME = { launch: 0.5, whistle: 0.4, boom: 0.75 };
    const WAIT_FOR_SOUNDS = 1500; // ms, the show starts without them after that
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let context = null; // plays (created at the first click)
    let decoder = null; // decodes, no click needed
    let prepared = null; // { plan, ready } for the next show
    let playing = [];
    const loaded = new Map(); // file -> { buffer, gain } once decoded
    const loading = new Map(); // file -> promise

    // Only the sounds drawn for a show are downloaded (some weigh over 1 MB)
    const load = (file) => {
        if (!loading.has(file)) {
            loading.set(file, (async () => {
                try {
                    decoder ??= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
                    const response = await fetch(SOUND_DIR + encodeURIComponent(file));
                    if (!response.ok) throw new Error(`erreur ${response.status}`);
                    const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
                    // some files are recorded very quietly: bring each one to the same level
                    let peak = 0;
                    for (let c = 0; c < buffer.numberOfChannels; c++) {
                        for (const sample of buffer.getChannelData(c)) peak = Math.max(peak, Math.abs(sample));
                    }
                    loaded.set(file, { buffer, gain: peak ? 0.9 / peak : 1 });
                } catch (error) {
                    console.warn(`[Beyzone] Son ${file} indisponible :`, error.message);
                    loading.delete(file); // maybe next time
                }
            })());
        }
        return loading.get(file);
    };

    const pick = (list, not) => {
        const choices = list.length > 1 ? list.filter((file) => file !== not) : list;
        return choices[Math.floor(Math.random() * choices.length)];
    };
    const prepare = () => {
        if (prepared) return prepared;
        const booms = [...SOUNDS.boom].sort(() => Math.random() - 0.5); // not twice the same
        const plan = [...WORD].map((_, i) => ({
            launch: pick(SOUNDS.launch),
            whistle: null,
            boom: booms[i % booms.length],
        }));
        plan.forEach((rocket, i) => (rocket.whistle = pick(SOUNDS.whistle, plan[i - 1]?.whistle)));
        const files = [...new Set(plan.flatMap((rocket) => Object.values(rocket)))];
        prepared = { plan, ready: Promise.all(files.map(load)) };
        return prepared;
    };

    // when: AudioContext time. until: cut with a short fade (the whistle ends
    // as the rocket explodes)
    const play = (file, when, kind, pan, until) => {
        const sound = loaded.get(file);
        if (!sound) return;
        const source = context.createBufferSource();
        source.buffer = sound.buffer;
        source.playbackRate.value = random(0.94, 1.06);
        const volume = context.createGain();
        volume.gain.value = VOLUME[kind] * sound.gain;
        source.connect(volume);
        let end = volume;
        if (context.createStereoPanner) { // the letters spread from left to right
            const panner = context.createStereoPanner();
            panner.pan.value = pan;
            volume.connect(panner);
            end = panner;
        }
        end.connect(context.destination);
        source.start(when);
        if (until) {
            volume.gain.setValueAtTime(volume.gain.value, until - 0.12);
            volume.gain.linearRampToValueAtTime(0.0001, until);
            source.stop(until + 0.02);
        }
        playing.push(source);
        source.onended = () => (playing = playing.filter((s) => s !== source));
    };
    const stopSounds = () => {
        for (const source of playing) {
            try { source.stop(); } catch { /* already finished */ }
        }
        playing = [];
    };

    // Where the sparks of each letter go, centred in the upper part of the screen
    const letters = (width, height) => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const font = (size) => `900 ${size}px Tahoma, Arial, sans-serif`;
        const spacing = 0.14; // of the font size

        ctx.font = font(100);
        const natural = [...WORD].reduce((sum, c) => sum + ctx.measureText(c).width + 100 * spacing, 0);
        const size = Math.min((100 * Math.min(width * 0.94, 760)) / natural, height * 0.3);
        const step = Math.max(3.5, size / 17);
        ctx.font = font(size);
        const widths = [...WORD].map((c) => ctx.measureText(c).width);
        let left = (width - widths.reduce((sum, w) => sum + w + size * spacing, -size * spacing)) / 2;
        const top = height * 0.26 - size / 2;

        return [...WORD].map((letter, i) => {
            canvas.width = Math.ceil(widths[i]);
            canvas.height = Math.ceil(size);
            ctx.font = font(size); // reset by the resize
            ctx.textBaseline = "middle";
            ctx.fillText(letter, 0, size / 2);
            const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const points = [];
            for (let y = step / 2; y < canvas.height; y += step) {
                for (let x = step / 2; x < canvas.width; x += step) {
                    if (data[(Math.floor(y) * canvas.width + Math.floor(x)) * 4 + 3] > 128) {
                        points.push([left + x, top + y]);
                    }
                }
            }
            const centre = [left + widths[i] / 2, top + size / 2];
            left += widths[i] + size * spacing;
            return { centre, points, colour: COLOURS[i], radius: step * 0.36, launch: 0.2 + i * 0.18 };
        });
    };

    const start = async ({ x, y }) => {
        stop?.();
        const mine = ++runs;
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        // The sounds are ready (or the show goes on without them)
        let sound = null;
        if (!calm && AudioContext) {
            sound = prepare();
            prepared = null; // the next show draws other sounds
            context ??= new AudioContext();
            context.resume?.();
            await Promise.race([sound.ready, wait(WAIT_FOR_SOUNDS)]);
            if (mine !== runs) return; // clicked again while waiting
        }

        const width = window.innerWidth;
        const height = window.innerHeight;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = document.createElement("canvas");
        canvas.className = "xp-party";
        canvas.setAttribute("aria-hidden", "true");
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        document.body.append(canvas);
        const ctx = canvas.getContext("2d");
        ctx.scale(ratio, ratio);

        const word = letters(width, height);

        // the rockets start at the same moment as the animation
        const playShow = () => {
            const start = context.currentTime + 0.03;
            sound.plan.forEach((rocket, i) => {
                const launch = start + word[i].launch;
                const pan = (i - (word.length - 1) / 2) * 0.3;
                play(rocket.launch, launch, "launch", pan);
                play(rocket.whistle, launch, "whistle", pan, launch + RISE);
                play(rocket.boom, launch + RISE, "boom", pan);
            });
        };

        // confetti thrown up and towards the middle of the screen
        const confetti = calm ? [] : Array.from({ length: 150 }, () => ({
            x,
            y,
            vx: random(-width * 1.1, width * 0.25),
            vy: random(-height * 1.5, -height * 0.4),
            w: random(5, 10),
            h: random(3, 6),
            angle: random(0, Math.PI * 2),
            spin: random(-12, 12),
            colour: `hsl(${random(0, 360)} 95% 60%)`,
        }));

        const dot = (px, py, radius, colour) => {
            ctx.fillStyle = colour;
            ctx.beginPath();
            ctx.arc(px, py, radius, 0, Math.PI * 2);
            ctx.fill();
        };

        let frame = 0;
        let begin = null;
        let last = 0;
        const draw = (now) => {
            if (begin === null) {
                begin = now;
                try {
                    if (sound) playShow();
                } catch (error) { // a sound problem must never stop the fireworks
                    console.warn("[Beyzone] Sons du feu d'artifice :", error.message);
                }
            }
            const time = (now - begin) / 1000;
            const delta = Math.min(0.05, time - last);
            last = time;
            if (time > END) return stop();

            const fade = Math.max(0, Math.min(1, (END - time) / (END - FADE_AT)));
            ctx.clearRect(0, 0, width, height);
            // the sky darkens a little so the colours stand out
            ctx.globalAlpha = Math.min(1, time / 0.5) * fade * 0.55;
            ctx.fillStyle = "#000428";
            ctx.fillRect(0, 0, width, height);

            for (const { centre, points, colour, radius, launch } of word) {
                const t = calm ? FADE_AT : time - launch;
                if (t < 0) continue;
                if (t < RISE) {
                    // rocket going up, with its trail
                    for (let n = 0; n < 8; n++) {
                        const p = Math.max(0, t / RISE - n * 0.035);
                        const rise = 1 - (1 - p) ** 2;
                        ctx.globalAlpha = 1 - n / 8;
                        dot(centre[0], height + (centre[1] - height) * rise, radius * (1.4 - n * 0.1), colour);
                    }
                    continue;
                }
                const progress = Math.min(1, (t - RISE) / SPREAD);
                const out = 1 - (1 - progress) ** 3;
                const drop = Math.max(0, time - FADE_AT) ** 2 * 18; // sparks fall while fading
                points.forEach(([px, py], n) => {
                    const twinkle = 0.75 + 0.25 * Math.sin(time * 14 + n * 1.7);
                    const sx = centre[0] + (px - centre[0]) * out;
                    const sy = centre[1] + (py - centre[1]) * out + drop * (1 + (n % 5) / 4);
                    ctx.globalAlpha = fade * twinkle * 0.25;
                    dot(sx, sy, radius * 2.2, colour); // glow
                    ctx.globalAlpha = fade * twinkle;
                    dot(sx, sy, radius, progress < 0.25 ? "#fff" : colour);
                });
                // flash and flying sparks of the explosion
                if (progress < 1) {
                    ctx.globalAlpha = 1 - progress;
                    for (let n = 0; n < 24; n++) {
                        const angle = (n / 24) * Math.PI * 2;
                        const reach = out * Math.min(width, height) * 0.16;
                        dot(centre[0] + Math.cos(angle) * reach, centre[1] + Math.sin(angle) * reach, radius, colour);
                    }
                }
            }

            for (const piece of confetti) {
                piece.vx *= 1 - 1.6 * delta; // air drag
                piece.vy = piece.vy * (1 - 1.6 * delta) + height * 1.1 * delta;
                piece.x += piece.vx * delta;
                piece.y += piece.vy * delta;
                piece.angle += piece.spin * delta;
                ctx.save();
                ctx.globalAlpha = fade;
                ctx.translate(piece.x, piece.y);
                ctx.rotate(piece.angle);
                ctx.scale(1, Math.cos(piece.angle * 2)); // flutter
                ctx.fillStyle = piece.colour;
                ctx.fillRect(-piece.w / 2, -piece.h / 2, piece.w, piece.h);
                ctx.restore();
            }
            frame = requestAnimationFrame(draw);
        };

        stop = () => {
            stopSounds();
            cancelAnimationFrame(frame);
            canvas.remove();
            stop = null;
        };
        frame = requestAnimationFrame(draw);
    };

    document.addEventListener("xp:party", (event) => start(event.detail));
    // pointer over the tag: the sounds download while the player reaches for it
    document.addEventListener("xp:party-intent", () => {
        if (AudioContext && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) prepare();
    });
})();
