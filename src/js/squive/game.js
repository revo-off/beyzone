// "Maia-squive": cross the roads without being hit (a "Crossy Road" in 3D, Three.js, adapted
// from a CodePen). Mobile first: the 3D scene fills the screen, swipe or tap on it, or use the
// pad under it; on a computer, the arrow keys. Same look as Maiakart (css/kart.css and
// css/squive.css). You are a clown (the wig of the maiaclown sticker, seen from above),
// the cars are pink karts. On the rivers, the logs carry the player (and drown him if he
// falls in the water or is carried off the board). The score is the number of rows crossed,
// multiplied when the player is hit: x10, then a golden line every 50 rows raises it (x20,
// x30... up to x100). A Mega pack lies every 100 rows: taking it gives one to open. Energy
// drinks lie here and there on the grass: taking one stops the time for the vehicles (not the
// logs). The score and the packs are kept by the database (supabase/jeux/squive.sql).
(() => {
    "use strict";

    const THREE_SRC = "js/vendor/three.min.js"; // relative to index.html (loaded when the game opens)
    const STEP = 0.2; // seconds of a step
    // the multiplier of the score: x10, then +10 at each golden line (every 50 rows), up to x100
    const GOLD_EVERY = 50;
    const MAX_ROWS_FOR_LINE = 450; // the last golden line (x100)
    const PACK_EVERY = 100; // a Mega pack every 100 rows
    const CAN_CHANCE = 0.1; // a can of energy drink on 1 grass row in 10
    const FREEZE_SECONDS = 6; // the time stopped by a can
    const multiplierFor = (rows) => Math.min(10 + 10 * Math.floor(rows / GOLD_EVERY), 100);

    const minTileIndex = -8;
    const maxTileIndex = 8;
    const tilesPerRow = maxTileIndex - minTileIndex + 1;
    const tileSize = 42;

    const SOUNDS = "../ressources/sounds/"; // relative to index.html
    const MUSIC = ["clown.mp3", 0.1]; // plays in the background, in a loop
    const DEATH_VOICES = ["levent.mp3", "pardon.mp3", "gpastouché.mp3"]; // one of them, at random, when hit
    // for a death under a vehicle (a car or a truck): these ones join the voices above
    const VEHICLE_VOICES = ["Censureoui.mp3", "bam.mp3", "çadégage.mp3", "banptndeconla.mp3", "pasféexprès1.mp3", "pasféexprès2.mp3", "enpleinmilieu.mp3"];
    const VOICE_VOLUME = 0.5; // of the voices
    const VOICE_VOLUMES = { "gpastouché.mp3": 1 }; // a voice louder than the others (1 = the maximum)

    // The trucks: the colour of the truck, of its cab, and its name (written in white on its sides)
    const TRUCKS = [
        { name: "Mension", color: 0xffd93b, cab: 0xe6b800 }, // yellow
        { name: "Shyy", color: 0xff8fcd, cab: 0xe84aa9 }, // pink
        { name: "Astra", color: 0x9b59d6, cab: 0x7a3fb0 }, // purple
        { name: "Yomi", color: 0x6fcf6f, cab: 0x3fa84a }, // green
        { name: "Cezpia", color: 0x4a90e2, cab: 0x2f6fc0 }, // blue
        { name: "Yoleoic", color: 0xe53935, cab: 0xb71c1c }, // red
        { name: "Corni", color: 0xff9a1f, cab: 0xe06a00 }, // orange
    ];

    const PINKS = [0xff5fb7, 0xff3d9a, 0xe84aa9, 0xff8fcd];
    const WIG = ["#2fce4b", "#27b7ff", "#2f5bff", "#ff3a3a", "#ff9a1f", "#7be23a"]; // the clown wig

    // ---------- Helpers ----------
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
    const randomElement = (array) => array[Math.floor(Math.random() * array.length)];

    // Calls fn once when an audio is over: its "ended" event, or (if the browser does not send it)
    // once its duration has passed, and in any case after `safety` ms
    const afterEnd = (audio, fn, safety) => {
        let done = false;
        const go = () => {
            if (done) return;
            done = true;
            fn();
        };
        audio.addEventListener("ended", go);
        audio.addEventListener("loadedmetadata", () => {
            if (Number.isFinite(audio.duration)) setTimeout(go, audio.duration * 1000 + 80);
        });
        setTimeout(go, safety);
    };

    // three.js is heavy (650 KB): only loaded when the game is opened
    let threePromise = null;
    const loadThree = () => {
        threePromise ??= window.THREE
            ? Promise.resolve(window.THREE)
            : new Promise((resolve, reject) => {
                  const script = h("script", { src: THREE_SRC });
                  script.onload = () => resolve(window.THREE);
                  script.onerror = () => {
                      threePromise = null;
                      reject(new Error("three.js introuvable"));
                  };
                  document.head.append(script);
              });
        return threePromise;
    };

    // ---------- Sounds (synthesized: a few beeps, like an arcade) ----------
    class Sfx {
        constructor() {
            const Context = window.AudioContext || window.webkitAudioContext;
            this.ctx = Context ? new Context() : null;
            this.levels = { music: 1, effects: 1 }; // set by the sound buttons (0..1)
            window.BeyzoneXmas?.setGame(true); // (Christmas mode: the song starts over for the game, the snow and the lights of the desktop stop)
            // the music and the voices are plain audio files
            this.music = new Audio(SOUNDS + MUSIC[0]);
            this.music.loop = true;
            this.music.volume = MUSIC[1];
            this.music.preload = "auto";
            this.voice = null;
            this.lastVoice = null;
            if (!this.ctx) return;
            this.master = this.ctx.createGain();
            this.master.connect(this.ctx.destination);
            const unlock = () => {
                this.resume();
                removeEventListener("pointerdown", unlock);
                removeEventListener("keydown", unlock);
            };
            addEventListener("pointerdown", unlock);
            addEventListener("keydown", unlock);
            this.unlock = unlock;
        }
        resume() {
            if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
        }
        // the music starts with the first game (a tap: the browser lets the sound start)
        playMusic() {
            // in Christmas mode the Christmas song is the music of the game (see js/xmas.js)
            if (window.BeyzoneXmas?.active()) return;
            if (this.music.paused) this.music.play().catch(() => {});
        }
        // a voice at random (never twice in a row), over the other sounds
        say(pool = [...DEATH_VOICES, ...VEHICLE_VOICES]) {
            if (this.levels.effects === 0) return;
            const others = pool.filter((name) => name !== this.lastVoice);
            this.lastVoice = randomElement(others);
            this.voice?.pause();
            this.voice = new Audio(SOUNDS + encodeURIComponent(this.lastVoice));
            this.voice.volume = (VOICE_VOLUMES[this.lastVoice] ?? VOICE_VOLUME) * this.levels.effects;
            this.voice.play().catch(() => {});
        }
        // the sound buttons: the level (0..1) of the music, of the effects (sounds and voices)
        setMusic(level) {
            this.levels.music = level;
            window.BeyzoneXmas?.setScale(level); // (the Christmas song, if it is on, follows the slider)
            this.music.volume = MUSIC[1] * level;
        }
        setEffects(level) {
            this.levels.effects = level;
            if (this.master) this.master.gain.value = level;
            if (this.voice) this.voice.volume = Math.min(1, (VOICE_VOLUMES[this.lastVoice] ?? VOICE_VOLUME) * level);
        }
        tone(from, to, seconds, type = "square", volume = 0.1, delay = 0) {
            if (!this.ctx) return;
            const t0 = this.ctx.currentTime + delay;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(from, t0);
            osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t0 + seconds);
            gain.gain.setValueAtTime(volume, t0);
            gain.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
            osc.connect(gain).connect(this.master);
            osc.start(t0);
            osc.stop(t0 + seconds);
        }
        hop() {
            this.tone(380, 640, 0.09);
        }
        start() {
            [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.09, "square", 0.09, i * 0.08));
        }
        // the time stops: a falling whistle, and a tick when it starts again
        freeze() {
            this.tone(1500, 110, 0.7, "sine", 0.12);
            this.tone(750, 90, 0.6, "triangle", 0.09, 0.05);
        }
        thaw() {
            this.tone(500, 500, 0.06, "square", 0.08);
            this.tone(700, 700, 0.06, "square", 0.08, 0.09);
        }
        bonus() {
            [659, 880, 1175].forEach((f, i) => this.tone(f, f, 0.1, "square", 0.09, i * 0.07));
        }
        crash() {
            this.tone(220, 40, 0.5, "sawtooth", 0.18);
            this.tone(90, 30, 0.6, "square", 0.12, 0.05);
        }
        close() {
            this.closed = true;
            window.BeyzoneXmas?.setGame(false);
            this.music.pause();
            this.voice?.pause();
            removeEventListener("pointerdown", this.unlock);
            removeEventListener("keydown", this.unlock);
            this.ctx?.close().catch(() => {});
        }
    }

    // ---------- The 3D models ----------
    function models(THREE) {
        // Everything that can be shared is made once (geometries, materials, textures): a row of the map is only a few meshes
        // pointing to them, and they are all freed together when the game is closed (dispose, returned at the end)
        const textures = [];
        const canvasTexture = (width, height, draw) => {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            draw(canvas.getContext("2d"), width, height);
            const texture = new THREE.CanvasTexture(canvas);
            texture.generateMipmaps = false; // (a third less memory; the pictures are small on the screen)
            texture.minFilter = THREE.LinearFilter;
            textures.push(texture);
            return texture;
        };
        const geometries = new Map();
        const geo = (key, make) => {
            if (!geometries.has(key)) geometries.set(key, make());
            return geometries.get(key);
        };
        const materials = new Map();
        const mat = (key, make) => {
            if (!materials.has(key)) materials.set(key, make());
            return materials.get(key);
        };
        const boxGeo = (w, d, height) => geo(`b${w},${d},${height}`, () => new THREE.BoxGeometry(w, d, height));
        const planeGeo = (w, height) => geo(`p${w},${height}`, () => new THREE.PlaneGeometry(w, height));
        const lambert = (color, extra = {}) =>
            mat(`l${color}|${Object.entries(extra).join(",")}`, () => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra }));
        const plain = (color, extra = {}) =>
            mat(`m${color}|${Object.entries(extra).join(",")}`, () => new THREE.MeshLambertMaterial({ color, ...extra }));
        const printed = (key, texture) => mat(`t${key}`, () => new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
        const box = (w, d, height, color, x, y, z, shadow = true) => {
            const mesh = new THREE.Mesh(boxGeo(w, d, height), lambert(color));
            mesh.position.set(x, y, z);
            mesh.castShadow = shadow;
            mesh.receiveShadow = shadow;
            return mesh;
        };

        // The clown wig: a ball with six coloured wedges that meet on top (seen from above, like the
        // sticker). The stripes of the texture go around the ball, from pole to pole.
        const wigSide = canvasTexture(96, 16, (g, w, hh) => {
            WIG.forEach((color, i) => {
                g.fillStyle = color;
                g.fillRect((i * w) / 6, 0, w / 6 + 1, hh);
            });
        });

        // Christmas mode (see js/xmas.js): a Santa hat on the clown and snow on the ground
        const xmas = () => !!window.BeyzoneXmas?.active();

        function Player() {
            const player = new THREE.Group();
            // the body, a white shirt with a blue collar
            player.add(box(12, 12, 13, 0xffffff, 0, 0, 6.5));
            player.add(box(13, 13, 3, 0x2f5bff, 0, 0, 12));
            // the face under the wig, the red nose at the front (+y)
            player.add(box(9, 3, 6, 0xf1c9a5, 0, 6, 17));
            const nose = new THREE.Mesh(geo("nose", () => new THREE.SphereGeometry(3, 8, 6)), lambert(0xff2a2a));
            nose.position.set(0, 8.5, 16);
            nose.castShadow = true;
            player.add(nose);
            [-2.6, 2.6].forEach((x) => player.add(box(1.4, 1.4, 1.6, 0x222222, x, 7.6, 18.6, false)));
            // the wig: a ball
            const geometry = geo("wig", () => {
                const ball = new THREE.SphereGeometry(11, 18, 14);
                ball.rotateX(Math.PI / 2); // the poles up and down
                return ball;
            });
            const wig = new THREE.Mesh(geometry, mat("wig", () => new THREE.MeshLambertMaterial({ map: wigSide })));
            wig.position.z = 23;
            wig.castShadow = true;
            wig.receiveShadow = true;
            player.add(wig);
            if (xmas()) {
                // a Santa hat on the wig: a red cone leaning back, a white band and a white bobble
                const cone = new THREE.Mesh(
                    geo("cone", () => {
                        const shape = new THREE.ConeGeometry(8.5, 17, 12);
                        shape.rotateX(Math.PI / 2);
                        shape.translate(0, 0, 8.5);
                        return shape;
                    }),
                    lambert(0xd8202c)
                );
                const band = new THREE.Mesh(geo("band", () => new THREE.TorusGeometry(8.6, 2.4, 6, 16)), lambert(0xffffff));
                const bobble = new THREE.Mesh(geo("bobble", () => new THREE.SphereGeometry(3.2, 8, 6)), lambert(0xffffff));
                bobble.position.set(0, 0, 17);
                const hat = new THREE.Group();
                hat.add(cone, band, bobble);
                hat.position.set(0, -1, 31);
                hat.rotation.x = 0.28; // leaning back
                [cone, band, bobble].forEach((part) => (part.castShadow = true));
                player.add(hat);
            }

            const container = new THREE.Group();
            container.add(player);
            return container;
        }

        // A pink kart (like the one of Maiakart: a low body, big black wheels, an engine and two
        // exhaust pipes at the back, a purple bumper, a driver with brown hair). It goes to +x.
        function Wheel(x, y, radius) {
            const wheel = new THREE.Group();
            const tyre = new THREE.Mesh(geo(`tyre${radius}`, () => new THREE.CylinderGeometry(radius, radius, 7, 12)), lambert(0x1d1d22));
            tyre.castShadow = true;
            const hub = new THREE.Mesh(geo(`hub${radius}`, () => new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, 7.6, 8)), lambert(0xb5bac0));
            wheel.add(tyre, hub);
            wheel.position.set(x, y, radius);
            return wheel;
        }
        function Kart(initialTileIndex, direction, color) {
            const kart = new THREE.Group();
            kart.position.x = initialTileIndex * tileSize;
            if (!direction) kart.rotation.z = Math.PI;

            kart.add(box(56, 26, 5, 0x6b2c91, 0, 0, 7)); // chassis
            kart.add(box(44, 26, 8, color, 2, 0, 12.5)); // body
            kart.add(box(14, 22, 6, color, 24, 0, 10.5)); // nose
            kart.add(box(10, 16, 13, 0xc2307f, -6, 0, 18)); // seat
            kart.add(box(14, 16, 10, 0x9aa0a6, -22, 0, 17)); // engine
            kart.add(box(3, 30, 3, 0x6b2c91, 30, 0, 6)); // purple bumper
            kart.add(box(3, 30, 3, 0x6b2c91, -30, 0, 6));
            [-6, 6].forEach((y) => {
                const pipe = new THREE.Mesh(geo("pipe", () => new THREE.CylinderGeometry(2.8, 2.8, 10, 8)), lambert(0x2b2b30));
                pipe.rotation.z = Math.PI / 2;
                pipe.position.set(-30, y, 14);
                pipe.castShadow = true;
                kart.add(pipe);
            });
            // the driver: a pink suit, brown hair
            kart.add(box(8, 12, 10, 0xff9ad0, -4, 0, 25));
            const hair = new THREE.Mesh(geo("hair", () => new THREE.SphereGeometry(6.5, 8, 6)), lambert(0x6a3a1f));
            hair.position.set(-4, 0, 34);
            hair.castShadow = true;
            kart.add(hair);
            kart.add(box(2, 8, 5, 0xf1c9a5, 0.5, 0, 33, false));
            // the wheels
            kart.add(Wheel(19, -15, 7.5), Wheel(19, 15, 7.5), Wheel(-20, -15, 8.5), Wheel(-20, 15, 8.5));
            return kart;
        }

        // The name of a truck, written on its sides (a texture per truck, kept)
        const truckNames = new Map();
        const truckName = (spec) => {
            if (!truckNames.has(spec.name)) {
                truckNames.set(
                    spec.name,
                    canvasTexture(512, 128, (g, w, hh) => {
                        g.font = "bold 84px system-ui, Arial, sans-serif";
                        g.textAlign = "center";
                        g.textBaseline = "middle";
                        g.fillStyle = "#ffffff"; // (white, without an outline)
                        g.fillText(spec.name, w / 2, hh / 2 + 4);
                    })
                );
            }
            return truckNames.get(spec.name);
        };
        function Truck(initialTileIndex, direction, spec) {
            const truck = new THREE.Group();
            truck.position.x = initialTileIndex * tileSize;
            if (!direction) truck.rotation.z = Math.PI;
            truck.add(box(70, 35, 35, spec.color, -15, 0, 25));
            truck.add(box(30, 30, 30, spec.cab, 35, 0, 20));
            // the name on both sides of the cargo, readable from each side
            const name = truckName(spec);
            [
                { y: -17.7, rotation: [Math.PI / 2, 0, 0] },
                { y: 17.7, rotation: [Math.PI / 2, Math.PI, 0] },
            ].forEach(({ y, rotation }) => {
                const writing = new THREE.Mesh(planeGeo(62, 15.5), printed("truck" + spec.name, name));
                writing.rotation.set(...rotation);
                writing.position.set(-15, y, 26);
                truck.add(writing);
            });
            truck.add(box(2, 24, 10, 0xdff4ff, 50.5, 0, 26, false)); // windscreen
            [37, 5, -35].forEach((x) => {
                const wheel = new THREE.Mesh(boxGeo(12, 33, 12), lambert(0x333333));
                wheel.position.set(x, 0, 6);
                truck.add(wheel);
            });
            return truck;
        }

        function Grass(rowIndex) {
            const grass = new THREE.Group();
            grass.position.y = rowIndex * tileSize;
            const section = (color) => new THREE.Mesh(boxGeo(tilesPerRow * tileSize, tileSize, 3), plain(color));
            const snow = xmas();
            const middle = section(snow ? 0xf4f8ff : 0xbaf455);
            middle.receiveShadow = true;
            const left = section(snow ? 0xdce6f2 : 0x99c846);
            left.position.x = -tilesPerRow * tileSize;
            const right = section(snow ? 0xdce6f2 : 0x99c846);
            right.position.x = tilesPerRow * tileSize;
            grass.add(middle, left, right);
            return grass;
        }

        function Road(rowIndex) {
            const road = new THREE.Group();
            road.position.y = rowIndex * tileSize;
            const section = (color) => new THREE.Mesh(planeGeo(tilesPerRow * tileSize, tileSize), plain(color));
            const middle = section(0x454a59);
            middle.receiveShadow = true;
            const left = section(0x393d49);
            left.position.x = -tilesPerRow * tileSize;
            const right = section(0x393d49);
            right.position.x = tilesPerRow * tileSize;
            road.add(middle, left, right);
            return road;
        }

        function Tree(tileIndex, height) {
            const tree = new THREE.Group();
            tree.position.x = tileIndex * tileSize;
            tree.add(box(15, 15, 20, 0x4d2926, 0, 0, 10, false));
            const crown = box(30, 30, height, 0x7aa21d, 0, 0, height / 2 + 20);
            tree.add(crown);
            if (xmas()) tree.add(box(32, 32, 4, 0xffffff, 0, 0, height + 22, false)); // snow on the crown
            return tree;
        }

        // A river: the water is below the banks
        function Water(rowIndex) {
            const water = new THREE.Group();
            water.position.y = rowIndex * tileSize;
            const section = (color) => new THREE.Mesh(planeGeo(tilesPerRow * tileSize, tileSize), plain(color));
            const middle = section(0x2f93d8);
            middle.position.z = -4;
            middle.receiveShadow = true;
            const left = section(0x2a7fc0);
            left.position.set(-tilesPerRow * tileSize, 0, -4);
            const right = section(0x2a7fc0);
            right.position.set(tilesPerRow * tileSize, 0, -4);
            water.add(middle, left, right);
            return water;
        }
        // A log: the top is at z = 7, the player stands on it
        function Log(initialTileIndex, tiles) {
            const log = new THREE.Group();
            log.position.x = initialTileIndex * tileSize;
            const length = tiles * tileSize - 6;
            log.add(box(length, 26, 8, 0x8a5a2b, 0, 0, 3));
            [-1, 1].forEach((side) => log.add(box(2, 22, 6, 0xc99a5b, (side * length) / 2, 0, 3, false))); // the cut ends
            [-0.25, 0.25].forEach((k) => log.add(box(2, 27, 8.5, 0x6f4721, k * length, 0, 3, false))); // the rings
            return log;
        }

        // The golden line of a multiplier, with its label on the ground ("x20")
        const labels = new Map();
        const label = (text) => {
            if (!labels.has(text)) labels.set(text, drawLabel(text));
            return labels.get(text);
        };
        const drawLabel = (text) =>
            canvasTexture(256, 128, (g, w, hh) => {
                g.font = "bold 96px system-ui, Arial, sans-serif";
                g.textAlign = "center";
                g.textBaseline = "middle";
                g.lineWidth = 14;
                g.strokeStyle = "#ffffff";
                g.strokeText(text, w / 2, hh / 2 + 4);
                g.fillStyle = "#7a3a00";
                g.fillText(text, w / 2, hh / 2 + 4);
            });
        function GoldRow(rowIndex, multiplier) {
            const row = new THREE.Group();
            row.position.y = rowIndex * tileSize;
            const section = (color) => new THREE.Mesh(boxGeo(tilesPerRow * tileSize, tileSize, 3), plain(color, { emissive: 0x4a3600 }));
            const middle = section(0xffd21f);
            middle.receiveShadow = true;
            const left = section(0xe0b21a);
            left.position.x = -tilesPerRow * tileSize;
            const right = section(0xe0b21a);
            right.position.x = tilesPerRow * tileSize;
            row.add(middle, left, right);
            if (multiplier) {
                const texture = label("x" + multiplier);
                [-5, 0, 5].forEach((tile) => {
                    const text = new THREE.Mesh(planeGeo(tileSize * 2.6, tileSize * 1.3), printed("gold" + multiplier, texture));
                    text.position.set(tile * tileSize, 0, 1.8);
                    row.add(text);
                });
            }
            return row;
        }

        // A Mega pack to pick up: a golden pack that turns
        const packLabel = canvasTexture(128, 192, (g, w, hh) => {
            g.fillStyle = "#ffd21f";
            g.fillRect(0, 0, w, hh);
            g.fillStyle = "#7a3a00";
            g.font = "bold 40px system-ui, Arial, sans-serif";
            g.textAlign = "center";
            g.fillText("MEGA", w / 2, 60);
            g.font = "bold 28px system-ui, Arial, sans-serif";
            g.fillText("MAIA", w / 2, 100);
            g.fillStyle = "#ffffff";
            g.beginPath();
            g.arc(w / 2, 142, 22, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "#ff2a2a";
            g.beginPath();
            g.arc(w / 2, 146, 7, 0, Math.PI * 2);
            g.fill();
        });
        function MegaPack() {
            const pack = new THREE.Group();
            const gold = (w, d, hh, color, z) => {
                const mesh = new THREE.Mesh(boxGeo(w, d, hh), lambert(color, { emissive: 0x5a3d00 }));
                mesh.position.z = z;
                mesh.castShadow = true;
                return mesh;
            };
            const inner = new THREE.Group();
            inner.add(gold(16, 6, 24, 0xffd21f, 15)); // the body
            inner.add(gold(18, 7, 3, 0xe0a300, 28)); // the crimped top
            inner.add(gold(18, 7, 3, 0xe0a300, 2));
            [-3.2, 3.2].forEach((y) => {
                const face = new THREE.Mesh(planeGeo(13, 19), mat("pack", () => new THREE.MeshBasicMaterial({ map: packLabel })));
                face.rotation.x = y < 0 ? Math.PI / 2 : -Math.PI / 2;
                face.position.set(0, y, 15);
                inner.add(face);
            });
            inner.scale.set(1.4, 1.4, 1.4); // (a bit big, to be seen)
            pack.add(inner);
            return pack;
        }

        // An energy drink to pick up: a slim can, navy blue and silver split by a diagonal, a golden sun
        // with a red "MAIA" (inspired by the classic energy drink cans), that turns
        const canLabel = canvasTexture(256, 128, (g, w, hh) => {
            const half = w / 2; // the design is drawn twice: it is seen from every side
            for (let k = 0; k < 2; k++) {
                const x = k * half;
                g.save();
                g.beginPath();
                g.rect(x, 0, half, hh);
                g.clip();
                g.fillStyle = "#2b3a8f"; // navy
                g.fillRect(x, 0, half, hh);
                g.fillStyle = "#e9edf3"; // silver, a diagonal band and a lower stripe
                g.beginPath();
                g.moveTo(x + half * 0.55, 0);
                g.lineTo(x + half, 0);
                g.lineTo(x + half, hh * 0.55);
                g.lineTo(x + half * 0.5, hh * 0.55);
                g.closePath();
                g.fill();
                g.fillRect(x, hh * 0.55, half * 0.5, hh * 0.45);
                g.fillStyle = "#f4c542"; // the sun
                g.beginPath();
                g.arc(x + half * 0.5, hh * 0.5, hh * 0.2, 0, Math.PI * 2);
                g.fill();
                g.fillStyle = "#d3173a"; // red
                g.font = "bold 30px system-ui, Arial, sans-serif";
                g.textAlign = "center";
                g.textBaseline = "middle";
                g.fillText("MAIA", x + half * 0.5, hh * 0.22);
                g.font = "bold 11px system-ui, Arial, sans-serif";
                g.fillText("ENERGY DRINK", x + half * 0.5, hh * 0.82);
                g.restore();
            }
        });
        function Can() {
            const can = new THREE.Group();
            const inner = new THREE.Group();
            const silver = () => mat("silver", () => new THREE.MeshLambertMaterial({ color: 0xdfe3ea, emissive: 0x2a313a }));
            const body = new THREE.Mesh(geo("can", () => new THREE.CylinderGeometry(3.6, 3.6, 15, 16)), [
                mat("canLabel", () => new THREE.MeshLambertMaterial({ map: canLabel, emissive: 0x151a40 })),
                silver(),
                silver(),
            ]);
            body.rotation.x = Math.PI / 2; // the can stands
            body.position.z = 8.5;
            body.castShadow = true;
            // the rims (top and bottom) and the tab
            const rim = (z, radius) => {
                const ring = new THREE.Mesh(geo(`rim${radius}`, () => new THREE.CylinderGeometry(radius, radius, 1, 16)), silver());
                ring.rotation.x = Math.PI / 2;
                ring.position.z = z;
                return ring;
            };
            const tab = new THREE.Mesh(boxGeo(2.6, 1.2, 0.6), silver());
            tab.position.set(0, 0, 16.3);
            inner.add(body, rim(16, 3.2), rim(1, 3.2), tab);
            inner.scale.set(1.7, 1.7, 1.7); // (a bit big, to be seen)
            can.add(inner);
            return can;
        }

        const dispose = () => {
            geometries.forEach((geometry) => geometry.dispose());
            materials.forEach((material) => material.dispose());
            textures.forEach((texture) => texture.dispose());
            geometries.clear();
            materials.clear();
            textures.length = 0;
            labels.clear();
            truckNames.clear();
        };

        return { Player, Kart, Truck, Grass, Road, Tree, Water, Log, GoldRow, MegaPack, Can, dispose };
    }

    // ---------- The game ----------
    function mount(container) {
        let alive = true;
        let dispose = () => {};

        // ---------- Markup ----------
        const score = h("b", {}, "0");
        const multiplier = h("b", {}, "x10");
        const packs = h("b", {}, "0");
        const stop = h("b", {}, "0");
        const stopChip = h("span", { class: "kk__chip kk__chip--lap", "data-label": "STOP", hidden: true }, stop);
        const hud = h(
            "div",
            { class: "kk__hud" },
            h("span", { class: "kk__chip kk__chip--score", "data-label": "SCORE" }, score),
            h("span", { class: "kk__chip kk__chip--lap", "data-label": "MULT" }, multiplier),
            h("span", { class: "kk__chip kk__chip--time", "data-label": "PACK" }, packs),
            stopChip
        );
        const toast = h("p", { class: "sq__toast", role: "status", hidden: true });
        const canvas = h("canvas", { class: "sq__canvas", "aria-label": "Maia-squive" });

        const text = h("p", { class: "kk__text blink", role: "status" }, "INSERT COIN");
        const result = h("p", { class: "sq__result", hidden: true });
        const saved = h("p", { class: "kk__saved", role: "status", hidden: true });
        const coin = h("button", { type: "button", class: "kk__coin", disabled: true, onclick: () => play() }, "Chargement…");
        // phone: how to move, "swipe" (a slide of the finger) or "pad" (the arrow keys), kept in the browser
        const touchDevice = matchMedia("(pointer: coarse) and (hover: none)").matches;
        const MODE_KEY = "beyzone.squive.controls";
        let mode = "swipe";
        try {
            if (localStorage.getItem(MODE_KEY) === "pad") mode = "pad";
        } catch (error) {}
        const modeChoices = {
            swipe: h("button", { type: "button", class: "sq__choice", onclick: () => setMode("swipe") }, window.BeyzoneVolume.icon("touch"), "Au toucher"),
            pad: h("button", { type: "button", class: "sq__choice", onclick: () => setMode("pad") }, window.BeyzoneVolume.icon("arrows"), "Flèches"),
        };
        const modeChooser = h("div", { class: "sq__modes", role: "group", "aria-label": "Commandes" }, modeChoices.swipe, modeChoices.pad);
        const home = h("div", { class: "kk__home" }, h("h2", {}, "Maia-squive"), text, result, saved, modeChooser, coin);

        const sfx = new Sfx();
        // a button (with a slider) for the music, another for the effects
        const volume = window.BeyzoneVolume.create({
            onMusic: (level) => sfx.setMusic(level),
            onEffects: (level) => sfx.setEffects(level),
        });
        volume.sync();
        const replayButton = h("button", {
            type: "button",
            class: "kk__tool kk__tool--restart",
            "aria-label": "Recommencer",
            onclick: () => play(),
        }, window.BeyzoneVolume.icon("restart"));
        // phone: the replay button becomes a flip-flop between the two ways to move
        const modeButton = h("button", {
            type: "button",
            class: "kk__tool kk__tool--mode",
            onclick: () => setMode(mode === "swipe" ? "pad" : "swipe"),
        });
        const tools = h("div", { class: "kk__tools" }, ...volume.nodes, replayButton, modeButton);
        const view = h("div", { class: "kk__view" }, canvas, hud, toast, home, tools);

        // The pad: a tap is a step (held, it repeats)
        const keys = {};
        const padKey = (label, aria, move, extra = "") => {
            let timer = 0;
            const stop = () => {
                clearInterval(timer);
                keys[move]?.classList.remove("is-down");
            };
            const key = h("button", {
                type: "button",
                class: `kk__key ${extra}`.trim(),
                "aria-label": aria,
                onpointerdown: (event) => {
                    event.preventDefault();
                    key.classList.add("is-down");
                    key.setPointerCapture?.(event.pointerId);
                    queueMove(move);
                    clearInterval(timer);
                    timer = setInterval(() => queueMove(move), STEP * 800);
                },
                onpointerup: stop,
                onpointercancel: stop,
                onlostpointercapture: stop,
                oncontextmenu: (event) => event.preventDefault(),
            }, label);
            keys[move] = key;
            return key;
        };
        // laid out like the arrow keys of a computer: up on top, left / down / right below
        const pad = h("div", { class: "kk__pad sq__pad" },
            h("div", { class: "sq__arrows" },
                padKey("▲", "Avancer", "forward", "sq__up"),
                padKey("◀", "Aller à gauche", "left", "sq__left"),
                padKey("▼", "Reculer", "backward", "sq__down"),
                padKey("▶", "Aller à droite", "right", "sq__right")));
        const guide = h("p", { class: "kk__guide" },
            h("span", {}, h("kbd", {}, "←"), h("kbd", {}, "↑"), h("kbd", {}, "↓"), h("kbd", {}, "→"), "ou", h("kbd", {}, "Z"), h("kbd", {}, "Q"), h("kbd", {}, "S"), h("kbd", {}, "D"), "se déplacer"));

        const swipeHint = h("p", { class: "kk__guide sq__swipe" }, "Déplacement au toucher");
        const root = h("div", { class: "kk sq" }, view, pad, guide, swipeHint);
        container.append(root);
        function setMode(next) {
            mode = next;
            try {
                localStorage.setItem(MODE_KEY, mode);
            } catch (error) {}
            root.classList.toggle("sq--pad", mode === "pad");
            root.classList.toggle("sq--swipe", mode === "swipe");
            for (const [name, button] of Object.entries(modeChoices)) button.classList.toggle("is-on", name === mode);
            modeButton.replaceChildren(window.BeyzoneVolume.icon(mode === "swipe" ? "touch" : "arrows"));
            modeButton.setAttribute("aria-label", mode === "swipe" ? "Commandes : au toucher (passer aux flèches)" : "Commandes : flèches (passer au toucher)");
        }
        setMode(mode);

        // ---------- State ----------
        let state = "loading"; // "loading", "title", "playing" or "over"
        let startedAt = 0;
        let bestRow = 0; // the furthest row reached
        let packsTaken = 0; // the Mega packs picked up in this game
        let frozenUntil = 0; // the vehicles are stopped until this moment (performance.now)
        const movesQueue = [];
        const position = { currentRow: 0, currentTile: 0 };
        let queueMove = () => {};
        let play = () => {};

        loadThree().then(
            (THREE) => {
                if (!alive) return;
                try {
                    dispose = start(THREE);
                } catch (error) {
                    console.error("[Beyzone] Maia-squive :", error);
                    text.classList.remove("blink");
                    if (error.webgl) {
                        text.textContent = "WEBGL INDISPONIBLE";
                        result.textContent = "Active l'accélération graphique dans les paramètres de ton navigateur, ou essaie-en un autre.";
                    } else {
                        text.textContent = "ERREUR DU JEU";
                        result.textContent = "Recharge la page. Si ça continue, préviens revo.";
                    }
                    result.hidden = false;
                    coin.textContent = "Impossible d'afficher le jeu";
                }
            },
            (error) => {
                console.error("[Beyzone] Maia-squive :", error.message);
                text.textContent = "ERREUR";
                coin.textContent = "Jeu indisponible";
            }
        );

        function start(THREE) {
            const m = models(THREE);
            const metadata = [];
            const map = new THREE.Group();
            const player = m.Player();
            const scene = new THREE.Scene();
            scene.add(player, map);
            scene.add(new THREE.AmbientLight());

            // ----- the water: the player sinks, rings and drops of water -----
            const effects = []; // { update(delta) -> false when it is over, dispose() }
            let sinking = null; // the player drowning: { age, from }
            const clearEffects = () => {
                effects.forEach((effect) => effect.dispose());
                effects.length = 0;
            };
            const splash = (x, y) => {
                const group = new THREE.Group();
                group.position.set(x, y, 0);
                scene.add(group);
                const materials = [];
                const geometries = [];
                // three rings spreading on the water, one after the other
                const ringGeometry = new THREE.RingGeometry(0.8, 1, 28);
                geometries.push(ringGeometry);
                const rings = [0, 0.18, 0.36].map((delay) => {
                    const material = new THREE.MeshBasicMaterial({
                        color: 0xe8f7ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
                    });
                    materials.push(material);
                    const ring = new THREE.Mesh(ringGeometry, material);
                    ring.position.z = -3.4;
                    ring.scale.setScalar(0.01);
                    group.add(ring);
                    return { ring, material, delay };
                });
                // drops thrown up, falling back
                const dropGeometry = new THREE.SphereGeometry(1.7, 6, 4);
                geometries.push(dropGeometry);
                const dropMaterial = new THREE.MeshBasicMaterial({ color: 0xcdeeff });
                materials.push(dropMaterial);
                const drops = Array.from({ length: 16 }, () => {
                    const mesh = new THREE.Mesh(dropGeometry, dropMaterial);
                    mesh.position.z = 2;
                    group.add(mesh);
                    const angle = Math.random() * Math.PI * 2;
                    const speed = 25 + Math.random() * 40;
                    return { mesh, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, vz: 90 + Math.random() * 70 };
                });
                let age = 0;
                effects.push({
                    update(delta) {
                        age += delta;
                        rings.forEach(({ ring, material, delay }) => {
                            const t = (age - delay) / 1;
                            if (t < 0 || t > 1) {
                                material.opacity = 0;
                                return;
                            }
                            ring.scale.setScalar(6 + t * 34);
                            material.opacity = 0.9 * (1 - t);
                        });
                        drops.forEach((drop) => {
                            drop.vz -= 420 * delta;
                            drop.mesh.position.x += drop.vx * delta;
                            drop.mesh.position.y += drop.vy * delta;
                            drop.mesh.position.z += drop.vz * delta;
                            drop.mesh.visible = drop.mesh.position.z > -3.5; // (they fall into the water)
                        });
                        return age < 1.6;
                    },
                    dispose() {
                        scene.remove(group);
                        geometries.forEach((g) => g.dispose());
                        materials.forEach((mat) => mat.dispose());
                    },
                });
            };
            const updateEffects = (delta) => {
                for (let i = effects.length - 1; i >= 0; i--) {
                    if (effects[i].update(delta) === false) {
                        effects[i].dispose();
                        effects.splice(i, 1);
                    }
                }
                // the player drowning: he sinks under the water (that hides him), a little tilted
                if (sinking) {
                    sinking.age += delta;
                    const p = Math.min(1, sinking.age / 1.1);
                    player.position.z = sinking.from + (-42 - sinking.from) * p * p;
                    player.children[0].rotation.x = p * 0.6;
                }
            };

            // ----- light and camera -----
            const light = new THREE.DirectionalLight();
            light.position.set(-100, -100, 200);
            light.up.set(0, 0, 1);
            light.castShadow = true;
            light.shadow.mapSize.width = 1024;
            light.shadow.mapSize.height = 1024;
            light.shadow.camera.up.set(0, 0, 1);
            light.shadow.camera.left = -400;
            light.shadow.camera.right = 400;
            light.shadow.camera.top = 400;
            light.shadow.camera.bottom = -400;
            light.shadow.camera.near = 50;
            light.shadow.camera.far = 400;
            light.target = player;
            player.add(light);

            const camera = new THREE.OrthographicCamera(-150, 150, 150, -150, 100, 900);
            camera.up.set(0, 0, 1);
            camera.position.set(300, -300, 300);
            camera.lookAt(0, 0, 0);
            player.add(camera);

            // antialiasing only where the pixels are big (a sharp screen does not need it), and never more than 1.5 pixels per pixel:
            // the drawing of every image (and its shadow map) is what slows the game down and fills the memory of the graphics card
            const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
            // if the browser refuses the first settings (an old or weak graphics card), the simpler ones are tried
            const renderer = (() => {
                const attempts = [
                    { antialias: (window.devicePixelRatio || 1) < 1.5, powerPreference: "high-performance" },
                    { antialias: false },
                    { antialias: false, powerPreference: "low-power" },
                ];
                let last = null;
                for (const settings of attempts) {
                    try {
                        return new THREE.WebGLRenderer({ alpha: true, canvas, ...settings });
                    } catch (error) {
                        last = error;
                    }
                }
                const error = new Error("WebGL indisponible : " + (last?.message || "contexte refusé"));
                error.webgl = true;
                throw error;
            })();
            renderer.setPixelRatio(ratio);
            renderer.shadowMap.enabled = true;

            const resize = () => {
                const width = view.clientWidth || 300;
                const height = view.clientHeight || 400;
                renderer.setSize(width, height, false);
                // the scene shows 250 units of the smaller side. On a tall window (a phone) that is far fewer squares than on a computer
                // screen: the view is widened, as much as the shape of the screen needs, to show about as many squares
                const ratio = width / height;
                const size = ratio < 1 ? Math.min(360, Math.max(250, Math.sqrt(250 * 250 * 2.1 * ratio) * 1.08)) : 250;
                const w = ratio < 1 ? size : size * ratio;
                const hh = ratio < 1 ? size / ratio : size;
                camera.left = w / -2;
                camera.right = w / 2;
                camera.top = hh / 2;
                camera.bottom = hh / -2;
                camera.updateProjectionMatrix();
            };
            const observer = new ResizeObserver(resize);
            observer.observe(view);
            resize();

            // ----- the world -----
            const generateForest = (rowIndex) => {
                const occupied = new Set();
                const trees = Array.from({ length: 4 }, () => {
                    let tileIndex;
                    do tileIndex = THREE.MathUtils.randInt(minTileIndex, maxTileIndex);
                    while (occupied.has(tileIndex));
                    occupied.add(tileIndex);
                    return { tileIndex, height: randomElement([20, 45, 60]) };
                });
                // a can of energy drink, on a free tile (not on the first rows)
                let can = null;
                if (rowIndex > 3 && Math.random() < CAN_CHANCE) {
                    let tileIndex;
                    do tileIndex = THREE.MathUtils.randInt(minTileIndex, maxTileIndex);
                    while (occupied.has(tileIndex));
                    can = { tileIndex, taken: false };
                }
                return { type: "forest", trees, can };
            };
            const generateLane = (type, count, margin) => {
                const direction = randomElement([true, false]);
                const speed = randomElement([125, 156, 188]);
                const occupied = new Set();
                const vehicles = Array.from({ length: count }, () => {
                    let initialTileIndex;
                    do initialTileIndex = THREE.MathUtils.randInt(minTileIndex, maxTileIndex);
                    while (occupied.has(initialTileIndex));
                    for (let k = -margin; k <= margin; k++) occupied.add(initialTileIndex + k);
                    return { initialTileIndex, color: type === "truck" ? randomElement(TRUCKS) : randomElement(PINKS) };
                });
                return { type, direction, speed, vehicles };
            };
            // a river: logs of 2 or 3 tiles (in "vehicles", like the cars: they move the same way).
            // Next to another river, the logs go the other way and at another speed: two rivers
            // side by side with the same movement would keep the logs lined up (or the gaps), which
            // can make the crossing impossible.
            const generateRiver = (previous = null) => {
                const direction = previous ? !previous.direction : randomElement([true, false]);
                const speed = randomElement([40, 55, 70].filter((value) => value !== previous?.speed));
                const offset = THREE.MathUtils.randInt(0, 2);
                const vehicles = Array.from({ length: 3 }, (_, k) => ({
                    initialTileIndex: minTileIndex + offset + k * 7,
                    tiles: randomElement([2, 3]),
                }));
                return { type: "water", direction, speed, vehicles };
            };
            let previousRow = null; // the row generated just before (for the rivers side by side)
            const generateRow = (rowIndex) => {
                // a golden line every 50 rows (up to x100), a Mega pack every 100 rows
                const line = rowIndex % GOLD_EVERY === 0 && rowIndex <= MAX_ROWS_FOR_LINE;
                const hasPack = rowIndex % PACK_EVERY === 0;
                if (line || hasPack) {
                    return (previousRow = {
                        type: "gold",
                        multiplier: line ? multiplierFor(rowIndex) : null,
                        pack: hasPack ? { tileIndex: THREE.MathUtils.randInt(-5, 5), taken: false } : null,
                    });
                }
                // (no river at the very start: nothing to stand on yet)
                const type = randomElement(rowIndex < 4 ? ["car", "truck", "forest"] : ["car", "truck", "forest", "water"]);
                const row =
                    type === "car" ? generateLane("car", 3, 1)
                    : type === "truck" ? generateLane("truck", 2, 2)
                    : type === "water" ? generateRiver(previousRow?.type === "water" ? previousRow : null)
                    : generateForest(rowIndex);
                return (previousRow = row);
            };

            // The rows far behind the player are removed from the scene (the map would otherwise grow with every row crossed:
            // memory, and a scene drawn and moved for nothing). He cannot go back further than that.
            const KEEP_BEHIND = 12;
            let pruned = 0; // the rows up to this one (1-based) are removed
            let startRows = []; // the grass behind the start
            const packRefs = new Set(); // the Mega packs on the map (they turn)
            const canRefs = new Set(); // the cans on the map (they turn)
            const addRows = () => {
                const startIndex = metadata.length;
                const rows = Array.from({ length: 20 }, (_, index) => generateRow(startIndex + index + 1));
                metadata.push(...rows);
                rows.forEach((rowData, index) => {
                    const rowIndex = startIndex + index + 1;
                    if (rowData.type === "forest") {
                        const row = m.Grass(rowIndex);
                        rowData.trees.forEach(({ tileIndex, height }) => row.add(m.Tree(tileIndex, height)));
                        if (rowData.can) {
                            rowData.can.ref = m.Can();
                            rowData.can.ref.position.x = rowData.can.tileIndex * tileSize;
                            row.add(rowData.can.ref);
                            canRefs.add(rowData.can.ref);
                        }
                        rowData.group = row;
                        map.add(row);
                        return;
                    }
                    if (rowData.type === "gold") {
                        const row = m.GoldRow(rowIndex, rowData.multiplier);
                        if (rowData.pack) {
                            rowData.pack.ref = m.MegaPack();
                            rowData.pack.ref.position.x = rowData.pack.tileIndex * tileSize;
                            row.add(rowData.pack.ref);
                            packRefs.add(rowData.pack.ref);
                        }
                        rowData.group = row;
                        map.add(row);
                        return;
                    }
                    if (rowData.type === "water") {
                        const row = m.Water(rowIndex);
                        rowData.vehicles.forEach((log) => {
                            log.ref = m.Log(log.initialTileIndex, log.tiles);
                            row.add(log.ref);
                        });
                        rowData.group = row;
                        map.add(row);
                        return;
                    }
                    const row = m.Road(rowIndex);
                    rowData.vehicles.forEach((vehicle) => {
                        const make = rowData.type === "car" ? m.Kart : m.Truck;
                        vehicle.ref = make(vehicle.initialTileIndex, rowData.direction, vehicle.color);
                        row.add(vehicle.ref);
                    });
                    rowData.group = row;
                    map.add(row);
                });
            };
            const pruneRows = () => {
                if (bestRow > 6 && startRows.length) {
                    map.remove(...startRows);
                    startRows = [];
                }
                const limit = bestRow - KEEP_BEHIND;
                while (pruned < limit) {
                    pruned++;
                    const rowData = metadata[pruned - 1];
                    if (!rowData) continue;
                    if (rowData.group) map.remove(rowData.group);
                    if (rowData.can?.ref) canRefs.delete(rowData.can.ref);
                    if (rowData.pack?.ref) packRefs.delete(rowData.pack.ref);
                    rowData.group = null;
                    rowData.vehicles = null;
                    rowData.pruned = true;
                }
            };
            const initializeMap = () => {
                metadata.length = 0;
                packRefs.clear();
                canRefs.clear();
                map.remove(...map.children);
                pruned = 0;
                startRows = [];
                for (let rowIndex = 0; rowIndex > -10; rowIndex--) {
                    const grass = m.Grass(rowIndex);
                    startRows.push(grass);
                    map.add(grass);
                }
                addRows();
            };
            const initializePlayer = () => {
                player.position.set(0, 0, 0);
                player.children[0].position.z = 0;
                player.children[0].rotation.z = 0;
                player.children[0].rotation.x = 0;
                sinking = null;
                clearEffects();
                position.currentRow = 0;
                position.currentTile = 0;
                riding = null;
                bestRow = 0;
                packsTaken = 0;
                stepFrom = null;
                moveClock.stop();
                movesQueue.length = 0;
            };

            // ----- the moves -----
            const calculateFinalPosition = (current, moves) =>
                moves.reduce((pos, direction) => {
                    if (direction === "forward") return { rowIndex: pos.rowIndex + 1, tileIndex: pos.tileIndex };
                    if (direction === "backward") return { rowIndex: pos.rowIndex - 1, tileIndex: pos.tileIndex };
                    if (direction === "left") return { rowIndex: pos.rowIndex, tileIndex: pos.tileIndex - 1 };
                    if (direction === "right") return { rowIndex: pos.rowIndex, tileIndex: pos.tileIndex + 1 };
                    return pos;
                }, current);
            const endsUpInValidPosition = (current, moves) => {
                const end = calculateFinalPosition(current, moves);
                // the edge of the board
                if (end.rowIndex === -1 || end.tileIndex === minTileIndex - 1 || end.tileIndex === maxTileIndex + 1) return false;
                if (end.rowIndex < bestRow - (KEEP_BEHIND - 2)) return false; // (the rows behind are gone)
                // a tree
                const row = metadata[end.rowIndex - 1];
                return !(row && row.type === "forest" && row.trees.some((tree) => tree.tileIndex === end.tileIndex));
            };
            queueMove = (direction) => {
                if (state !== "playing") return;
                const valid = endsUpInValidPosition(
                    { rowIndex: position.currentRow, tileIndex: position.currentTile },
                    [...movesQueue, direction]
                );
                if (!valid || movesQueue.length >= 3) return;
                movesQueue.push(direction);
                if (!moveClock.running) animatePlayer(); // (the step starts with the key, not at the next image)
            };
            // The log under the player is a grid: its cells (2 or 3 tiles) are where he can stand. On a
            // log he is kept on a cell (the log carries him), and a step to the side is one cell, to
            // the left as to the right
            let riding = null; // { log, offset }: the log he is on, and the cell (px from the middle of the log)
            const snapToLog = (log) => {
                const cells = Array.from({ length: log.tiles }, (_, k) => (k - (log.tiles - 1) / 2) * tileSize);
                const from = player.position.x - log.ref.position.x;
                const offset = cells.reduce((best, cell) => (Math.abs(cell - from) < Math.abs(best - from) ? cell : best));
                riding = { log, offset };
                player.position.x = log.ref.position.x + offset;
            };
            const stepCompleted = () => {
                const direction = movesQueue.shift();
                if (direction === "forward") position.currentRow += 1;
                if (direction === "backward") position.currentRow -= 1;
                // on a river: he lands on a cell of the log (or in the water); elsewhere he is not on a log
                if (metadata[position.currentRow - 1]?.type === "water") {
                    const log = logUnder();
                    if (log) snapToLog(log);
                    else riding = null;
                } else {
                    riding = null;
                }
                position.currentTile = Math.round(player.position.x / tileSize); // (the player can be on a log)
                if (position.currentRow > metadata.length - 10) addRows();
                const before = multiplierFor(bestRow);
                bestRow = Math.max(bestRow, position.currentRow);
                pruneRows();
                score.textContent = String(bestRow);
                const now = multiplierFor(bestRow);
                multiplier.textContent = "x" + now;
                const row = metadata[position.currentRow - 1];
                // a golden line passed: the multiplier goes up
                if (now > before) {
                    sfx.bonus();
                    say(`x${now} !`);
                }
                // a river: a log under the feet, or the water
                if (row?.type === "water" && !logUnder()) return gameOver({ water: true });
                // a can of energy drink: the time stops for the vehicles
                if (row?.type === "forest" && row.can && !row.can.taken && row.can.tileIndex === position.currentTile) {
                    row.can.taken = true;
                    row.can.ref.parent?.remove(row.can.ref);
                    canRefs.delete(row.can.ref);
                    frozenUntil = performance.now() + FREEZE_SECONDS * 1000;
                    sfx.freeze();
                    say("TEMPS ARRÊTÉ !");
                }
                // a Mega pack
                if (row?.type === "gold" && row.pack && !row.pack.taken && row.pack.tileIndex === position.currentTile) {
                    row.pack.taken = true;
                    row.pack.ref.parent?.remove(row.pack.ref);
                    packRefs.delete(row.pack.ref);
                    packsTaken++;
                    packs.textContent = String(packsTaken);
                    sfx.bonus();
                    say("+1 MÉGA PACK !");
                }
            };

            // the log under the player (in the river of his row), if any
            const logUnder = () => {
                const row = metadata[position.currentRow - 1];
                if (row?.type !== "water") return null;
                return (
                    row.vehicles.find((log) => {
                        const half = (log.tiles * tileSize - 6) / 2 + 3;
                        return Math.abs(player.position.x - log.ref.position.x) <= half;
                    }) || null
                );
            };

            // a short message over the scene
            let toastTimer = 0;
            const say = (message) => {
                toast.textContent = message;
                toast.hidden = false;
                clearTimeout(toastTimer);
                toastTimer = setTimeout(() => (toast.hidden = true), 1400);
            };

            const moveClock = new THREE.Clock(false);
            let stepFrom = null; // where the step starts (the player can be on a moving log)
            const animatePlayer = () => {
                if (!movesQueue.length) return;
                if (!moveClock.running || !stepFrom) {
                    moveClock.start();
                    stepFrom = { x: player.position.x, y: position.currentRow * tileSize };
                    stepFrom.onLog = riding && metadata[position.currentRow - 1]?.type === "water" ? riding : null;
                    sfx.hop();
                }
                const progress = Math.min(1, moveClock.getElapsedTime() / STEP);

                const startX = stepFrom.x;
                const startY = stepFrom.y;
                // A step forward or back ends on the grid of the tiles. A step to the side is exactly one
                // tile from where it starts (on a moving log the player is between two tiles: a step
                // to the grid would be shorter on one side than on the other)
                const side = movesQueue[0] === "left" || movesQueue[0] === "right";
                let endX = side ? startX : Math.round(startX / tileSize) * tileSize;
                let endY = startY;
                if (movesQueue[0] === "left") endX -= tileSize;
                if (movesQueue[0] === "right") endX += tileSize;
                if (movesQueue[0] === "forward") endY += tileSize;
                if (movesQueue[0] === "backward") endY -= tileSize;
                if (side && stepFrom.onLog) {
                    // on a log: one cell to the side, counted from the log (which moves)
                    const { log, offset } = stepFrom.onLog;
                    const to = offset + (movesQueue[0] === "left" ? -tileSize : tileSize);
                    player.position.x = log.ref.position.x + THREE.MathUtils.lerp(offset, to, progress);
                } else {
                    player.position.x = THREE.MathUtils.lerp(startX, endX, progress);
                }
                player.position.y = THREE.MathUtils.lerp(startY, endY, progress);
                player.children[0].position.z = Math.sin(progress * Math.PI) * 8;

                let endRotation = 0;
                if (movesQueue[0] === "left") endRotation = Math.PI / 2;
                if (movesQueue[0] === "right") endRotation = -Math.PI / 2;
                if (movesQueue[0] === "backward") endRotation = Math.PI;
                player.children[0].rotation.z = THREE.MathUtils.lerp(player.children[0].rotation.z, endRotation, progress);

                if (progress >= 1) {
                    stepCompleted();
                    moveClock.stop();
                    stepFrom = null;
                    if (movesQueue.length && state === "playing") animatePlayer(); // (the next step follows at once)
                }
            };

            const clock = new THREE.Clock();
            let wasFrozen = false;
            const animateVehicles = (delta) => {
                // a can of energy drink: the cars and the trucks stop, the logs go on
                const frozen = performance.now() < frozenUntil;
                if (frozen !== wasFrozen) {
                    wasFrozen = frozen;
                    root.classList.toggle("is-frozen", frozen);
                    stopChip.hidden = !frozen;
                    if (!frozen && state === "playing") sfx.thaw();
                }
                if (frozen) stop.textContent = String(Math.ceil((frozenUntil - performance.now()) / 1000));
                const first = Math.max(0, position.currentRow - KEEP_BEHIND - 2);
                const last = Math.min(metadata.length, position.currentRow + 20); // (the rows further ahead are out of sight)
                for (let index = first; index < last; index++) {
                    const rowData = metadata[index];
                    if (!rowData.vehicles) continue; // (a forest, a golden line, a row that is gone)
                    if (frozen && rowData.type !== "water") continue; // (the logs are not stopped)
                    // the logs go further out than the cars: they do not appear in sight
                    const reach = rowData.type === "water" ? 4 : 2;
                    const beginningOfRow = (minTileIndex - reach) * tileSize;
                    const endOfRow = (maxTileIndex + reach) * tileSize;
                    rowData.vehicles.forEach(({ ref }) => {
                        if (rowData.direction) {
                            ref.position.x = ref.position.x > endOfRow ? beginningOfRow : ref.position.x + rowData.speed * delta;
                        } else {
                            ref.position.x = ref.position.x < beginningOfRow ? endOfRow : ref.position.x - rowData.speed * delta;
                        }
                    });
                }
                // the Mega packs turn
                const time = performance.now() / 1000;
                packRefs.forEach((pack) => {
                    pack.rotation.z = time * 2;
                    pack.position.z = 6 + Math.sin(time * 3) * 2.5;
                });
                canRefs.forEach((can) => {
                    can.rotation.z = time * 2.4;
                    can.position.z = 2 + Math.sin(time * 3.4) * 2;
                });
            };

            // On a river the log carries the player (a step in progress aside); without a log, or
            // carried off the board, he dies (the second one without a sound)
            const ride = (delta) => {
                if (movesQueue.length) return;
                const row = metadata[position.currentRow - 1];
                const onWater = row?.type === "water";
                const goal = onWater ? 7 : 0; // the top of the logs
                player.position.z += (goal - player.position.z) * Math.min(1, delta * 20);
                if (!onWater) return;
                const log = logUnder();
                if (!log) return gameOver({ water: true });
                if (riding?.log === log) player.position.x = log.ref.position.x + riding.offset; // (his cell)
                else snapToLog(log);
                position.currentTile = Math.round(player.position.x / tileSize);
                const limit = (maxTileIndex + 1) * tileSize + 6;
                if (Math.abs(player.position.x) > limit) gameOver({ silent: true });
            };

            const playerBox = new THREE.Box3();
            const vehicleBox = new THREE.Box3();
            const hitTest = () => {
                const row = metadata[position.currentRow - 1];
                if (!row || (row.type !== "car" && row.type !== "truck")) return; // (the logs do not hit)
                playerBox.setFromObject(player.children[0]);
                for (const { ref } of row.vehicles) {
                    if (Math.abs(ref.position.x - player.position.x) > 120) continue; // (too far to touch: no box to compute)
                    vehicleBox.setFromObject(ref);
                    if (playerBox.intersectsBox(vehicleBox)) return gameOver();
                }
            };

            // ----- the game: title, play, game over -----
            const api = () => window.BEYZONE_DB;
            // silent: carried off the board by a log; water: the player fell in the river (no sound for both)
            const gameOver = async ({ silent = false, water = false } = {}) => {
                if (state !== "playing") return;
                state = "over";
                frozenUntil = 0;
                movesQueue.length = 0;
                moveClock.stop(); // (a step may be in progress)
                stepFrom = null;
                if (water) {
                    sinking = { age: 0, from: player.position.z };
                    splash(player.position.x, player.position.y);
                }
                if (!silent && !water) {
                    sfx.crash();
                    sfx.say();
                }
                const hops = bestRow;
                document.dispatchEvent(new CustomEvent("xp:ach-add", { detail: { counter: "rows", amount: hops } })); // (achievements.js)
                document.dispatchEvent(new CustomEvent("xp:ach-add", { detail: { counter: "crash", amount: 1 } }));
                const factor = multiplierFor(hops);
                const finalScore = hops * factor; // the score is multiplied on the death
                const time = Math.round(performance.now() - startedAt);
                root.classList.remove("is-playing");
                toast.hidden = true;
                text.textContent = silent ? "EMPORTÉ PAR LE TRONC" : water ? "GLOUPS !" : "GAME OVER";
                text.classList.remove("blink");
                result.textContent = `${hops} × ${factor} = ${finalScore} PTS`;
                result.hidden = false;
                coin.textContent = "Rejouer";
                coin.disabled = false;
                saved.hidden = false;
                if (!api()) {
                    saved.textContent = "Résultat non enregistré (hors ligne)";
                    return;
                }
                saved.textContent = "Enregistrement…";
                try {
                    const { data, error } = await api().rpc("squive_finish", { score: finalScore, hops, time_ms: time, packs: packsTaken });
                    if (error) throw new Error(error.message);
                    if (alive) {
                        saved.textContent =
                            `Enregistré · record : ${data.bestScore.toLocaleString("fr-FR")} pts` +
                            (packsTaken > 0 ? ` · +${packsTaken} Méga pack${packsTaken > 1 ? "s" : ""} à ouvrir !` : "");
                    }
                } catch (error) {
                    console.error("[Beyzone] Maia-squive : résultat refusé :", error.message);
                    if (alive) saved.textContent = "Résultat non enregistré";
                }
            };

            const initializeGame = () => {
                initializePlayer();
                initializeMap();
                score.textContent = "0";
                multiplier.textContent = "x10";
                packs.textContent = "0";
                frozenUntil = 0;
                toast.hidden = true;
            };
            play = () => {
                if (state === "loading" || state === "playing") return;
                initializeGame();
                state = "playing";
                startedAt = performance.now();
                root.classList.add("is-playing");
                result.hidden = true;
                saved.hidden = true;
                sfx.resume();
                sfx.start();
                sfx.playMusic();
                api()?.rpc("squive_start").then(({ error }) => error && console.error("[Beyzone] Maia-squive :", error.message), () => {});
            };

            // the controls: the keyboard, a swipe or a tap on the scene
            const onKey = (event) => {
                const moves = {
                    ArrowUp: "forward", ArrowDown: "backward", ArrowLeft: "left", ArrowRight: "right",
                    w: "forward", s: "backward", a: "left", d: "right", z: "forward", q: "left",
                };
                const move = event.ctrlKey || event.metaKey || event.altKey ? null : moves[event.key] || moves[event.key?.toLowerCase()];
                if (!move || event.repeat && movesQueue.length) return;
                if (state === "playing") {
                    event.preventDefault(); // (no scrolling)
                    queueMove(move);
                }
            };
            addEventListener("keydown", onKey);
            // a swipe: ONE move, made as soon as the finger has gone far enough (the finger must be lifted for another one);
            // a tap, without any slide, is a step forward
            let from = null;
            let slid = false;
            const SWIPE = 28;
            const onDown = (event) => {
                if (event.target.closest?.(".kk__home, .kk__tools")) return;
                if (touchDevice && mode === "pad") return; // (the arrows are used: the scene does not react to the finger)
                from = [event.clientX, event.clientY];
                slid = false;
            };
            const onMove = (event) => {
                if (!from || slid) return;
                const dx = event.clientX - from[0];
                const dy = event.clientY - from[1];
                if (Math.hypot(dx, dy) < SWIPE) return;
                if (state === "playing") {
                    if (Math.abs(dx) > Math.abs(dy)) queueMove(dx > 0 ? "right" : "left");
                    else queueMove(dy > 0 ? "backward" : "forward");
                }
                slid = true;
            };
            const onUp = () => {
                if (!from) return;
                from = null;
                if (!slid) queueMove("forward"); // a tap
            };
            view.addEventListener("pointerdown", onDown);
            view.addEventListener("pointermove", onMove);
            view.addEventListener("pointerup", onUp);
            view.addEventListener("pointercancel", () => (from = null));

            initializeGame();
            renderer.setAnimationLoop(() => {
                try {
                    const delta = Math.min(clock.getDelta(), 0.1);
                    animateVehicles(delta);
                    updateEffects(delta);
                    if (state === "playing") {
                        animatePlayer();
                        ride(delta);
                        hitTest();
                    }
                } catch (error) {
                    // an error must not stop the loop (three.js would not call it again: a frozen game)
                    console.error("[Beyzone] Maia-squive :", error);
                    movesQueue.length = 0;
                    moveClock.stop();
                    stepFrom = null;
                }
                renderer.render(scene, camera);
            });

            state = "title";
            coin.disabled = false;
            coin.textContent = "Toucher pour jouer";

            return () => {
                clearEffects();
                renderer.setAnimationLoop(null);
                observer.disconnect();
                removeEventListener("keydown", onKey);
                view.removeEventListener("pointerdown", onDown);
                view.removeEventListener("pointermove", onMove);
                view.removeEventListener("pointerup", onUp);
                scene.remove(player, map);
                map.clear();
                m.dispose();
                renderer.dispose();
                renderer.forceContextLoss(); // (the graphics memory is given back at once)
            };
        }

        return () => {
            alive = false;
            dispose();
            volume.destroy();
            sfx.close();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Jeu Maia-squive": mount };
})();
