"""Small previews of the stickers for the Gif Maker (the originals weigh up to 9 MB).

usage:  python tools/sticker-thumbs.py [file names]   (needs: pip install pillow)
Without names: all stickers. Normally run by update-resources.bat.
"""
import sys
from pathlib import Path

from PIL import Image

FOLDER = Path(__file__).resolve().parent.parent / "ressources" / "stickers"
(FOLDER / "thumbs").mkdir(exist_ok=True)

for file in sorted(FOLDER.iterdir()):
    if file.suffix.lower() not in (".gif", ".png", ".jpg", ".jpeg", ".webp"):
        continue
    if sys.argv[1:] and file.name not in sys.argv[1:]:
        continue
    picture = Image.open(file)
    # animated: take the middle frame, the first one is sometimes empty
    picture.seek(getattr(picture, "n_frames", 1) // 2)
    picture = picture.convert("RGBA")
    picture.thumbnail((96, 96))
    picture.save(FOLDER / "thumbs" / f"{file.stem}.png", optimize=True)
    print(file.name)
