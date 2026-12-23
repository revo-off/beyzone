"""Puts the new files of ressources/ in place in the site (run update-resources.bat).

What happens depends on the folder:
  stickers/  loop forever, preview in thumbs/, listed in the Gif Maker
  gifs/      loop forever, preview in thumbs/ (the bank plays a GIF only on hover), listed for the Paint window of the "virus"
  overlays/  listed in the Gif Effect "Overlay" tab
  editable/  gs<name>.gif: added to catalog.json, green screen tracked.
             <name>.gif (same GIF without green screen): "transparent" option

--all processes everything again, not only what changed.
needs: pip install pillow numpy   (and node, to fix GIFs that don't loop)
"""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageSequence

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / "tools"
RES = ROOT / "ressources"
EDITABLE = RES / "editable"
STATE = TOOLS / "resources-state.json"  # fingerprints of the last run
LIST = ROOT / "src" / "js" / "resources.js"
PICTURES = {".gif", ".png", ".jpg", ".jpeg", ".webp"}
HEAVY = 3 * 1024 * 1024


def pictures(folder):
    if not folder.is_dir():
        return []
    return sorted((f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in PICTURES),
                  key=lambda f: f.name.lower())


def fingerprint(data):
    return hashlib.sha1(data).hexdigest()


def scan():
    found = {}
    for kind in ("stickers", "gifs", "overlays", "editable"):
        for file in pictures(RES / kind):
            found[f"{kind}/{file.name}"] = fingerprint(file.read_bytes())
    return found


def read_catalog():
    path = EDITABLE / "catalog.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else []


def run(script, *args):
    subprocess.run([sys.executable, str(TOOLS / script), *args], check=True)


def make_loop(folder, names):
    """GIFs that play only once are patched (the original goes to tools/backup)."""
    if not any(n.lower().endswith(".gif") for n in names):
        return
    node = shutil.which("node")
    if not node:
        print("  ! node introuvable : la boucle des GIF n'a pas été vérifiée")
        return
    backup = TOOLS / "backup" / folder.name
    subprocess.run([node, str(TOOLS / "gif-loop.js"), str(folder), "--fix", str(backup)],
                   check=True, stdout=subprocess.DEVNULL)


def gif_facts(file):
    with Image.open(file) as gif:
        durations = [f.info.get("duration", 0) for f in ImageSequence.Iterator(gif)]
        return {"frames": len(durations), "durationMs": sum(durations),
                "width": gif.width, "height": gif.height}


