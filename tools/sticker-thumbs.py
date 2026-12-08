"""Small previews of the stickers for the Gif Maker (the originals weigh up to 9 MB).

usage:  python tools/sticker-thumbs.py        (needs: pip install pillow)
Run it again after adding a sticker, and add its name to STICKERS in
src/js/gifmaker/app.js.
"""
from pathlib import Path

from PIL import Image

FOLDER = Path(__file__).resolve().parent.parent / "ressources" / "stickers"
(FOLDER / "thumbs").mkdir(exist_ok=True)

for file in sorted(FOLDER.iterdir()):
    if file.suffix not in (".gif", ".png"):
        continue
    picture = Image.open(file)
    # animated: take the middle frame, the first one is sometimes empty
    picture.seek(getattr(picture, "n_frames", 1) // 2)
    picture = picture.convert("RGBA")
    picture.thumbnail((96, 96))
    picture.save(FOLDER / "thumbs" / f"{file.stem}.png", optimize=True)
    print(file.name)
