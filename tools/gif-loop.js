// Scan (and optionally fix) the loop count of GIF files.
// usage: node gifloop.js <dir> [--fix <backupDir>]
const fs = require("fs");
const path = require("path");

const [dir, flag, backupDir] = process.argv.slice(2);
const fix = flag === "--fix";
const SIG = Buffer.from("NETSCAPE2.0");

// Walks the GIF blocks properly (not a blind byte search) to find the loop extension
function inspect(buf) {
    if (buf.slice(0, 3).toString() !== "GIF") return { error: "not a gif" };
    let pos = 13;
    const flags = buf[10];
    if (flags & 0x80) pos += 3 * (1 << ((flags & 7) + 1)); // global colour table
    let frames = 0;
    let loop = null; // null = no extension (plays once)
    let loopOffset = -1;
    let firstFrameStart = -1;
    const skipSubBlocks = () => {
        while (pos < buf.length && buf[pos] !== 0) pos += buf[pos] + 1;
        pos++; // terminator
    };
    while (pos < buf.length) {
        const b = buf[pos];
        if (b === 0x3b) break; // trailer
        if (b === 0x21) {
            const label = buf[pos + 1];
            if (label === 0xff && buf[pos + 2] === 11 && buf.slice(pos + 3, pos + 14).equals(SIG)) {
                // 21 FF 0B NETSCAPE2.0 03 01 lo hi 00
                loop = buf[pos + 16] | (buf[pos + 17] << 8);
                loopOffset = pos + 16;
            }
            if (firstFrameStart < 0 && (label === 0xf9 || label === 0xff || label === 0xfe)) {
                if (label === 0xf9) firstFrameStart = pos; // graphic control of frame 1
            }
            pos += 2;
            skipSubBlocks();
        } else if (b === 0x2c) {
            if (firstFrameStart < 0) firstFrameStart = pos;
            frames++;
            const lf = buf[pos + 9];
            pos += 10;
            if (lf & 0x80) pos += 3 * (1 << ((lf & 7) + 1)); // local colour table
            pos++; // LZW min code size
            skipSubBlocks();
        } else {
            return { error: "unexpected byte 0x" + b.toString(16) + " at " + pos };
        }
    }
    return { frames, loop, loopOffset, firstFrameStart };
}

const NETSCAPE_INFINITE = Buffer.from([0x21, 0xff, 0x0b, ...SIG, 0x03, 0x01, 0x00, 0x00, 0x00]);

const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".gif"));
let toFix = 0;
for (const f of files) {
    const p = path.join(dir, f);
    const buf = fs.readFileSync(p);
    const info = inspect(buf);
    let verdict;
    if (info.error) verdict = "ERROR " + info.error;
    else if (info.frames < 2) verdict = "static (" + info.frames + " frame)";
    else if (info.loop === 0) verdict = "infinite";
    else if (info.loop === null) verdict = "NO loop extension -> plays once";
    else verdict = "loops " + info.loop + " time(s) -> stops";
    console.log(f.padEnd(24), String(info.frames).padStart(4), "frames  ", verdict);

    if (fix && !info.error && info.frames > 1 && info.loop !== 0) {
        toFix++;
        fs.mkdirSync(backupDir, { recursive: true });
        fs.copyFileSync(p, path.join(backupDir, f));
        let out;
        if (info.loop === null) {
            // insert the extension right after the global colour table, before the first frame data
            const flags = buf[10];
            let at = 13;
            if (flags & 0x80) at += 3 * (1 << ((flags & 7) + 1));
            out = Buffer.concat([buf.slice(0, at), NETSCAPE_INFINITE, buf.slice(at)]);
        } else {
            out = Buffer.from(buf);
            out[info.loopOffset] = 0;
            out[info.loopOffset + 1] = 0;
        }
        const check = inspect(out);
        if (check.error || check.loop !== 0 || check.frames !== info.frames) {
            console.log("   !! patch check failed for", f, check);
            continue;
        }
        fs.writeFileSync(p, out);
        console.log("   -> patched to loop forever");
    }
}
console.log(fix ? `${toFix} file(s) needed a fix` : "scan only (use --fix <backupDir> to patch)");