def update_catalog():
    """Adds the new green screen GIFs, drops the removed ones. Hand edits are kept."""
    catalog = read_catalog()
    files = {f.name for f in pictures(EDITABLE)}
    kept = [e for e in catalog if e["file"] in files]
    for entry in catalog:
        if entry not in kept:
            print(f"  - {entry['id']} retiré du catalogue (fichier absent)")
            (EDITABLE / "tracks" / f"{entry['id']}.json").unlink(missing_ok=True)

    listed = {e["file"] for e in kept}
    for name in sorted(files - listed):
        if not (name.startswith("gs") and name.lower().endswith(".gif")):
            continue
        short = Path(name).stem[2:]
        kept.append({"id": Path(name).stem, "name": short, "file": name, "thumbnail": name,
                     "transparent": f"{short}.gif" in files, **gif_facts(EDITABLE / name)})
        print(f"  + {short} ajouté au catalogue")

    for entry in kept:
        entry.update(gif_facts(EDITABLE / entry["file"]))  # the file may have been replaced

    used = {e["file"] for e in kept} | {f"{e['name']}.gif" for e in kept}
    for name in sorted(files - used):
        print(f"  ! editable/{name} ignoré : le GIF à fond vert doit s'appeler gs{name}")

    if kept != read_catalog():
        (EDITABLE / "catalog.json").write_text(
            json.dumps(kept, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return kept


def gif_thumbs(only=None):
    """Still preview of each GIF of gifs/ (gifs/thumbs/<name>.webp): the frame at a third of the GIF (the first is often empty)."""
    out = RES / "gifs" / "thumbs"
    out.mkdir(exist_ok=True)
    for gif in pictures(RES / "gifs"):
        target = out / f"{gif.stem}.webp"
        if target.exists() and not (only and gif.name in only):
            continue
        with Image.open(gif) as image:
            image.seek(max(0, getattr(image, "n_frames", 1) // 3))
            frame = image.convert("RGBA")
        frame.thumbnail((240, 240))
        frame.save(target, quality=85)
    names = {f.stem for f in pictures(RES / "gifs")}
    for old in out.glob("*.webp"):
        if old.stem not in names:
            old.unlink()


def main():
    everything = "--all" in sys.argv
    old = {} if everything or not STATE.exists() else json.loads(STATE.read_text(encoding="utf-8"))
    files = scan()
    tracks = {e["id"]: fingerprint(json.dumps(e, sort_keys=True).encode()) for e in read_catalog()}
    old_files, old_entries = old.get("files", {}), old.get("entries", {})

    changed = {path for path, mark in files.items() if old_files.get(path) != mark}
    removed = set(old_files) - set(files)
    thumbs = RES / "stickers" / "thumbs"
    no_thumb = {f.name for f in pictures(RES / "stickers") if not (thumbs / f"{f.stem}.png").exists()}
    no_gif_thumb = {f.name for f in pictures(RES / "gifs") if not (RES / "gifs" / "thumbs" / f"{f.stem}.webp").exists()}
    no_track = {i for i in tracks if not (EDITABLE / "tracks" / f"{i}.json").exists()}
    edited = {i for i, mark in tracks.items() if old_entries.get(i) != mark}

    if not (changed or removed or no_thumb or no_gif_thumb or no_track or edited or not LIST.exists()):
        print("Aucune nouvelle ressource, rien à faire.")
        return

    for path in sorted(changed):
        print(f"  {'nouveau' if path not in old_files else 'modifié'} : {path}")
    for path in sorted(removed):
        print(f"  supprimé : {path}")

    def names(kind):
        return {p.split("/", 1)[1] for p in changed if p.startswith(kind + "/")}

    # stickers and gifs
    for kind in ("stickers", "gifs"):
        make_loop(RES / kind, names(kind))
    todo = names("stickers") | no_thumb
    if todo:
        print("Miniatures des stickers…")
        run("sticker-thumbs.py", *sorted(todo))
    gif_thumbs(names("gifs"))
    stems = {f.stem for f in pictures(RES / "stickers")}
    if len(stems) < len(pictures(RES / "stickers")):
        print("  ! deux stickers ont le même nom avec des extensions différentes")
    if thumbs.is_dir():
        for thumb in thumbs.glob("*.png"):
            if thumb.stem not in stems:
                thumb.unlink()

    # green screen GIFs
    catalog = update_catalog()
    touched = names("editable")
    todo = [e["id"] for e in catalog
            if e["file"] in touched or f"{e['name']}.gif" in touched
            or f"editable/{e['name']}.gif" in removed
            or e["id"] in no_track or e["id"] in edited
            or old_entries.get(e["id"]) is None]
    if todo:
        print(f"Suivi du fond vert ({len(todo)} GIF), cela peut prendre une minute…")
        run("track-greenscreen.py", *todo)

    # list read by the site
    listing = {kind: [f.name for f in pictures(RES / kind)] for kind in ("stickers", "gifs", "overlays")}
    LIST.write_text(
        "// Generated by update-resources.bat: do not edit.\n"
        f"window.BEYZONE_RESOURCES = {json.dumps(listing, indent=4, ensure_ascii=False)};\n",
        encoding="utf-8")

    for path in sorted(changed):
        size = (RES / path).stat().st_size
        if size > HEAVY:
            print(f"  ! {path} pèse {size / 1048576:.1f} Mo : à compresser pour les téléphones")

    entries = {e["id"]: fingerprint(json.dumps(e, sort_keys=True).encode()) for e in catalog}
    STATE.write_text(json.dumps({"files": scan(), "entries": entries}, indent=1), encoding="utf-8")
    print("\nTerminé. Pour mettre en ligne :")
    print('  git add ressources src tools\n  git commit -m "Nouvelles ressources"\n  git push')


main()
