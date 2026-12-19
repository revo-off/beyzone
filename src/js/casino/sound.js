// The sounds of Maiasino (Maiaroulette, Maiajack): the card sound is a file of the project, the
// others (the wheel and its ball, a win, a loss) are made on the spot with Web Audio, so there is
// nothing to load. They follow the level of the effects of the game buttons (volume.js).
// Use: BeyzoneCasinoSound.spin(ms), .win(big), .lose(), .deal()
(() => {
    "use strict";

    const CARD = "../ressources/sounds/cardflip.ogg"; // relative to index.html
    let context = null;

    const level = () => {
        try {
            const value = Number(JSON.parse(localStorage.getItem("beyzone.volume"))?.effects);
            return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
        } catch {
            return 1;
        }
    };
    const audio = () => {
        try {
            context ||= new (window.AudioContext || window.webkitAudioContext)();
            if (context.state === "suspended") context.resume();
            return context;
        } catch {
            return null;
        }
    };

    // a short note: frequency (Hz), start (s from now), duration (s), type, volume
    const note = (ctx, freq, at, length, type = "sine", volume = 0.25, to = null) => {
        const start = ctx.currentTime + at;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(Math.max(volume * level(), 0.0001), start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + length + 0.02);
    };

    // The wheel: ticks of the pockets that slow down with it, then the ball falling in with a clack
    const spin = (ms) => {
        const ctx = audio();
        if (!ctx || level() === 0) return;
        const seconds = ms / 1000;
        const ticks = 42;
        for (let k = 1; k <= ticks; k++) {
            const at = seconds * 0.92 * (1 - Math.pow(1 - k / ticks, 1 / 3));
            note(ctx, 1500 + (k % 2) * 200, at, 0.03, "square", 0.08);
        }
        note(ctx, 420, seconds - 1.5, 0.12, "triangle", 0.2, 180); // the ball drops
        note(ctx, 300, seconds - 0.25, 0.1, "triangle", 0.25, 120); // and stops
    };

    const win = (big = false) => {
        const ctx = audio();
        if (!ctx || level() === 0) return;
        const notes = big ? [523, 659, 784, 1047, 1319] : [523, 659, 784, 1047];
        notes.forEach((freq, i) => note(ctx, freq, i * 0.1, 0.28, "triangle", 0.28));
    };
    const lose = () => {
        const ctx = audio();
        if (!ctx || level() === 0) return;
        [392, 330, 262].forEach((freq, i) => note(ctx, freq, i * 0.16, 0.3, "sawtooth", 0.14, freq * 0.9));
    };

    // a card laid on the table (each new audio object: they can overlap)
    const deal = () => {
        const volume = level();
        if (volume === 0) return;
        const sound = new Audio(CARD);
        sound.volume = volume;
        sound.play().catch(() => {});
    };

    window.BeyzoneCasinoSound = { spin, win, lose, deal };
})();
