// "Maiakart": an OutRun-style race (pseudo-3D road made of DOM strips), adapted
// from arcs' CodePen "OutRun" (aGzNKY). Mobile first: the road is drawn at a fixed
// logical size and scaled to the window; the HUD is plain responsive HTML; on
// touch screens the pad (steer, gas, brake) sits under the road. The keyboard
// (arrows) still works. Styles in css/kart.css.
(() => {
    "use strict";

    const DIR = "../ressources/kart/"; // relative to index.html
    const ASSETS = {
        COLOR: {
            // (one tone each: no alternation from one block to the next, so nothing flickers at speed)
            TAR: ["#9a979b", "#9a979b"],
            RUMBLE: ["#9a979b", "#9a979b"], // (the same as the tar: no white edge under or beside the road)
            GRASS: ["#ecdacb", "#ecdacb"],
        },
        IMAGE: {
            TREE: { src: `${DIR}game/tree.png`, width: 132, height: 192 },
            HERO: { src: `${DIR}Maiakart.png`, width: 150, height: 150 },
            CAR: { src: `${DIR}game/car04.png`, width: 50, height: 36 },
            FINISH: { src: `${DIR}game/finish.png`, width: 339, height: 180, offset: -0.5 },
            SKY: { src: `${DIR}game/cloud.jpg` },
        },
        AUDIO: {
            theme: `${DIR}game/theme.mp3`,
            engine: `${DIR}game/engine.wav`,
            honk: `${DIR}game/honk.wav`,
            beep: `${DIR}game/beep.wav`,
        },
    };

    // ---------- Voices ----------
    // One of them, at random, at these moments (files of ressources/sounds):
    //   start   just after the countdown
    //   hit     just after a vehicle is touched
    // To add one, put the file in ressources/sounds and write its name here.
    const VOICE_DIR = "../ressources/sounds/";
    const VOICE_VOLUME = 0.5; // of the voices
    const SOUND_VOLUME = { honk: 0.3, engine: 0.5 }; // of the other sounds (1 when not listed here)
    const VOICES = {
        start: ["voiturekivavite.mp3", "elleestparfaite.mp3", "amourdevoiture.mp3", "conduitsportiveagressive.mp3"],
        hit: [
            "jamaistué.mp3", "gpastouché.mp3", "psy.mp3", "levent.mp3", "conduitesportive.mp3", "pardon.mp3",
            "changement.mp3", "concoursdecirconstances.mp3", "maitreduvehicule.mp3", "letemps.mp3", "jsprouler.mp3",
            "ilapaniké.mp3", "compliké.mp3", "çapasse.mp3", "bzlavoiture.mp3", "enpleinmilieu.mp3",
        ],
    };

    // ---------- Helpers ----------
    const pad = (value, size, char = "0") => String(Math.floor(Math.abs(value))).padStart(size, char);
    const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
    const timestamp = () => Date.now();
    const accelerate = (v, acceleration, dt) => v + acceleration * dt;
    const isCollide = (x1, w1, x2, w2) => (x1 - x2) ** 2 <= (w2 + w1) ** 2;
    const rand = (min, max) => (Math.random() * (max - min) + min) | 0;
    const randomProperty = (obj) => {
        const keys = Object.keys(obj);
        return obj[keys[(keys.length * Math.random()) << 0]];
    };
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    function drawQuad(element, layer, color, x1, y1, w1, x2, y2, w2, grow = 0) {
        const style = element.style;
        style.zIndex = layer;
        style.background = color;
        style.top = y2 - grow + "px"; // (grow: the tar goes 1 px above the white edge below it, so the edge does not show through a seam)
        style.left = x1 - w1 / 2 - w1 + "px";
        style.width = w1 * 3 + "px";
        style.height = y1 - y2 + 1 + grow + "px"; // (1 px more: it goes under the next block, so no dark seam shows between two blocks)
        const leftOffset = w1 + x2 - x1 + Math.abs(w2 / 2 - w1 / 2);
        style.clipPath = `polygon(${leftOffset}px 0, ${leftOffset + w2}px 0, 66.66% 100%, 33.33% 100%)`;
    }

    // ---------- Sounds (Web Audio, like the original) ----------
    class GameAudio {
        constructor() {
            const Context = window.AudioContext || window.webkitAudioContext;
            this.ctx = Context ? new Context() : null;
            this.files = {};
            this.levels = { music: 1, effects: 1 }; // set by the sound buttons (0..1)
            window.BeyzoneXmas?.setGame(true); // (Christmas mode: the song starts over for the game, the snow and the lights of the desktop stop)
            this.destination = null; // the effects and the voices
            this.musicBus = null; // the music
            this.ready = false;
            if (!this.ctx) return;
            this.destination = this.ctx.createGain();
            this.destination.connect(this.ctx.destination);
            this.musicBus = this.ctx.createGain();
            this.musicBus.connect(this.ctx.destination);
            // the browser lets sound start after a tap or a key press
            this.armed = !!navigator.userActivation?.hasBeenActive;
            this.applyLevels();
            const unlock = () => {
                this.resume();
                this.armed = true;
                this.applyLevels();
                removeEventListener("pointerdown", unlock);
                removeEventListener("keydown", unlock);
            };
            addEventListener("pointerdown", unlock);
            addEventListener("keydown", unlock);
            this.unlock = unlock;
            // the voices (a few seconds each): loaded behind the title screen
            this.lastVoice = {};
            for (const [group, names] of Object.entries(VOICES)) {
                for (const name of names) this.load(VOICE_DIR + encodeURIComponent(name), "voice:" + name, () => {});
            }
            this.load(ASSETS.AUDIO.theme, "theme", () => {
                // in Christmas mode the Christmas song is the music of the game (see js/xmas.js)
                if (this.closed || window.BeyzoneXmas?.active()) return;
                const source = this.ctx.createBufferSource();
                source.buffer = this.files.theme;
                const gain = this.ctx.createGain();
                gain.gain.value = 0.2;
                source.connect(gain);
                gain.connect(this.musicBus);
                source.loop = true;
                source.start(0);
                this.theme = source;
            });
        }

        applyLevels() {
            if (this.destination) this.destination.gain.value = this.armed ? this.levels.effects : 0;
            if (this.musicBus) this.musicBus.gain.value = this.armed ? this.levels.music : 0;
        }

        // the sound buttons: the level (0..1) of the music, of the effects
        setMusic(level) {
            this.levels.music = level;
            window.BeyzoneXmas?.setScale(level); // (the Christmas song, if it is on, follows the slider)
            this.applyLevels();
        }

        setEffects(level) {
            this.levels.effects = level;
            this.applyLevels();
        }

        resume() {
            if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
        }

        play(key, pitch) {
            if (!this.ctx || !this.files[key]) return;
            const source = this.ctx.createBufferSource();
            source.buffer = this.files[key];
            const level = SOUND_VOLUME[key] ?? 1;
            if (level === 1) {
                source.connect(this.destination);
            } else {
                const gain = this.ctx.createGain();
                gain.gain.value = level;
                source.connect(gain);
                gain.connect(this.destination);
            }
            if (pitch) source.detune.value = pitch;
            source.start(0);
        }

        // A voice of the group, at random (never twice in a row), over the game
        // sounds; it cuts the one still speaking
        say(group) {
            if (!this.ctx || this.closed) return;
            const ready = VOICES[group].filter((name) => this.files["voice:" + name]);
            if (!ready.length) return;
            const others = ready.filter((name) => name !== this.lastVoice[group]);
            const pool = others.length ? others : ready;
            const name = pool[Math.floor(Math.random() * pool.length)];
            this.lastVoice[group] = name;
            this.hush();
            const source = this.ctx.createBufferSource();
            source.buffer = this.files["voice:" + name];
            const gain = this.ctx.createGain();
            gain.gain.value = VOICE_VOLUME;
            source.connect(gain);
            gain.connect(this.destination);
            source.start(0);
            this.voice = source;
        }

        // The boost of a graze: a rising tone and a whoosh; the higher the combo, the higher the pitch
        boost(combo) {
            if (!this.ctx || this.closed || !this.destination) return;
            const ctx = this.ctx;
            const now = ctx.currentTime;
            const up = 1 + Math.min(combo - 1, 8) * 0.07;
            const tone = ctx.createOscillator();
            const toneGain = ctx.createGain();
            const filter = ctx.createBiquadFilter();
            tone.type = "sawtooth";
            tone.frequency.setValueAtTime(180 * up, now);
            tone.frequency.exponentialRampToValueAtTime(950 * up, now + 0.22);
            filter.type = "lowpass";
            filter.frequency.value = 2600;
            toneGain.gain.setValueAtTime(0.0001, now);
            toneGain.gain.exponentialRampToValueAtTime(0.16, now + 0.04);
            toneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
            tone.connect(filter);
            filter.connect(toneGain);
            toneGain.connect(this.destination);
            tone.start(now);
            tone.stop(now + 0.45);
            const length = Math.floor(ctx.sampleRate * 0.5);
            const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
            const wind = ctx.createBufferSource();
            const windFilter = ctx.createBiquadFilter();
            const windGain = ctx.createGain();
            wind.buffer = buffer;
            windFilter.type = "bandpass";
            windFilter.Q.value = 0.9;
            windFilter.frequency.setValueAtTime(500, now);
            windFilter.frequency.exponentialRampToValueAtTime(3800 * up, now + 0.3);
            windGain.gain.setValueAtTime(0.0001, now);
            windGain.gain.exponentialRampToValueAtTime(0.5, now + 0.08);
            windGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
            wind.connect(windFilter);
            windFilter.connect(windGain);
            windGain.connect(this.destination);
            wind.start(now);
        }

        // the voice stops (a new race)
        hush() {
            try {
                this.voice?.stop();
            } catch {}
            this.voice = null;
        }

        load(src, key, callback) {
            if (!this.ctx) return;
            fetch(src)
                .then((response) => response.arrayBuffer())
                .then((data) => this.ctx.decodeAudioData(data))
                .then((buffer) => {
                    this.files[key] = buffer;
                    callback();
                })
                .catch(() => {}); // no sound is better than no game
        }

        close() {
            this.closed = true;
            window.BeyzoneXmas?.setGame(false);
            removeEventListener("pointerdown", this.unlock);
            removeEventListener("keydown", this.unlock);
            try {
                this.theme?.stop();
            } catch {}
            this.ctx?.close().catch(() => {});
        }
    }

    // ---------- Constants of the road ----------
    const LW = 640; // logical width of the road picture on a phone
    const MAX_SCALE = 1.1;
    const MAX_HEIGHT = 780; // logical height of the picture, at most (about a computer screen)
    const roadW = 4000;
    const segL = 200;
    const LINE_DEPTH = 270; // distance of the first line of the road from the camera (the line where the vehicles are met)
    const camD = 0.2;
    const H = 1500;
    const N = 70;

    const maxSpeed = 200;
    const accel = 38;
    const breaking = -80;
    const decel = -40;
    const maxOffSpeed = 40;
    const offDecel = -70;
    const enemySpeed = 8;
    const hitSpeed = 20;
    const LANE = { A: -2.3, B: -0.5, C: 1.2 };
    const mapLength = 15000;
    // The hitbox of the kart is one vehicle wide (isCollide: 0.5 each side) and the lanes are counted in widths of vehicle:
    // a vehicle on the line of the player is CAR.width * scale * roadW * halfWidth / 265 wide (see drawSprite), and a step of
    // playerX moves the road by scale * roadW * halfWidth: so one unit of playerX is 265 / CAR.width widths of vehicle, on any screen.
    const LATERAL = 265 / ASSETS.IMAGE.CAR.width;
    // Half the width of the hitbox of the kart, in widths of vehicle (0.5 = as wide as a vehicle). Small: the kart is drawn as wide
    // as its hitbox, so the road ahead can be seen above it
    const PLAYER_HALF = 0.2;
    // The picture of the kart (1024 px) is drawn so that its rear wheels, which are its widest part (HERO_BOX), are exactly the
    // limits of the hitbox, whatever the size of the screen
    const HERO_BOX = { size: 1024, left: 0, right: 1012 };
    // [position on the road, lane] of the other vehicles at the start: drawn again for each race.
    // CAR_COUNT vehicles, one group (a vehicle alone, or two abreast) in each slice of the road, a lane at random.
    // The first row is FIRST_ROW lines ahead of the player (never on top of him or behind him), and two rows
    // of vehicles are always at least ROW_GAP lines apart: a pair has room around it.
    const CAR_COUNT = 7;
    const PAIR_CHANCE = 1 / 4; // the chance of two vehicles abreast (at the start, and each time one comes back)
    const FIRST_ROW = 12; // lines between the player and the nearest vehicle at the start
    const ROW_GAP = 6; // lines between two rows of vehicles, at least
    const ringGap = (a, b) => Math.abs(((a - b + N * 1.5) % N) - N / 2); // (distance on the ring of the road)
    const otherLane = (lane) => {
        const others = Object.values(LANE).filter((value) => value !== lane);
        return others[Math.floor(Math.random() * others.length)];
    };
    const randomStartCars = () => {
        const lanes = Object.values(LANE);
        // the groups: 1 or 2 vehicles (never more than two abreast)
        const groups = [];
        for (let left = CAR_COUNT; left > 0; ) {
            const size = left >= 2 && Math.random() < PAIR_CHANCE ? 2 : 1;
            groups.push(size);
            left -= size;
        }
        const slice = (N - 4 - FIRST_ROW) / groups.length; // (at least ROW_GAP + 1 for 7 groups)
        const places = [];
        groups.forEach((size, g) => {
            const row = Math.floor(FIRST_ROW + g * slice + Math.random() * Math.max(0, slice - ROW_GAP));
            const first = lanes[Math.floor(Math.random() * lanes.length)];
            places.push([row, first]);
            if (size === 2) places.push([row, otherLane(first)]);
        });
        return places;
    };
    // Points lost for each vehicle touched: the faster, the more
    const HIT_MIN = 500; // at 100 km/h or less
    const HIT_MAX = 2000; // at full speed
    const HIT_SLOW = 100; // km/h
    const hitPenalty = (kmh) => Math.round(HIT_MIN + (HIT_MAX - HIT_MIN) * clamp((kmh - HIT_SLOW) / (maxSpeed - HIT_SLOW), 0, 1));
    // the amount goes from green (lightest) to purple (heaviest)
    const hitColour = (points) => `hsl(${Math.round(130 + 155 * ((points - HIT_MIN) / (HIT_MAX - HIT_MIN)))} 85% 45%)`;
    // Boost: passing very close to the side of a vehicle (without touching it) gives a short boost; successive grazes make a combo
    const BOOST_SPEED = 225; // km/h reached at once when already at the top speed
    const BOOST_ADD = 25; // below the top speed: this is added to the speed, up to the top speed (190 km/h: +10, 200 km/h)
    const BOOST_TIME = 0.2; // s held at that speed
    const BOOST_GLIDE = 21; // km/h lost per second afterwards, down to the top speed (about 1.2 s)
    const GRAZE = 0.3; // how far beyond the touch a pass still counts as a graze (a vehicle touched is at 1)
    const GRAZE_POINTS = 100; // points won for a vehicle grazed, plus this much more for each combo level (x1: 100, x2: 200, x3: 300…)
    const GRAZE_PAUSE = 1.5; // s before the same vehicle can give another boost
    const COMBO_WINDOW = 3; // s to graze again to keep the combo
    const HIT_PAUSE = 1.5; // s: a vehicle touched stays touched for this long
    const FRAME = 1000 / 25; // ms, the original runs at 25 images a second

    // a random course made of curves and hills, ending with the finish line
    function genMap() {
        const map = [];
        // always the same length (the shortest the circuits ever had): the last section stops exactly at mapLength
        for (let i = 0; i < mapLength; ) {
            let to = i + rand(300, 600);
            if (to > mapLength - 150) to = mapLength; // (never a tiny last section)
            const section = { from: i, to };
            const randHeight = rand(-5, 5);
            const randCurve = rand(5, 30) * (Math.random() >= 0.5 ? 1 : -1);
            const randInterval = rand(20, 40);
            if (Math.random() > 0.9) Object.assign(section, { curve: () => randCurve, height: () => randHeight });
            else if (Math.random() > 0.8) Object.assign(section, { curve: () => 0, height: (n) => Math.sin(n / randInterval) * 1000 });
            else if (Math.random() > 0.8) Object.assign(section, { curve: () => 0, height: () => randHeight });
            else Object.assign(section, { curve: () => randCurve, height: () => 0 });
            map.push(section);
            i = to < mapLength ? to + rand(0, 50) : to;
        }
        map.push({ from: mapLength, to: mapLength + N, curve: () => 0, height: () => 0, special: ASSETS.IMAGE.FINISH });
        map.push({ from: Infinity });
        return map;
    }

    // ---------- DOM helper ----------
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
        let frameId = 0;
        let width = LW;
        let halfWidth = LW / 2;
        let height = 400;
        let horizon = 200; // y of the horizon, and how far the road goes down from it (see resize)
        let groundK = 200;

        // ---------- Markup ----------
        const road = h("div", { class: "kk__road" });
        const cloud = h("div", { class: "kk__cloud" });
        const hero = h("div", { class: "kk__hero" });
        road.append(cloud, hero);
        hero.append(h("div", { class: "kk__hat" })); // (a Santa hat, shown in Christmas mode: css/xmas.css)

        const time = h("b", {}, "000");
        const score = h("b", {}, "00000000");
        const lap = h("b", {}, `0'00"000`);
        const hitFlash = h("div", { class: "kk__hit", hidden: true });
        const boostText = h("div", { class: "kk__boost", hidden: true });
        const speedFx = h("div", { class: "kk__speed", "aria-hidden": "true" }); // the lines of speed on the edges of the screen
        const tacho = h("div", { class: "kk__tacho" }, "0");
        const hud = h(
            "div",
            { class: "kk__hud" },
            h("span", { class: "kk__chip kk__chip--time", "data-label": "TIME" }, time),
            h("span", { class: "kk__chip kk__chip--score", "data-label": "SCORE" }, score),
            h("span", { class: "kk__chip kk__chip--lap", "data-label": "LAP" }, lap)
        );

        const text = h("p", { class: "kk__text blink", role: "status" }, "INSERT COIN");
        const saved = h("p", { class: "kk__saved", role: "status", hidden: true });
        const highscore = h("ol", { class: "kk__scores", "aria-label": "Meilleurs temps" });
        const coin = h("button", { type: "button", class: "kk__coin", onclick: () => insertCoin() }, "Toucher pour jouer");
        const home = h("div", { class: "kk__home" }, h("h2", {}, "Maiakart"), text, saved, coin, highscore);

        // Sounds: a button (with a slider) for the music, another for the effects; and replay
        const volume = window.BeyzoneVolume.create({
            onMusic: (level) => audio.setMusic(level),
            onEffects: (level) => audio.setEffects(level),
        });
        const replayButton = h("button", {
            type: "button",
            class: "kk__tool kk__tool--restart",
            "aria-label": "Recommencer la course",
            onclick: () => replay(),
        }, window.BeyzoneVolume.icon("restart"));
        const tools = h("div", { class: "kk__tools" }, ...volume.nodes, replayButton);

        const view = h("div", { class: "kk__view" }, road, speedFx, hud, tacho, hitFlash, boostText, home, tools);

        // Pad: held buttons set the same flags as the arrow keys
        const KEYS = {};
        const hold = (label, code, extra = "") => {
            const press = (on) => (event) => {
                event.preventDefault();
                KEYS[code] = on;
                pressed.classList.toggle("is-down", on);
                if (on) pressed.setPointerCapture?.(event.pointerId);
            };
            const pressed = h("button", {
                type: "button",
                class: `kk__key ${extra}`.trim(),
                "aria-label": label.aria,
                onpointerdown: press(true),
                onpointerup: press(false),
                onpointercancel: press(false),
                onlostpointercapture: press(false),
                oncontextmenu: (event) => event.preventDefault(),
            }, label.text);
            return pressed;
        };
        const pad_ = h(
            "div",
            { class: "kk__pad" },
            h("div", { class: "kk__steer" },
                hold({ text: "◀", aria: "Tourner à gauche" }, "ArrowLeft"),
                hold({ text: "▶", aria: "Tourner à droite" }, "ArrowRight")),
            h("div", { class: "kk__pedals" },
                hold({ text: "FREIN", aria: "Freiner" }, "ArrowDown", "kk__key--brake"),
                hold({ text: "GAZ", aria: "Accélérer" }, "ArrowUp", "kk__key--gas"))
        );
        const guide = h(
            "p",
            { class: "kk__guide" },
            h("span", {}, h("kbd", {}, "←"), h("kbd", {}, "→"), "ou", h("kbd", {}, "Q"), h("kbd", {}, "D"), "diriger"),
            h("span", {}, h("kbd", {}, "↑"), h("kbd", {}, "↓"), "ou", h("kbd", {}, "Z"), h("kbd", {}, "S"), "accélérer / freiner")
        );

        const root = h("div", { class: "kk" }, view, pad_, guide);
        container.append(root);

        // ---------- State ----------
        const highscores = [];
        const audio = new GameAudio();
        volume.sync();
        let then = timestamp();
        let penalty = 0; // points lost by touching vehicles
        let grazes = 0; // vehicles grazed
        let grazePoints = 0; // the points they gave
        let hits = 0;
        let flashTimer = 0;
        let boostTimer = 0;
        let boostLeft = 0; // s of the boost still held
        let boostTo = 0; // km/h held during the boost
        let boostFx = 0; // 1 at a boost, back to 0 in about a second: the lines of speed
        let maxCombo = 0; // the best combo of the race
        let combo = 0; // grazes in a row
        let comboLeft = 0; // s left to graze again
        let pairWith = null; // the vehicle that has just come back and whose twin is the next one to come back
        let inGame, start, playerX, speed, scoreVal, pos, cloudOffset, sectionProg, mapIndex, countDown;
        const lines = [];
        const cars = [];
        let map = genMap(); // drawn again at each race (see reset)

        class Line {
            constructor() {
                this.x = this.y = this.z = 0;
                this.X = this.Y = this.W = 0;
                this.curve = 0;
                this.scale = 0;
                this.elements = [];
                this.special = null;
            }
            project(camX, camY, camZ) {
                this.scale = camD / (this.z - camZ);
                this.X = (1 + this.scale * (this.x - camX)) * halfWidth;
                this.Y = Math.ceil(horizon - this.scale * (this.y - camY) * groundK);
                this.W = this.scale * roadW * halfWidth;
            }
            clearSprites() {
                for (const e of this.elements) e.style.background = "transparent";
            }
            drawSprite(depth, layer, sprite, offset) {
                let destX = this.X + this.scale * halfWidth * offset;
                let destY = this.Y + 4;
                const destW = (sprite.width * this.W) / 265;
                const destH = (sprite.height * this.W) / 265;
                destX += destW * offset;
                destY += destH * -1;
                const obj = layer instanceof Element ? layer : this.elements[layer + 6];
                const style = obj.style;
                style.background = `url('${sprite.src}') no-repeat`;
                style.backgroundSize = `${destW}px ${destH}px`;
                style.left = destX + "px";
                style.top = destY + "px";
                style.width = destW + "px";
                style.height = destH + "px";
                style.zIndex = depth;
            }
        }

        // ---------- Size: the road is drawn at LW wide and scaled to the window ----------
        const resize = () => {
            const cw = view.clientWidth;
            const ch = view.clientHeight;
            if (!cw || !ch) return;
            // The road fills the window. Up to ~700 px wide it is shrunk to fit LW
            // wide; on a large screen the picture is enlarged a little (at most
            // 1.1x) and shows more of the landscape instead.
            let scale = Math.min(cw / LW, MAX_SCALE);
            height = Math.round(ch / scale);
            if (height < 300) {
                height = 300;
                scale = ch / height;
            }
            // a tall window (a phone) is not given more sky: the picture is never taller than on a computer screen
            // (so the horizon, the road and the kart are seen from the same point of view), and it is enlarged to fill the window
            if (height > MAX_HEIGHT) {
                height = MAX_HEIGHT;
                scale = ch / height;
            }
            // the horizon is in the middle of a computer screen; on a tall window (a phone) it goes up, to show more road and less sky
            // (the first line of the road stays where it was, at the bottom of the picture)
            horizon = height * clamp(0.5 - (ch / cw - 1.1) * 0.34, 0.18, 0.5);
            groundK = (height * 1.055 - horizon) / 1.11;
            // On a tall window the picture is drawn wider than the window and only its middle is shown (the sides are cut):
            // the vehicles and the kart are as large as on a computer screen, the road fills the window
            const zoom = clamp(1 + (ch / cw - 1.1) * 1.0, 1, 2);
            const shown = cw / scale;
            width = Math.round(shown * zoom);
            halfWidth = width / 2;
            road.style.width = `${width}px`;
            road.style.height = `${height}px`;
            road.style.transform = `scale(${scale}) translateX(${-(width - shown) / 2}px)`;
            // the kart is as wide as its hitbox: PLAYER_HALF * 2 widths of vehicle on the line of the player (on the screen, in the units of the road)
            const hitWidth = (PLAYER_HALF * 2 * ASSETS.IMAGE.CAR.width * (camD / LINE_DEPTH) * roadW * halfWidth) / 265;
            const heroSize = (hitWidth * HERO_BOX.size) / (HERO_BOX.right - HERO_BOX.left);
            hero.style.width = `${heroSize}px`;
            hero.style.height = `${heroSize}px`;
            hero.style.top = `${height - heroSize - 14}px`;
            hero.style.left = `${halfWidth - (heroSize * (HERO_BOX.left + HERO_BOX.right)) / 2 / HERO_BOX.size}px`; // (the middle of the wheels in the middle of the screen)
        };
        const observer = new ResizeObserver(resize);
        observer.observe(view);

        // ---------- Controls ----------
        const GAME_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);
        const ALIAS = { z: "ArrowUp", q: "ArrowLeft", s: "ArrowDown", d: "ArrowRight" }; // ZQSD like the arrows
        const keyUpdate = (event) => {
            const letter = ALIAS[event.key?.toLowerCase()];
            if (letter && event.type === "keydown" && (!inGame || event.ctrlKey || event.metaKey || event.altKey)) return; // (the letters only belong to the game during a race)
            const code = letter || event.code;
            if (!GAME_KEYS.has(code) || event.target.closest?.("input:not(.kk__slider), textarea, select")) return;
            event.preventDefault();
            KEYS[code] = event.type === "keydown";
        };
        addEventListener("keydown", keyUpdate);
        addEventListener("keyup", keyUpdate);

        // 3, 2, then the race starts
        let starting = false;
        let run = 0; // a new start cancels the countdown of the previous one
        const insertCoin = async () => {
            if (inGame || starting) return;
            starting = true;
            const mine = ++run;
            audio.resume();
            coin.hidden = true;
            text.classList.remove("blink");
            text.textContent = "3";
            audio.play("beep");
            await sleep(1000);
            if (!alive || mine !== run) return;
            text.textContent = "2";
            audio.play("beep");
            await sleep(1000);
            if (!alive || mine !== run) return;
            reset();
            road.style.opacity = 1;
            root.classList.add("is-playing");
            api()?.rpc("kart_start").then(({ error }) => error && console.error("[Beyzone] Maiakart :", error.message), () => {});
            audio.play("beep", 500);
            audio.say("start");
            inGame = true;
            starting = false;
        };

        // Starts again from the 3, 2 countdown, whatever the state of the race
        const replay = () => {
            audio.hush();
            run++;
            starting = false;
            inGame = false;
            reset();
            insertCoin();
        };

        // ---------- Game loop ----------
        const updateHighscore = () => {
            highscore.replaceChildren(
                ...highscores.slice(0, 6).map((entry, i) => h("li", {}, `${pad(i + 1, 2)}. ${entry}`))
            );
        };

        // The result is kept by the database: score and time of the race
        const api = () => window.BEYZONE_DB;
        const save = async (finalScore, ms, won) => {
            saved.hidden = false;
            if (!api()) {
                saved.textContent = "Résultat non enregistré (hors ligne)";
                return;
            }
            saved.textContent = "Enregistrement…";
            try {
                const { data, error } = await api().rpc("kart_finish", {
                    score: finalScore,
                    time_ms: ms,
                    hits,
                    finished: won,
                    grazes,
                    graze_points: grazePoints,
                    max_combo: maxCombo,
                });
                if (error) throw new Error(error.message);
                if (alive) {
                    // the ranking is made on the best time of a finished race
                    const best = data.bestTime != null ? new Date(data.bestTime) : null;
                    saved.textContent = best
                        ? `Enregistré · record : ${best.getUTCMinutes()}'${pad(best.getUTCSeconds(), 2)}"${pad(best.getUTCMilliseconds(), 3)}`
                        : "Enregistré · pas encore d'arrivée";
                }
            } catch (error) {
                console.error("[Beyzone] Maiakart : résultat refusé :", error.message);
                if (alive) saved.textContent = "Résultat non enregistré";
            }
        };

        const finish = (won) => {
            const finalScore = Math.max(0, Math.floor(scoreVal - penalty + grazePoints));
            const ms = timestamp() - start;
            root.classList.remove("is-playing");
            road.style.opacity = 0.4;
            text.textContent = won ? `FINISH ${lap.textContent}` : "TIME UP";
            score.textContent = pad(finalScore, 8);
            save(finalScore, ms, won);
            if (won && hits === 0) document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "conduite" } })); // (achievements.js)
            coin.textContent = "Rejouer";
            coin.hidden = false;
            if (won) {
                highscores.push(lap.textContent);
                highscores.sort();
                updateHighscore();
            }
            inGame = false;
            starting = false;
        };

        function update(step) {
            const before = (pos / segL) | 0; // the line the player was on: the ones crossed since are tested (the boost goes over 1 line per image)
            pos += speed;
            while (pos >= N * segL) pos -= N * segL;
            while (pos < 0) pos += N * segL;

            const startPos = (pos / segL) | 0;
            const endPos = (startPos + N - 1) % N;
            const span = (startPos - before + N) % N;
            // the finish line may be jumped over at full speed: every line crossed since the last image is looked at
            const finishCrossed = () => {
                for (let k = span === 0 ? 0 : 1; k <= span; k++) if (lines[(before + k) % N].special) return true;
                return false;
            };
            const passed = (car) => {
                const gap = ((car.pos | 0) - before + N) % N;
                return span === 0 ? gap === 0 : gap > 0 && gap <= span;
            };

            scoreVal += speed * step;
            countDown -= step;
            comboLeft -= step;
            if (comboLeft <= 0) combo = 0;

            // left / right
            playerX -= (lines[startPos].curve / 5000) * step * speed;
            if (KEYS.ArrowRight) {
                hero.style.transform = "rotate(7deg)";
                playerX += 0.007 * step * speed;
            } else if (KEYS.ArrowLeft) {
                hero.style.transform = "rotate(-7deg)";
                playerX -= 0.007 * step * speed;
            } else hero.style.transform = "none";
            playerX = clamp(playerX, -3, 3);

            // speed
            boostFx = Math.max(0, boostFx - step / 1.2);
            if (boostLeft > 0) {
                boostLeft -= step;
                speed = boostTo;
            } else if (speed > maxSpeed) {
                speed = Math.max(maxSpeed, speed - BOOST_GLIDE * step); // back down to the top speed, progressively
            } else {
                if (inGame && KEYS.ArrowUp) speed = accelerate(speed, accel, step);
                else if (KEYS.ArrowDown) speed = accelerate(speed, breaking, step);
                else speed = accelerate(speed, decel, step);
                if (Math.abs(playerX) > 0.55 && speed >= maxOffSpeed) speed = accelerate(speed, offDecel, step);
                speed = clamp(speed, 0, maxSpeed);
            }
            speedFx.style.opacity = inGame ? boostFx.toFixed(2) : "0";

            // course: the new lines at the horizon. At more than 1 line per image (a boost) several lines are crossed:
            // each one is laid out, otherwise the old line of the previous lap stays and makes a step in the road
            const count = Math.max(1, span);
            for (let k = 1; k <= count; k++) {
                const idx = span === 0 ? endPos : (before + k + N - 1) % N;
                const at = scoreVal - (speed * step * (count - k)) / count; // the score at this line
                const current = map[mapIndex];
                const use = current.from < at && current.to > at;
                if (use) sectionProg += (speed * step) / count;
                lines[idx].curve = use ? current.curve(sectionProg) : 0;
                lines[idx].y = use ? current.height(sectionProg) : 0;
                lines[idx].special = null;
                if (current.to <= at) {
                    mapIndex++;
                    sectionProg = 0;
                    lines[idx].special = map[mapIndex].special;
                }
            }

            // win / lose + HUD
            if (!inGame) {
                speed = accelerate(speed, breaking, step);
                speed = clamp(speed, 0, maxSpeed);
            } else if (finishCrossed()) {
                finish(true);
            } else if (countDown <= 0) {
                finish(false);
            } else {
                time.textContent = pad(countDown, 3);
                score.textContent = pad(Math.max(0, scoreVal - penalty + grazePoints), 8);
                tacho.textContent = speed | 0;
                const t = new Date(timestamp() - start);
                lap.textContent = `${t.getMinutes()}'${pad(t.getSeconds(), 2)}"${pad(t.getMilliseconds(), 3)}`;
            }

            if (speed > 0) audio.play("engine", speed * 4);

            cloud.style.backgroundPosition = `${(cloudOffset -= lines[startPos].curve * step * speed * 0.13) | 0}px 0`;

            // other cars
            for (const car of cars) {
                car.pos = (car.pos + enemySpeed * step) % N;
                if ((car.pos | 0) === endPos) {
                    // A vehicle comes back far ahead of the player, never on him or behind him, and never
                    // closer than ROW_GAP lines to another row of vehicles. Each time, one chance in PAIR_CHANCE
                    // that the NEXT one comes back beside it (two abreast, two different lanes): the twin takes the
                    // row the first one has reached by then (if no other vehicle is close to it). Never more than
                    // two abreast, and a twin does not draw again.
                    const twin = pairWith && pairWith !== car ? pairWith : null;
                    pairWith = null;
                    const free = (place, ...ignored) =>
                        cars.every((other) => other === car || ignored.includes(other) || ringGap(other.pos, place) >= ROW_GAP);
                    let place = null;
                    let lane = randomProperty(LANE);
                    if (twin && speed >= 30 && free(twin.pos, twin)) {
                        place = twin.pos;
                        lane = otherLane(twin.lane);
                    } else if (speed >= 30) {
                        // the horizon, or a little nearer if a vehicle is there
                        place = endPos - 2;
                        for (let tries = 0; tries < 8 && !free(place); tries++) place -= 2;
                        if (Math.random() < PAIR_CHANCE) pairWith = car;
                    } else {
                        // slow (or stopped): a place far ahead, at random, on a free row
                        for (let tries = 0; tries < 12 && place === null; tries++) {
                            const candidate = (startPos + FIRST_ROW + 8 + Math.random() * (N - FIRST_ROW - 14)) % N;
                            if (free(candidate)) place = candidate;
                        }
                        place ??= endPos - 2;
                    }
                    car.pos = ((place % N) + N) % N;
                    car.lane = lane;
                }
                car.cool = Math.max(0, (car.cool || 0) - step);
                car.graze = Math.max(0, (car.graze || 0) - step);
                if (passed(car) && isCollide(playerX * LATERAL + LANE.B, PLAYER_HALF, car.lane, 0.5)) {
                    const impactSpeed = speed; // the penalty depends on the speed of the shock
                    speed = Math.min(hitSpeed, speed);
                    boostLeft = 0;
                    boostFx = 0;
                    combo = 0; // (a shock breaks the combo)
                    if (inGame) {
                        audio.play("honk");
                        // one penalty per vehicle touched, not one per image
                        if (!car.cool) {
                            const due = hitPenalty(impactSpeed | 0);
                            // a hit cannot take more than the points you have: the score
                            // goes down to 0 and starts rising again at once
                            const lost = Math.min(due, Math.max(0, Math.floor(scoreVal - penalty + grazePoints)));
                            penalty += lost;
                            hits++;
                            document.dispatchEvent(new CustomEvent("xp:ach-add", { detail: { counter: "crash", amount: 1 } })); // (achievements.js)
                            audio.say("hit");
                            hitFlash.textContent = `-${lost}`;
                            hitFlash.style.color = hitColour(due);
                            hitFlash.hidden = false;
                            clearTimeout(flashTimer);
                            flashTimer = setTimeout(() => (hitFlash.hidden = true), 700);
                        }
                        car.cool = HIT_PAUSE;
                    }
                } else if (inGame && !car.cool && !car.graze && speed >= 60 && passed(car) && isCollide(playerX * LATERAL + LANE.B, PLAYER_HALF, car.lane, 0.5 + GRAZE)) {
                    // a graze: very close to the side of a vehicle, without touching it
                    car.graze = GRAZE_PAUSE;
                    grazes++;
                    combo = comboLeft > 0 ? combo + 1 : 1;
                    comboLeft = COMBO_WINDOW;
                    maxCombo = Math.max(maxCombo, combo);
                    boostLeft = BOOST_TIME;
                    boostTo = speed >= maxSpeed ? BOOST_SPEED : Math.min(speed + BOOST_ADD, maxSpeed); // never above the top speed, except from it
                    boostFx = 1;
                    speed = boostTo;
                    audio.boost(combo);
                    const won = GRAZE_POINTS * combo;
                    grazePoints += won;
                    boostText.textContent = `${combo > 1 ? `BOOST x${combo}` : "BOOST !"} +${won}`;
                    boostText.style.setProperty("--boost", `hsl(${Math.max(20, 190 - (combo - 1) * 28)} 100% 55%)`); // cyan, then yellow, orange, red
                    boostText.style.animation = "none";
                    void boostText.offsetWidth; // (restarts the animation)
                    boostText.style.animation = "";
                    boostText.hidden = false;
                    clearTimeout(boostTimer);
                    boostTimer = setTimeout(() => (boostText.hidden = true), 800);
                }
            }

            // road
            let maxy = height;
            const camH = H + lines[startPos].y;
            let x = 0;
            let dx = 0;
            for (let n = startPos; n < startPos + N; n++) {
                const l = lines[n % N];
                const level = N * 2 - n;

                l.project(playerX * roadW - x, camH, startPos * segL - (n >= N ? N * segL : 0));
                x += dx;
                dx += l.curve;

                l.clearSprites();
                if (n % 10 === 0) l.drawSprite(level, 0, ASSETS.IMAGE.TREE, -2);
                if ((n + 5) % 10 === 0) l.drawSprite(level, 0, ASSETS.IMAGE.TREE, 1.3);
                if (l.special) l.drawSprite(level, 0, l.special, l.special.offset || 0);
                for (const car of cars) if ((car.pos | 0) === n % N) l.drawSprite(level, car.element, car.type, car.lane);
                if (l.Y >= maxy) continue;
                maxy = l.Y;

                const even = ((n / 2) | 0) % 2;
                const grass = ASSETS.COLOR.GRASS[even];
                const rumble = ASSETS.COLOR.RUMBLE[even];
                const tar = ASSETS.COLOR.TAR[even];
                const p = lines[(n - 1) % N];

                drawQuad(l.elements[0], level, grass, width / 4, p.Y, halfWidth + 2, width / 4, l.Y, halfWidth);
                drawQuad(l.elements[1], level, grass, (width / 4) * 3, p.Y, halfWidth + 2, (width / 4) * 3, l.Y, halfWidth);
                drawQuad(l.elements[2], level, rumble, p.X, p.Y, p.W * 1.15, l.X, l.Y, l.W * 1.15);
                drawQuad(l.elements[3], level, tar, p.X, p.Y, p.W, l.X, l.Y, l.W, 2);
                if (!even) {
                    drawQuad(l.elements[4], level, "#f5f2f6", p.X, p.Y, p.W * 0.4, l.X, l.Y, l.W * 0.4);
                    drawQuad(l.elements[5], level, tar, p.X, p.Y, p.W * 0.35, l.X, l.Y, l.W * 0.35);
                }
            }
        }

        function reset() {
            map = genMap(); // a new circuit: curves, hills and length are drawn again
            inGame = false;
            start = timestamp();
            countDown = map[map.length - 2].to / 130 + 10;
            playerX = 0;
            speed = 0;
            scoreVal = 0;
            penalty = 0;
            grazes = 0;
            grazePoints = 0;
            hits = 0;
            boostLeft = 0;
            boostFx = 0;
            combo = 0;
            maxCombo = 0;
            comboLeft = 0;
            boostText.hidden = true;
            saved.hidden = true;
            pos = 0;
            cloudOffset = 0;
            sectionProg = 0;
            mapIndex = 0;
            // the road ahead goes back to flat, without the finish line that may
            // have been laid out when the race is restarted before the end
            for (const line of lines) {
                line.curve = line.y = 0;
                line.special = null;
            }
            // the other vehicles are placed again, differently from the previous race
            pairWith = null;
            const places = randomStartCars();
            cars.forEach((car, i) => {
                car.pos = places[i][0];
                car.lane = places[i][1];
                car.cool = 0;
            });
            hero.style.transform = "none";
            text.textContent = "INSERT COIN";
            text.classList.add("blink");
            coin.textContent = "Toucher pour jouer";
            coin.hidden = false;
            road.style.opacity = 0.4;
            root.classList.remove("is-playing");
        }

        // ---------- Init ----------
        hero.style.backgroundImage = `url('${ASSETS.IMAGE.HERO.src}')`;
        cloud.style.backgroundImage = `url('${ASSETS.IMAGE.SKY.src}')`;
        for (const key of Object.keys(ASSETS.AUDIO)) {
            if (key !== "theme") audio.load(ASSETS.AUDIO[key], key, () => {});
        }

        randomStartCars().forEach(
            ([position, lane]) => {
                const element = h("div", { class: "kk__car" });
                road.append(element);
                cars.push({ pos: position, type: ASSETS.IMAGE.CAR, lane, element });
            }
        );
        for (let i = 0; i < N; i++) {
            const line = new Line();
            line.z = i * segL + LINE_DEPTH;
            for (let j = 0; j < 6 + 2; j++) {
                const element = h("div", { class: "kk__strip" });
                road.append(element);
                line.elements.push(element);
            }
            lines.push(line);
        }

        updateHighscore();
        reset();
        resize();

        (function loop() {
            if (!alive) return;
            frameId = requestAnimationFrame(loop);
            const now = timestamp();
            const delta = now - then;
            if (delta > FRAME) {
                // the whole time elapsed is played, no more: the game runs at the speed of
                // the clock, whatever the screen (the server relies on it to check a result)
                then = now;
                update(Math.min(delta, 100) / 1000); // a long pause does not throw the car away
            }
        })();

        return () => {
            alive = false;
            cancelAnimationFrame(frameId);
            clearTimeout(flashTimer);
            clearTimeout(boostTimer);
            observer.disconnect();
            removeEventListener("keydown", keyUpdate);
            removeEventListener("keyup", keyUpdate);
            volume.destroy();
            audio.close();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Course Maiakart": mount };
})();
