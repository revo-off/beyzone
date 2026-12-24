// Christmas mode, from 1 to 31 December every year. A pull cord hangs at the top of the desktop, with
// a Christmas ball at its end. Pull it down (a finger or the mouse): the cord goes back up into the
// ceiling, leaving the ball sticking out, the wallpaper changes in a white fade, snow settles on the
// taskbar and falls on every page, and the Christmas song plays (it replaces the music of the games).
// Pull the ball down again to stop it: the cord comes back, taut, like a switch.
// The state is kept in the browser. Styles in css/xmas.css.
window.BeyzoneXmas = (() => {
    "use strict";

    const KEY = "beyzone.xmas";
    const SONG = "../ressources/sounds/NoelSong.mp3"; // relative to index.html
    const WALLPAPER = "../ressources/background/wall/BG%20by%20Evane.webp";
    const SONG_VOLUME = 0.075;
    const REST = 5; // rem: length of the cord when the mode is off (taut)
    const RETRACTED = -1.7; // rem: when it is on the cord is in the ceiling and the ball sticks out (negative: above the edge)
    const MAX = 10.5; // rem: the farthest it can be pulled
    const TRIGGER = 2.2; // rem to pull to switch the mode
    const FLASH_UP = 700; // ms of the white fade in, then ms of the fade out
    const FLASH_DOWN = 1100;

    const December = () => new Date().getMonth() === 11;
    const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");

    let on = false;
    const listeners = new Set();

    const make = (tag, className, parent = document.body) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        parent?.append(node);
        return node;
    };

    // ---------- Elements ----------
    const wall = make("div", "xp-xmas__wall");
    wall.style.backgroundImage = `url("${new URL(WALLPAPER, document.baseURI).href}")`;
    const lights = make("canvas", "xp-xmas__lights"); // the lights of the garlands, twinkling over the wallpaper
    const cap = make("div", "xp-xmas__cap"); // the snow on the taskbar
    const canvas = make("canvas", "xp-xmas__snow");
    const flash = make("div", "xp-xmas__flash");

    // a Christmas ball: red, white and gold
    const ballSvg = `
        <svg viewBox="0 0 60 66" class="xp-xmas__ball" aria-hidden="true">
            <defs>
                <clipPath id="xp-xmas-clip"><circle cx="30" cy="38" r="25"/></clipPath>
                <radialGradient id="xp-xmas-shade" cx=".35" cy=".3" r=".8">
                    <stop offset="0" stop-color="#ff6b6b"/><stop offset=".55" stop-color="#d4202c"/><stop offset="1" stop-color="#8f0f1c"/>
                </radialGradient>
            </defs>
            <circle cx="30" cy="4" r="3.4" fill="none" stroke="#c99a2a" stroke-width="1.6"/>
            <rect x="23.5" y="6" width="13" height="9" rx="2.5" fill="#f3c93a" stroke="#b8861b"/>
            <rect x="23.5" y="9.5" width="13" height="1.6" fill="#b8861b" opacity=".55"/>
            <circle cx="30" cy="38" r="25" fill="url(#xp-xmas-shade)" stroke="#7a0c18" stroke-width="1.2"/>
            <g clip-path="url(#xp-xmas-clip)">
                <path d="M-6 44 Q15 28 30 40 T66 34 V50 Q45 58 30 48 T-6 60 Z" fill="#fff"/>
                <path d="M-6 44 Q15 28 30 40 T66 34" fill="none" stroke="#f3c93a" stroke-width="2.2"/>
                <path d="M-6 60 Q15 48 30 48 T66 50" fill="none" stroke="#f3c93a" stroke-width="2.2"/>
                <circle cx="17" cy="27" r="2.2" fill="#f3c93a"/><circle cx="30" cy="22" r="2.2" fill="#f3c93a"/><circle cx="43" cy="27" r="2.2" fill="#f3c93a"/>
                <circle cx="21" cy="57" r="2" fill="#f3c93a"/><circle cx="39" cy="58" r="2" fill="#f3c93a"/>
            </g>
            <ellipse cx="21" cy="26" rx="6" ry="9" fill="#fff" opacity=".35" transform="rotate(35 21 26)"/>
        </svg>`;

    const cord = make("div", "xp-xmas");
    const rope = make("div", "xp-xmas__rope", cord);
    const handle = make("div", "xp-xmas__handle", cord);
    handle.setAttribute("role", "button");
    handle.setAttribute("tabindex", "0");
    handle.setAttribute("aria-label", "Tirette de Noël : la tirer vers le bas pour activer le mode Noël ou le couper");
    handle.innerHTML = ballSvg;
    handle.insertAdjacentHTML("beforeend", '<span class="xp-xmas__tag" aria-hidden="true">Tire pour activer le thème de Noël !</span>');
    const setLength = (rem) => cord.style.setProperty("--len", `${rem}rem`);

    // ---------- Snow ----------
    const ctx = canvas.getContext("2d");
    let flakes = [];
    let frame = 0;
    let last = 0;
    let wide = 0;
    let high = 0;
    const resize = () => {
        const ratio = Math.min(devicePixelRatio || 1, 2);
        wide = innerWidth;
        high = innerHeight;
        canvas.width = Math.round(wide * ratio);
        canvas.height = Math.round(high * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        const count = Math.min(170, Math.max(40, Math.round((wide * high) / 9000)));
        while (flakes.length < count) flakes.push(newFlake(true));
        flakes.length = count;
    };
    const newFlake = (anywhere) => ({
        x: Math.random() * wide,
        y: anywhere ? Math.random() * high : -10,
        r: 1 + Math.random() * 2.6,
        speed: 25 + Math.random() * 45,
        sway: 8 + Math.random() * 18,
        phase: Math.random() * Math.PI * 2,
        rate: 0.6 + Math.random() * 1.2,
    });
    const snow = (now) => {
        frame = requestAnimationFrame(snow);
        const delta = Math.min((now - last) / 1000 || 0, 0.1);
        last = now;
        ctx.clearRect(0, 0, wide, high);
        for (const flake of flakes) {
            flake.y += flake.speed * delta;
            flake.phase += flake.rate * delta;
            if (flake.y > high + 10) Object.assign(flake, newFlake(false), { x: Math.random() * wide });
            const x = flake.x + Math.sin(flake.phase) * flake.sway;
            ctx.beginPath();
            ctx.arc(x, flake.y, flake.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255,255,255,${0.55 + flake.r / 8})`;
            ctx.fill();
        }
    };
    // ---------- Lights of the wallpaper ----------
    // Positions (in pixels of the 1920x1080 picture) of the bulbs of BG by Evane: [x, y, colour]
    // (colour 0: the warm gold of the garlands and of the tree). They follow the "cover" fit of the wallpaper.
    const BULBS = [[726,577,"0052ff"],[674,607,"ff9d00"],[824,692,"004eff"],[680,569,"ff0e00"],[708,512,"1eff00"],[1060,746,"ffaa00"],[721,744,"ff9800"],[957,670,"36ff00"],[703,587,"3eff00"],[733,532,"ffa700"],[979,774,"ff9000"],[970,681,"ffa300"],[642,295,"ffb500"],[977,813,"3aff00"],[664,449,"ff0a00"],[893,673,"ffa700"],[631,543,"ff0001"],[803,685,"ff9400"],[989,787,"0046ff"],[603,291,"0058ff"],[674,760,"ff9800"],[1048,756,"ff0600"],[722,604,"ffa500"],[653,562,"004bff"],[505,384,"ff0003"],[975,719,"ff0800"],[702,742,"ff0c00"],[656,606,"ff0600"],[686,594,"004aff"],[874,683,"0060ff"],[788,710,"ff0000"],[647,416,"ff9000"],[972,658,"0043ff"],[863,668,"ff0005"],[977,619,"ff0300"],[632,403,"ff0600"],[738,600,"ff0001"],[568,368,"ff0800"],[703,603,"2aff00"],[732,727,"003fff"],[986,758,"37ff00"],[991,803,"ff0300"],[654,763,"0058ff"],[962,645,"ff0200"],[1047,738,"0055ff"],[629,733,"ffb000"],[737,555,"ff0003"],[610,396,"30ff00"],[513,370,"005dff"],[577,313,"ff0500"],[991,611,"ffa800"],[960,701,"004bff"],[603,375,"0041ff"],[621,298,"28ff00"],[690,460,"0046ff"],[651,547,"ff9200"],[622,754,"ff0002"],[853,681,"0fff00"],[511,329,"ff0400"],[843,671,"0065ff"],[694,755,"27ff00"],[750,717,"35ff00"],[981,635,"2eff00"],[701,474,"ff9e00"],[639,752,"ffa300"],[633,743,"0048ff"],[966,737,"0043ff"],[586,381,"ff9400"],[668,292,"0062ff"],[980,780,"ff8800"],[631,418,"0047ff"],[663,752,"2cff00"],[735,511,"ff0009"],[1074,754,"2fff00"],[553,321,"004dff"],[632,287,"ff0800"],[552,351,"19ff00"],[767,723,"0042ff"],[591,381,"ff9600"],[971,825,"0057ff"],[529,315,"26ff00"],[535,359,"ffaa00"],[476,322,"ffb100"],[669,560,"49ff00"],[497,317,"004fff"],[700,489,"36ff00"],[503,358,"ffab00"],[501,374,"1fff00"],[567,305,"ffb600"],[55,557,0],[762,275,0],[1208,264,0],[470,248,0],[3,739,0],[16,793,0],[533,266,0],[46,267,0],[1443,276,0],[1917,466,0],[109,856,0],[415,255,0],[66,668,0],[69,856,0],[1880,468,0],[642,246,0],[22,698,0],[832,247,0],[1912,502,0],[38,634,0],[31,753,0],[796,280,0],[33,671,0],[57,606,0],[25,829,0],[1857,259,0],[1782,256,0],[1878,273,0],[27,871,0],[874,246,0],[34,443,0],[1891,376,0],[97,860,0],[1558,244,0],[662,258,0],[1891,335,0],[10,276,0],[999,251,0],[77,742,0],[107,253,0],[1013,251,0],[1379,243,0],[1573,246,0],[76,643,0],[1862,445,0],[545,268,0],[1704,251,0],[1730,274,0],[73,708,0],[64,818,0],[1097,235,0],[41,484,0],[104,816,0],[17,238,0],[205,231,0],[21,410,0],[9,264,0],[93,823,0],[1709,264,0],[1671,257,0],[13,767,0],[1918,262,0],[0,599,0],[801,262,0],[128,263,0],[69,765,0],[1287,247,0],[1309,263,0],[1291,216,0],[51,279,0],[498,258,0],[50,804,0],[1349,255,0],[1495,265,0],[1623,271,0],[1591,258,0],[108,791,0],[1034,263,0],[1154,285,0],[133,845,0],[581,259,0],[544,256,0],[1124,265,0],[1861,227,0]];
    const PICTURE = { w: 1920, h: 1080 };
    let lightsFrame = 0;
    const drawLights = (time) => {
        lightsFrame = requestAnimationFrame(drawLights);
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.round(innerWidth * ratio), h = Math.round(innerHeight * ratio);
        if (lights.width !== w || lights.height !== h) { lights.width = w; lights.height = h; }
        const cover = Math.max(w / PICTURE.w, h / PICTURE.h);
        const dx = (w - PICTURE.w * cover) / 2, dy = (h - PICTURE.h * cover) / 2;
        const context = lights.getContext("2d");
        context.clearRect(0, 0, w, h);
        context.globalCompositeOperation = "lighter";
        const t = time / 1000;
        BULBS.forEach(([x, y, color], i) => {
            // the coloured bulbs chase each other along the string, the gold ones twinkle on their own
            const level = color
                ? 0.5 + 0.5 * Math.sin(t * 2.6 - i * 0.9)
                : 0.5 + 0.5 * Math.sin(t * (1.1 + (i % 5) * 0.37) + i * 2.3);
            const glow = 0.15 + 0.85 * level * level;
            const cx = dx + x * cover, cy = dy + y * cover;
            const radius = (color ? 15 : 11) * cover * (0.7 + 0.5 * glow);
            const hex = color || "ffc766";
            const rgb = `${parseInt(hex.slice(0, 2), 16)},${parseInt(hex.slice(2, 4), 16)},${parseInt(hex.slice(4), 16)}`;
            const gradient = context.createRadialGradient(cx, cy, 0, cx, cy, radius);
            gradient.addColorStop(0, `rgba(255,255,240,${0.85 * glow})`);
            gradient.addColorStop(0.25, `rgba(${rgb},${0.7 * glow})`);
            gradient.addColorStop(1, `rgba(${rgb},0)`);
            context.fillStyle = gradient;
            context.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        });
    };
    const startLights = () => { if (!lightsFrame && !gameOpen && !matchMedia("(prefers-reduced-motion: reduce)").matches) lightsFrame = requestAnimationFrame(drawLights); };
    const stopLights = () => { cancelAnimationFrame(lightsFrame); lightsFrame = 0; };
    document.addEventListener("visibilitychange", () => {
        if (!on) return;
        if (document.hidden) stopLights(); else startLights();
    });

    const startSnow = () => {
        if (frame || gameOpen) return;
        resize();
        canvas.classList.add("is-on");
        last = performance.now();
        frame = requestAnimationFrame(snow);
        addEventListener("resize", resize);
    };
    const stopSnow = () => {
        cancelAnimationFrame(frame);
        frame = 0;
        canvas.classList.remove("is-on");
        removeEventListener("resize", resize);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    };

    // ---------- Music ----------
    let scale = 1; // the music level of the game that is open (its slider), 1 otherwise
    let gameOpen = 0; // a game is open: the desktop song, the snow and the lights rest (they would make it lag)
    const song = new Audio(new URL(SONG, document.baseURI).href);
    song.loop = true;
    song.preload = "auto";
    const desktopLevel = () => { // the music level chosen in the settings (shared with the sliders of the games)
        try {
            const value = Number(JSON.parse(localStorage.getItem("beyzone.volume"))?.music ?? 1);
            return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
        } catch {
            return 1;
        }
    };
    const level = () => {
        song.volume = Math.min(1, SONG_VOLUME * (gameOpen ? scale : desktopLevel()));
    };
    let waiting = false;
    let hushed = false; // another music replaces the song (the boss fight of the Raid)
    const play = () => {
        level();
        if (hushed) return;
        song.play().catch(() => {
            // not allowed yet (the page was just opened): the first tap or key starts it
            if (waiting) return;
            waiting = true;
            const retry = () => {
                removeEventListener("pointerdown", retry, true);
                removeEventListener("keydown", retry, true);
                waiting = false;
                if (on) song.play().catch(() => {});
            };
            addEventListener("pointerdown", retry, true);
            addEventListener("keydown", retry, true);
        });
    };

    // ---------- The mode ----------
    // fade through white: the page is covered, `change` happens, then it is uncovered
    const fade = (change, animated) => {
        if (!animated || reduced.matches) return change();
        flash.style.transition = `opacity ${FLASH_UP}ms ease-in`;
        flash.classList.add("is-up");
        setTimeout(() => {
            change();
            flash.style.transition = `opacity ${FLASH_DOWN}ms ease-out`;
            flash.classList.remove("is-up");
        }, FLASH_UP);
    };
    const remember = (value) => {
        try {
            if (value) localStorage.setItem(KEY, "1");
            else localStorage.removeItem(KEY);
        } catch {}
    };
    const apply = (value, animated) => {
        if (value === on) return;
        on = value;
        remember(on);
        if (on && animated) document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "noel" } })); // (achievements.js)
        document.documentElement.classList.toggle("is-xmas", on);
        fade(() => { wall.classList.toggle("is-on", on); lights.classList.toggle("is-on", on); }, animated);
        if (on) {
            startSnow();
            startLights();
            play();
        } else {
            stopSnow();
            setTimeout(() => { if (!on) stopLights(); }, 1500);
            song.pause();
        }
        setLength(on ? RETRACTED : REST);
        listeners.forEach((fn) => fn(on));
    };

    // ---------- The cord: pull it down, push it back up ----------
    let drag = null;
    handle.addEventListener("pointerdown", (event) => {
        if (event.button > 0) return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        const from = on ? RETRACTED : REST;
        drag = { y: event.clientY, from, length: from };
        cord.classList.add("is-dragged");
    });
    handle.addEventListener("pointermove", (event) => {
        if (!drag) return;
        // only downwards: the cord cannot be pushed up past where it is
        drag.length = Math.max(drag.from, Math.min(MAX, drag.from + (event.clientY - drag.y) / remPx()));
        setLength(drag.length);
    });
    const release = () => {
        if (!drag) return;
        const pulled = drag.length - drag.from;
        drag = null;
        cord.classList.remove("is-dragged");
        // pulled far enough: the mode switches (off: the cord goes up into the ceiling; on: it comes
        // back, taut). Otherwise it springs back where it was.
        if (pulled > TRIGGER) apply(!on, true);
        else setLength(on ? RETRACTED : REST);
    };
    handle.addEventListener("pointerup", release);
    handle.addEventListener("pointercancel", release);
    // keyboard: Enter or space switches it
    handle.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            apply(!on, true);
        }
    });

    // ---------- December only ----------
    const season = () => {
        const open = December();
        cord.hidden = !open;
        if (!open && on) apply(false, false);
        if (open && !on) {
            let stored = false;
            try {
                stored = localStorage.getItem(KEY) === "1";
            } catch {}
            if (stored) apply(true, false);
        }
    };
    cord.hidden = true;
    setLength(REST);
    season();
    setInterval(season, 60000);
    document.addEventListener("visibilitychange", () => !document.hidden && season());

    return {
        active: () => on,
        
        // a game opens (true) or closes (false): the snow and the lights of the desktop stop,
        // the Christmas song starts over as the music of the game; everything comes back when it closes
        setGame: (open) => {
            gameOpen = Math.max(0, gameOpen + (open ? 1 : -1));
            if (!gameOpen) scale = 1;
            if (!on) return;
            if (gameOpen) {
                // the song of the desktop stops, the game plays it from the start (one single source)
                song.pause();
                song.currentTime = 0;
                stopSnow();
                stopLights();
            } else {
                startSnow();
                startLights();
            }
            play();
        },
        refreshMusic: () => {
            level();
            document.dispatchEvent(new CustomEvent("xp:music-level")); // (raid.js: the music of the fight follows the same level)
        },
        // true: the song stops while another music plays (the boss fight); false: it comes back
        hush: (value) => {
            hushed = Boolean(value);
            if (hushed) song.pause();
            else if (on) play();
        },
        setScale: (value) => {
            scale = value;
            level();
        },
        onChange: (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
    };
})();
