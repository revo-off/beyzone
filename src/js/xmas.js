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
    const SONG_VOLUME = 0.3;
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
    let scale = 1; // the music level of a game that is open (its slider), 1 otherwise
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
    const startSnow = () => {
        if (frame) return;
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
    const song = new Audio(new URL(SONG, document.baseURI).href);
    song.loop = true;
    song.preload = "auto";
    const level = () => {
        song.volume = Math.min(1, SONG_VOLUME * scale);
    };
    let waiting = false;
    const play = () => {
        level();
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
        document.documentElement.classList.toggle("is-xmas", on);
        fade(() => wall.classList.toggle("is-on", on), animated);
        if (on) {
            startSnow();
            play();
        } else {
            stopSnow();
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
        // a game that is open scales the Christmas song with its music slider (0..1); 1 when it closes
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
