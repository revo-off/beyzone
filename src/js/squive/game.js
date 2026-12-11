// "Maia-squive": cross the roads without being hit (a "Crossy Road" in 3D, Three.js, adapted
// from a CodePen). Mobile first: the 3D scene fills the screen, swipe or tap on it, or use the
// pad under it; on a computer, the arrow keys. Same look as Maiakart (css/kart.css and
// css/squive.css). You are a clown (the wig of the maiaclown sticker, seen from above),
// the cars are pink karts. The score is the number of rows crossed, multiplied by 10 when the
// player is hit; it is kept by the database (supabase/squive.sql).
(() => {
    "use strict";

    const THREE_SRC = "js/vendor/three.min.js"; // relative to index.html (loaded when the game opens)
    const ICONS = "../ressources/app%20icons/";
    const FACTOR = 10; // the score of a game = the rows x 10
    const STEP = 0.2; // seconds of a step

    const minTileIndex = -8;
    const maxTileIndex = 8;
    const tilesPerRow = maxTileIndex - minTileIndex + 1;
    const tileSize = 42;

    const SOUNDS = "../ressources/sounds/"; // relative to index.html
    const MUSIC = ["clown.mp3", 0.2]; // plays in the background, in a loop
    const DEATH_VOICES = ["levent.mp3", "pardon.mp3", "gpastouché.mp3"]; // one of them, at random, when hit
    const VOICE_VOLUME = 0.5;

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
            this.muted = false;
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
            if (this.music.paused) this.music.play().catch(() => {});
        }
        // a voice at random (never twice in a row), over the other sounds
        say() {
            if (this.muted) return;
            const others = DEATH_VOICES.filter((name) => name !== this.lastVoice);
            this.lastVoice = randomElement(others);
            this.voice?.pause();
            this.voice = new Audio(SOUNDS + encodeURIComponent(this.lastVoice));
            this.voice.volume = VOICE_VOLUME;
            this.voice.play().catch(() => {});
        }
        toggleMute() {
            this.muted = !this.muted;
            this.music.muted = this.muted;
            if (this.voice) this.voice.muted = this.muted;
            if (this.master) this.master.gain.value = this.muted ? 0 : 1;
            this.resume();
            return this.muted;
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
        crash() {
            this.tone(220, 40, 0.5, "sawtooth", 0.18);
            this.tone(90, 30, 0.6, "square", 0.12, 0.05);
        }
        close() {
            this.music.pause();
            this.voice?.pause();
            removeEventListener("pointerdown", this.unlock);
            removeEventListener("keydown", this.unlock);
            this.ctx?.close().catch(() => {});
        }
    }

    // ---------- The 3D models ----------
    function models(THREE) {
        const canvasTexture = (width, height, draw) => {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            draw(canvas.getContext("2d"), width, height);
            return new THREE.CanvasTexture(canvas);
        };
        const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
        const box = (w, d, height, color, x, y, z, shadow = true) => {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, height), lambert(color));
            mesh.position.set(x, y, z);
            mesh.castShadow = shadow;
            mesh.receiveShadow = shadow;
            return mesh;
        };

        // The clown wig seen from above: a hexagon with six coloured wedges
        const wigTop = canvasTexture(128, 128, (g, w, hh) => {
            WIG.forEach((color, i) => {
                g.fillStyle = color;
                g.beginPath();
                g.moveTo(w / 2, hh / 2);
                g.arc(w / 2, hh / 2, w, (i * Math.PI) / 3, ((i + 1) * Math.PI) / 3);
                g.closePath();
                g.fill();
            });
            g.fillStyle = "rgba(0,0,0,.18)";
            g.beginPath();
            g.arc(w / 2, hh / 2, w * 0.1, 0, Math.PI * 2);
            g.fill();
        });
        const wigSide = canvasTexture(96, 16, (g, w, hh) => {
            WIG.forEach((color, i) => {
                g.fillStyle = color;
                g.fillRect((i * w) / 6, 0, w / 6 + 1, hh);
            });
        });

        function Player() {
            const player = new THREE.Group();
            // the body, a white shirt with a blue collar
            player.add(box(12, 12, 13, 0xffffff, 0, 0, 6.5));
            player.add(box(13, 13, 3, 0x2f5bff, 0, 0, 12));
            // the face under the wig, the red nose at the front (+y)
            player.add(box(9, 3, 6, 0xf1c9a5, 0, 6, 17));
            const nose = new THREE.Mesh(new THREE.SphereGeometry(3, 8, 6), lambert(0xff2a2a));
            nose.position.set(0, 8.5, 16);
            nose.castShadow = true;
            player.add(nose);
            [-2.6, 2.6].forEach((x) => player.add(box(1.4, 1.4, 1.6, 0x222222, x, 7.6, 18.6, false)));
            // the wig: a hexagonal prism, wedges on top
            const geometry = new THREE.CylinderGeometry(10.5, 10.5, 9, 6);
            geometry.rotateX(Math.PI / 2);
            const wig = new THREE.Mesh(geometry, [
                new THREE.MeshLambertMaterial({ map: wigSide, flatShading: true }),
                new THREE.MeshLambertMaterial({ map: wigTop }),
                lambert(0x2f5bff),
            ]);
            wig.position.z = 23;
            wig.castShadow = true;
            wig.receiveShadow = true;
            player.add(wig);

            const container = new THREE.Group();
            container.add(player);
            return container;
        }

        // A pink kart (like the one of Maiakart: a low body, big black wheels, an engine and two
        // exhaust pipes at the back, a purple bumper, a driver with brown hair). It goes to +x.
        function Wheel(x, y, radius) {
            const wheel = new THREE.Group();
            const tyre = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 7, 12), lambert(0x1d1d22));
            tyre.castShadow = true;
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.45, radius * 0.45, 7.6, 8), lambert(0xb5bac0));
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
                const pipe = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 10, 8), lambert(0x2b2b30));
                pipe.rotation.z = Math.PI / 2;
                pipe.position.set(-30, y, 14);
                pipe.castShadow = true;
                kart.add(pipe);
            });
            // the driver: a pink suit, brown hair
            kart.add(box(8, 12, 10, 0xff9ad0, -4, 0, 25));
            const hair = new THREE.Mesh(new THREE.SphereGeometry(6.5, 8, 6), lambert(0x6a3a1f));
            hair.position.set(-4, 0, 34);
            hair.castShadow = true;
            kart.add(hair);
            kart.add(box(2, 8, 5, 0xf1c9a5, 0.5, 0, 33, false));
            // the wheels
            kart.add(Wheel(19, -15, 7.5), Wheel(19, 15, 7.5), Wheel(-20, -15, 8.5), Wheel(-20, 15, 8.5));
            return kart;
        }

        function Truck(initialTileIndex, direction, color) {
            const truck = new THREE.Group();
            truck.position.x = initialTileIndex * tileSize;
            if (!direction) truck.rotation.z = Math.PI;
            truck.add(box(70, 35, 35, 0xf3d9ff, -15, 0, 25));
            truck.add(box(30, 30, 30, color, 35, 0, 20));
            truck.add(box(2, 24, 10, 0xdff4ff, 50.5, 0, 26, false)); // windscreen
            [37, 5, -35].forEach((x) => {
                const wheel = new THREE.Mesh(new THREE.BoxGeometry(12, 33, 12), lambert(0x333333));
                wheel.position.set(x, 0, 6);
                truck.add(wheel);
            });
            return truck;
        }

        function Grass(rowIndex) {
            const grass = new THREE.Group();
            grass.position.y = rowIndex * tileSize;
            const section = (color) =>
                new THREE.Mesh(new THREE.BoxGeometry(tilesPerRow * tileSize, tileSize, 3), new THREE.MeshLambertMaterial({ color }));
            const middle = section(0xbaf455);
            middle.receiveShadow = true;
            const left = section(0x99c846);
            left.position.x = -tilesPerRow * tileSize;
            const right = section(0x99c846);
            right.position.x = tilesPerRow * tileSize;
            grass.add(middle, left, right);
            return grass;
        }

        function Road(rowIndex) {
            const road = new THREE.Group();
            road.position.y = rowIndex * tileSize;
            const section = (color) =>
                new THREE.Mesh(new THREE.PlaneGeometry(tilesPerRow * tileSize, tileSize), new THREE.MeshLambertMaterial({ color }));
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
            return tree;
        }

        return { Player, Kart, Truck, Grass, Road, Tree };
    }

    // ---------- The game ----------
    function mount(container) {
        let alive = true;
        let dispose = () => {};

        // ---------- Markup ----------
        const score = h("b", {}, "0");
        const hud = h("div", { class: "kk__hud" }, h("span", { class: "kk__chip kk__chip--score", "data-label": "SCORE" }, score));
        const canvas = h("canvas", { class: "sq__canvas", "aria-label": "Maia-squive" });

        const text = h("p", { class: "kk__text blink", role: "status" }, "INSERT COIN");
        const result = h("p", { class: "sq__result", hidden: true });
        const saved = h("p", { class: "kk__saved", role: "status", hidden: true });
        const coin = h("button", { type: "button", class: "kk__coin", disabled: true, onclick: () => play() }, "Chargement…");
        const home = h("div", { class: "kk__home" }, h("h2", {}, "Maia-squive"), text, result, saved, coin);

        const sfx = new Sfx();
        const mute = h("button", {
            type: "button",
            class: "kk__tool",
            "aria-label": "Couper le son",
            "aria-pressed": "false",
            onclick: () => {
                const off = sfx.toggleMute();
                mute.setAttribute("aria-pressed", String(off));
                mute.setAttribute("aria-label", off ? "Remettre le son" : "Couper le son");
            },
        }, h("img", { src: `${ICONS}volume.ico`, alt: "", draggable: "false" }), h("span", { class: "kk__cross", "aria-hidden": "true" }));
        const replayButton = h("button", {
            type: "button",
            class: "kk__tool",
            "aria-label": "Recommencer",
            onclick: () => play(),
        }, h("img", { src: `${ICONS}replay.ico`, alt: "", draggable: "false" }));
        const tools = h("div", { class: "kk__tools" }, mute, replayButton);
        const view = h("div", { class: "kk__view" }, canvas, hud, home, tools);

        // The pad: a tap is a step (held, it repeats)
        const keys = {};
        const padKey = (label, aria, move) => {
            let timer = 0;
            const stop = () => {
                clearInterval(timer);
                keys[move]?.classList.remove("is-down");
            };
            const key = h("button", {
                type: "button",
                class: "kk__key",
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
        const pad = h("div", { class: "kk__pad sq__pad" },
            padKey("◀", "Aller à gauche", "left"),
            padKey("▲", "Avancer", "forward"),
            padKey("▼", "Reculer", "backward"),
            padKey("▶", "Aller à droite", "right"));
        const guide = h("p", { class: "kk__guide" },
            h("span", {}, h("kbd", {}, "←"), h("kbd", {}, "↑"), h("kbd", {}, "↓"), h("kbd", {}, "→"), "se déplacer"));

        const root = h("div", { class: "kk sq" }, view, pad, guide);
        container.append(root);

        // ---------- State ----------
        let state = "loading"; // "loading", "title", "playing" or "over"
        let startedAt = 0;
        let bestRow = 0; // the furthest row reached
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
                    text.textContent = "WEBGL INDISPONIBLE";
                    text.classList.remove("blink");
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

            // ----- light and camera -----
            const light = new THREE.DirectionalLight();
            light.position.set(-100, -100, 200);
            light.up.set(0, 0, 1);
            light.castShadow = true;
            light.shadow.mapSize.width = 2048;
            light.shadow.mapSize.height = 2048;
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

            const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, canvas });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.shadowMap.enabled = true;

            const resize = () => {
                const width = view.clientWidth || 300;
                const height = view.clientHeight || 400;
                renderer.setSize(width, height, false);
                // the scene always shows 250 units of the smaller side
                const size = 250;
                const ratio = width / height;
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
            const generateForest = () => {
                const occupied = new Set();
                const trees = Array.from({ length: 4 }, () => {
                    let tileIndex;
                    do tileIndex = THREE.MathUtils.randInt(minTileIndex, maxTileIndex);
                    while (occupied.has(tileIndex));
                    occupied.add(tileIndex);
                    return { tileIndex, height: randomElement([20, 45, 60]) };
                });
                return { type: "forest", trees };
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
                    return { initialTileIndex, color: randomElement(PINKS) };
                });
                return { type, direction, speed, vehicles };
            };
            const generateRow = () => {
                const type = randomElement(["car", "truck", "forest"]);
                if (type === "car") return generateLane("car", 3, 1);
                if (type === "truck") return generateLane("truck", 2, 2);
                return generateForest();
            };

            const addRows = () => {
                const rows = Array.from({ length: 20 }, generateRow);
                const startIndex = metadata.length;
                metadata.push(...rows);
                rows.forEach((rowData, index) => {
                    const rowIndex = startIndex + index + 1;
                    if (rowData.type === "forest") {
                        const row = m.Grass(rowIndex);
                        rowData.trees.forEach(({ tileIndex, height }) => row.add(m.Tree(tileIndex, height)));
                        map.add(row);
                        return;
                    }
                    const row = m.Road(rowIndex);
                    rowData.vehicles.forEach((vehicle) => {
                        const make = rowData.type === "car" ? m.Kart : m.Truck;
                        vehicle.ref = make(vehicle.initialTileIndex, rowData.direction, vehicle.color);
                        row.add(vehicle.ref);
                    });
                    map.add(row);
                });
            };
            const initializeMap = () => {
                metadata.length = 0;
                map.remove(...map.children);
                for (let rowIndex = 0; rowIndex > -10; rowIndex--) map.add(m.Grass(rowIndex));
                addRows();
            };
            const initializePlayer = () => {
                player.position.set(0, 0, 0);
                player.children[0].position.z = 0;
                player.children[0].rotation.z = 0;
                position.currentRow = 0;
                position.currentTile = 0;
                bestRow = 0;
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
            };
            const stepCompleted = () => {
                const direction = movesQueue.shift();
                if (direction === "forward") position.currentRow += 1;
                if (direction === "backward") position.currentRow -= 1;
                if (direction === "left") position.currentTile -= 1;
                if (direction === "right") position.currentTile += 1;
                if (position.currentRow > metadata.length - 10) addRows();
                bestRow = Math.max(bestRow, position.currentRow);
                score.textContent = String(bestRow);
            };

            const moveClock = new THREE.Clock(false);
            const animatePlayer = () => {
                if (!movesQueue.length) return;
                if (!moveClock.running) {
                    moveClock.start();
                    sfx.hop();
                }
                const progress = Math.min(1, moveClock.getElapsedTime() / STEP);

                const startX = position.currentTile * tileSize;
                const startY = position.currentRow * tileSize;
                let endX = startX;
                let endY = startY;
                if (movesQueue[0] === "left") endX -= tileSize;
                if (movesQueue[0] === "right") endX += tileSize;
                if (movesQueue[0] === "forward") endY += tileSize;
                if (movesQueue[0] === "backward") endY -= tileSize;
                player.position.x = THREE.MathUtils.lerp(startX, endX, progress);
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
                }
            };

            const clock = new THREE.Clock();
            const animateVehicles = () => {
                const delta = Math.min(clock.getDelta(), 0.1);
                const beginningOfRow = (minTileIndex - 2) * tileSize;
                const endOfRow = (maxTileIndex + 2) * tileSize;
                metadata.forEach((rowData) => {
                    if (rowData.type === "forest") return;
                    rowData.vehicles.forEach(({ ref }) => {
                        if (rowData.direction) {
                            ref.position.x = ref.position.x > endOfRow ? beginningOfRow : ref.position.x + rowData.speed * delta;
                        } else {
                            ref.position.x = ref.position.x < beginningOfRow ? endOfRow : ref.position.x - rowData.speed * delta;
                        }
                    });
                });
            };

            const playerBox = new THREE.Box3();
            const vehicleBox = new THREE.Box3();
            const hitTest = () => {
                const row = metadata[position.currentRow - 1];
                if (!row || row.type === "forest") return;
                playerBox.setFromObject(player.children[0]);
                for (const { ref } of row.vehicles) {
                    vehicleBox.setFromObject(ref);
                    if (playerBox.intersectsBox(vehicleBox)) return gameOver();
                }
            };

            // ----- the game: title, play, game over -----
            const api = () => window.BEYZONE_DB;
            const gameOver = async () => {
                if (state !== "playing") return;
                state = "over";
                movesQueue.length = 0;
                sfx.crash();
                sfx.say();
                const hops = bestRow;
                const finalScore = hops * FACTOR; // the score is multiplied on the death
                const time = Math.round(performance.now() - startedAt);
                root.classList.remove("is-playing");
                text.textContent = "GAME OVER";
                text.classList.remove("blink");
                result.textContent = `${hops} × ${FACTOR} = ${finalScore} PTS`;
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
                    const { data, error } = await api().rpc("squive_finish", { score: finalScore, hops, time_ms: time });
                    if (error) throw new Error(error.message);
                    if (alive) saved.textContent = `Enregistré · record : ${data.bestScore.toLocaleString("fr-FR")} pts`;
                } catch (error) {
                    console.error("[Beyzone] Maia-squive : résultat refusé :", error.message);
                    if (alive) saved.textContent = "Résultat non enregistré";
                }
            };

            const initializeGame = () => {
                initializePlayer();
                initializeMap();
                score.textContent = "0";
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
                const move = moves[event.key];
                if (!move || event.repeat && movesQueue.length) return;
                if (state === "playing") {
                    event.preventDefault(); // (no scrolling)
                    queueMove(move);
                }
            };
            addEventListener("keydown", onKey);
            let from = null;
            const onDown = (event) => {
                if (event.target.closest?.(".kk__home, .kk__tools")) return;
                from = [event.clientX, event.clientY];
            };
            const onUp = (event) => {
                if (!from) return;
                const dx = event.clientX - from[0];
                const dy = event.clientY - from[1];
                from = null;
                if (Math.hypot(dx, dy) < 14) return queueMove("forward"); // a tap
                if (Math.abs(dx) > Math.abs(dy)) queueMove(dx > 0 ? "right" : "left");
                else queueMove(dy > 0 ? "backward" : "forward");
            };
            view.addEventListener("pointerdown", onDown);
            view.addEventListener("pointerup", onUp);

            initializeGame();
            renderer.setAnimationLoop(() => {
                animateVehicles();
                if (state === "playing") {
                    animatePlayer();
                    hitTest();
                }
                renderer.render(scene, camera);
            });

            state = "title";
            coin.disabled = false;
            coin.textContent = "Toucher pour jouer";

            return () => {
                renderer.setAnimationLoop(null);
                observer.disconnect();
                removeEventListener("keydown", onKey);
                view.removeEventListener("pointerdown", onDown);
                view.removeEventListener("pointerup", onUp);
                renderer.dispose();
            };
        }

        return () => {
            alive = false;
            dispose();
            sfx.close();
            root.remove();
        };
    }

    window.BEYZONE_APPS = { ...window.BEYZONE_APPS, "Jeu Maia-squive": mount };
})();
