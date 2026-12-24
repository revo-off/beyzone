"""Draws the medals of the Achievements (ressources/Achievement/<key>.png), in pixel art
like ressources/app icons/star.png: a 32x32 drawing, black outline, 3 tones, enlarged x4.
The key of each medal is the one of src/js/achievements.js. Run: python tools/build-medals.py"""
import os
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "ressources", "Achievement")
SCALE = 4
INK = (30, 20, 28, 255)

# (rim, face, light, ribbon A, ribbon B) of the 10 steps of the evolving medals
TIERS = [
    ((120, 66, 28), (196, 118, 58), (240, 170, 104), (200, 50, 50), (240, 240, 240)),   # bronze
    ((98, 106, 122), (176, 186, 204), (232, 238, 248), (60, 110, 210), (240, 240, 240)),  # silver
    ((176, 118, 10), (250, 196, 40), (255, 238, 140), (200, 40, 50), (250, 200, 50)),   # gold
    ((18, 112, 60), (60, 206, 110), (170, 255, 190), (30, 150, 80), (240, 240, 240)),   # emerald
    ((14, 108, 130), (50, 200, 224), (170, 244, 255), (30, 140, 190), (240, 240, 240)), # aqua
    ((26, 52, 160), (70, 110, 240), (170, 196, 255), (30, 60, 190), (250, 200, 50)),    # sapphire
    ((98, 36, 150), (170, 90, 230), (222, 178, 255), (120, 50, 190), (250, 200, 50)),   # amethyst
    ((136, 14, 36), (230, 50, 70), (255, 150, 160), (200, 30, 50), (250, 200, 50)),     # ruby
    ((70, 130, 170), (214, 240, 255), (255, 255, 255), (80, 170, 230), (255, 255, 255)),  # diamond
    ((40, 30, 70), (70, 54, 120), (250, 214, 90), (30, 24, 56), (250, 200, 50)),        # obsidian and gold
    ((214, 150, 20), (28, 20, 46), (255, 244, 170), (120, 30, 190), (250, 200, 50)),    # the ultimate one: gold rim, black face
]
STEPS = {6: [0, 2, 3, 5, 7, 9], 7: [0, 1, 2, 4, 6, 8, 9], 10: list(range(10))}


def px(img, xy, color):
    img.putpixel(xy, color)


def outline(layer):
    """black outline around the opaque pixels of a layer"""
    alpha = layer.getchannel("A").point(lambda v: 255 if v > 0 else 0)
    grown = alpha.filter(ImageFilter.MaxFilter(3))
    edge = Image.new("RGBA", layer.size, INK)
    edge.putalpha(Image.eval(grown, lambda v: v).copy())
    result = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    result.alpha_composite(edge)
    result.alpha_composite(layer)
    return result


def medal_base(step, tier_count):
    rim, face, light, ribbon_a, ribbon_b = TIERS[step]
    img = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # wings behind the disc (high steps)
    if step >= 6:
        for sign in (-1, 1):
            cx = 16 + sign * 12
            d.polygon([(16 + sign * 9, 20), (cx + sign * 3, 12), (cx + sign * 4, 17), (cx + sign * 2, 22), (16 + sign * 9, 25)], fill=light)
            d.polygon([(16 + sign * 9, 22), (cx + sign * 3, 17), (cx + sign * 2, 22), (16 + sign * 9, 25)], fill=rim)
    # ribbon
    d.polygon([(8, 0), (15, 0), (19, 13), (13, 13)], fill=ribbon_a)
    d.polygon([(17, 0), (24, 0), (19, 13), (13, 13)], fill=ribbon_b)
    # crown spikes on top (the best steps)
    if step >= 8:
        for x in (11, 16, 21):
            d.polygon([(x - 2, 11), (x, 6), (x + 2, 11)], fill=light)
    # the disc: rim, face, highlight
    d.ellipse([4, 9, 27, 31], fill=rim)
    d.ellipse([6, 11, 25, 29], fill=face)
    d.arc([7, 12, 24, 28], 200, 290, fill=light, width=2)
    if step >= 2:  # rivets on the rim
        for p in [(15, 10), (15, 30), (5, 20), (26, 20)]:
            px(img, p, light)
    if step >= 4:  # sparkles
        for (x, y) in [(3, 8), (28, 9)]:
            for dx, dy in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)]:
                px(img, (x + dx, y + dy), (255, 255, 255, 255))
    return outline(img)


# ---------- emblems (16 x 16) ----------
def rect(d, x0, y0, x1, y1, c):
    d.rectangle([x0, y0, x1, y1], fill=c)


def emblem_flag(d):
    rect(d, 3, 1, 4, 14, (120, 76, 40)); d.polygon([(5, 2), (14, 5), (5, 9)], fill=(60, 200, 90)); d.polygon([(5, 2), (14, 5), (12, 5), (5, 4)], fill=(150, 250, 170))
def emblem_smile(d):
    d.ellipse([1, 1, 14, 14], fill=(255, 214, 60)); d.ellipse([1, 1, 14, 14], outline=(214, 150, 20))
    rect(d, 4, 5, 5, 7, INK); rect(d, 10, 5, 11, 7, INK); d.arc([4, 5, 11, 12], 20, 160, fill=INK, width=1)
def emblem_ice(d):
    d.polygon([(2, 4), (11, 2), (14, 5), (13, 13), (4, 14), (1, 10)], fill=(150, 220, 250)); d.polygon([(2, 4), (11, 2), (8, 6), (4, 7)], fill=(235, 250, 255))
    for p in [(8, 6), (7, 8), (9, 9), (8, 11), (10, 13)]: px_ = d.point(p, fill=(255, 255, 255))
def emblem_screen(d):
    rect(d, 1, 2, 14, 11, (60, 64, 80)); rect(d, 2, 3, 13, 10, (110, 200, 235)); rect(d, 6, 12, 9, 13, (60, 64, 80)); rect(d, 4, 14, 11, 14, (60, 64, 80))
    for line in [[(8, 3), (6, 6), (9, 7), (7, 10)], [(6, 6), (3, 5)], [(9, 7), (13, 8)]]: d.line(line, fill=(255, 255, 255))
    d.point((8, 6), fill=(255, 80, 80))
def emblem_palette(d):
    d.ellipse([1, 3, 14, 14], fill=(214, 160, 96)); d.ellipse([9, 9, 12, 12], fill=(0, 0, 0, 0))
    for (x, y, c) in [(4, 6, (230, 50, 50)), (7, 4, (250, 210, 50)), (11, 5, (60, 190, 90)), (4, 10, (60, 110, 230))]: rect(d, x, y, x + 1, y + 1, c)
    d.line([(13, 0), (8, 8)], fill=(90, 60, 40), width=1); rect(d, 12, 0, 14, 1, (230, 50, 50))
def emblem_firework(d):
    cols = [(255, 90, 80), (255, 210, 60), (110, 200, 255)]
    for i, (dx, dy) in enumerate([(0, -6), (4, -4), (6, 0), (4, 4), (0, 6), (-4, 4), (-6, 0), (-4, -4)]):
        d.line([(8, 8), (8 + dx, 8 + dy)], fill=cols[i % 3]); d.point((8 + dx, 8 + dy), fill=(255, 255, 255))
    rect(d, 7, 7, 8, 8, (255, 255, 255))
def emblem_wheel(d):
    d.ellipse([1, 1, 14, 14], outline=(60, 60, 70), width=3); rect(d, 7, 2, 8, 13, (60, 60, 70)); rect(d, 2, 7, 13, 8, (60, 60, 70)); d.ellipse([5, 5, 10, 10], fill=(230, 50, 50))
def emblem_pack(d):
    rect(d, 3, 1, 12, 14, (70, 110, 240)); rect(d, 3, 1, 12, 3, (150, 180, 255)); rect(d, 3, 12, 12, 14, (40, 70, 190))
    d.polygon([(8, 5), (9, 7), (11, 7), (9, 9), (10, 11), (8, 10), (6, 11), (7, 9), (5, 7), (7, 7)], fill=(255, 220, 70))
def emblem_mega(d):
    rect(d, 3, 1, 12, 14, (250, 196, 40)); rect(d, 3, 1, 12, 3, (255, 240, 150)); rect(d, 3, 12, 12, 14, (190, 130, 10))
    d.polygon([(8, 4), (9, 7), (12, 7), (10, 9), (11, 12), (8, 10), (5, 12), (6, 9), (4, 7), (7, 7)], fill=(255, 90, 80))
    for p in [(1, 3), (14, 10), (2, 12)]: d.point(p, fill=(255, 255, 255))
def emblem_chevrons(d):
    for y, c in [(1, (150, 250, 170)), (6, (60, 200, 90)), (11, (30, 140, 70))]:
        d.polygon([(8, y), (14, y + 5), (11, y + 5), (8, y + 3), (5, y + 5), (2, y + 5)], fill=c)
def emblem_crash(d):
    # two little cars head on, sparks between them
    rect(d, 0, 6, 6, 11, (60, 120, 240)); rect(d, 1, 4, 4, 6, (150, 200, 255)); rect(d, 1, 12, 2, 13, (40, 40, 50)); rect(d, 5, 12, 6, 13, (40, 40, 50))
    rect(d, 9, 6, 15, 11, (230, 60, 60)); rect(d, 11, 4, 14, 6, (255, 170, 170)); rect(d, 9, 12, 10, 13, (40, 40, 50)); rect(d, 13, 12, 14, 13, (40, 40, 50))
    d.polygon([(7, 3), (8, 6), (10, 4), (9, 8), (12, 8), (9, 10), (11, 13), (8, 11), (6, 14), (7, 10), (4, 9), (7, 8)], fill=(255, 215, 60))
    rect(d, 7, 7, 8, 9, (255, 255, 255))
def emblem_trophy(d):
    rect(d, 4, 1, 11, 7, (250, 196, 40)); d.polygon([(4, 7), (11, 7), (9, 10), (6, 10)], fill=(250, 196, 40)); rect(d, 7, 10, 8, 12, (200, 140, 20)); rect(d, 4, 12, 11, 14, (170, 110, 20))
    d.arc([0, 1, 5, 6], 90, 270, fill=(250, 196, 40)); d.arc([10, 1, 15, 6], 270, 90, fill=(250, 196, 40)); rect(d, 5, 2, 6, 5, (255, 240, 150))
def emblem_clown(d):
    d.ellipse([2, 5, 13, 15], fill=(250, 210, 180))
    for i, c in enumerate([(47, 206, 75), (39, 183, 255), (47, 91, 255), (255, 58, 58), (255, 154, 31), (123, 226, 58)]):
        d.pieslice([0, 0, 15, 12], 180 + i * 30, 210 + i * 30, fill=c)
    rect(d, 4, 8, 5, 9, INK); rect(d, 10, 8, 11, 9, INK); d.ellipse([6, 10, 9, 13], fill=(240, 40, 40))
def emblem_cat(d):
    d.polygon([(1, 1), (6, 4), (2, 8)], fill=(150, 120, 90)); d.polygon([(14, 1), (9, 4), (13, 8)], fill=(150, 120, 90))
    d.ellipse([1, 3, 14, 15], fill=(176, 142, 104)); d.polygon([(2, 2), (5, 4), (3, 6)], fill=(255, 170, 170)); d.polygon([(13, 2), (10, 4), (12, 6)], fill=(255, 170, 170))
    rect(d, 4, 7, 5, 9, (120, 230, 120)); rect(d, 10, 7, 11, 9, (120, 230, 120)); rect(d, 4, 8, 5, 8, INK); rect(d, 10, 8, 11, 8, INK); rect(d, 7, 10, 8, 11, (240, 130, 150))
    d.line([(0, 10), (3, 11)], fill=(240, 240, 240)); d.line([(15, 10), (12, 11)], fill=(240, 240, 240))
def emblem_cyber(d):
    d.ellipse([2, 1, 13, 15], fill=(52, 42, 90)); rect(d, 2, 5, 13, 9, (40, 240, 255)); rect(d, 2, 5, 13, 6, (200, 255, 255)); rect(d, 5, 5, 6, 9, (255, 60, 190))
    rect(d, 4, 12, 11, 12, (255, 60, 190)); d.line([(12, 0), (14, 3)], fill=(40, 240, 255)); d.point((14, 3), fill=(255, 60, 190)); rect(d, 1, 7, 1, 11, (40, 240, 255))
def emblem_cowboy(d):
    d.polygon([(4, 2), (11, 2), (12, 9), (3, 9)], fill=(160, 100, 50)); rect(d, 4, 7, 11, 8, (90, 50, 24)); d.ellipse([0, 8, 15, 14], fill=(190, 124, 64)); d.ellipse([0, 8, 15, 12], fill=(214, 150, 84))
    rect(d, 7, 3, 8, 6, (130, 80, 38)); rect(d, 8, 7, 9, 8, (250, 200, 50))
def emblem_ball(d):
    rect(d, 6, 0, 9, 2, (250, 200, 50)); d.ellipse([1, 2, 14, 15], fill=(215, 40, 50)); d.arc([1, 4, 14, 14], 20, 160, fill=(255, 255, 255), width=2); rect(d, 4, 4, 5, 6, (255, 150, 150)); rect(d, 6, 9, 9, 9, (250, 200, 50))
def emblem_calendar(d):
    rect(d, 1, 2, 14, 14, (245, 245, 250)); rect(d, 1, 2, 14, 5, (220, 50, 60)); rect(d, 4, 0, 5, 3, (90, 90, 100)); rect(d, 10, 0, 11, 3, (90, 90, 100))
    for y in (7, 10, 13):
        for x in (3, 6, 9, 12): d.point((x, y), fill=(110, 120, 160))
    rect(d, 6, 10, 7, 11, (220, 50, 60))
def emblem_sunrise(d):
    d.pieslice([3, 5, 12, 14], 180, 360, fill=(255, 190, 40)); rect(d, 0, 10, 15, 11, (60, 90, 200)); rect(d, 0, 12, 15, 14, (40, 60, 150))
    for x, y in [(7, 2), (2, 4), (13, 4), (0, 8), (15, 8)]: d.line([(7 if x == 7 else 8, 5 if x == 7 else 7), (x, y)], fill=(255, 230, 110))
def emblem_flame(d):
    d.polygon([(8, 0), (10, 3), (12, 6), (14, 9), (13, 12), (10, 15), (6, 15), (3, 12), (2, 9), (4, 6), (5, 8), (6, 4)], fill=(240, 70, 30))
    d.polygon([(8, 5), (10, 8), (11, 11), (9, 14), (6, 14), (5, 11), (6, 8), (7, 9)], fill=(255, 160, 40))
    d.polygon([(8, 9), (9, 11), (8, 14), (6, 14), (6, 11)], fill=(255, 235, 120))
def emblem_gif(d):
    glyph = {"G": ["111", "100", "101", "101", "111"], "I": ["111", "010", "010", "010", "111"], "F": ["111", "100", "110", "100", "100"]}
    rect(d, 0, 3, 15, 13, (60, 64, 120))
    for i, ch in enumerate("GIF"):
        for r, row in enumerate(glyph[ch]):
            for c, v in enumerate(row):
                if v == "1": d.point((1 + i * 5 + c, 4 + r * 1 + (r if False else 0)), fill=(255, 255, 255)) if False else d.point((1 + i * 5 + c, 4 + r), fill=(255, 235, 110))
    for x in range(1, 15, 3): d.point((x, 11), fill=(150, 160, 230)); d.point((x, 12), fill=(150, 160, 230))
def emblem_copy(d):
    rect(d, 1, 1, 9, 11, (200, 210, 235)); rect(d, 1, 1, 9, 2, (140, 160, 220)); rect(d, 6, 5, 14, 15, (245, 248, 255)); rect(d, 6, 5, 14, 6, (90, 130, 230))
    for y in (8, 10, 12): rect(d, 8, y, 12, y, (150, 160, 190))
def emblem_helmet(d):
    d.pieslice([1, 3, 14, 16], 180, 360, fill=(190, 196, 212)); rect(d, 1, 9, 14, 10, (140, 146, 166)); rect(d, 3, 10, 5, 14, (190, 196, 212)); rect(d, 10, 10, 12, 14, (190, 196, 212)); rect(d, 6, 8, 9, 13, (30, 30, 40))
    d.polygon([(4, 3), (11, 3), (13, 0), (2, 0)], fill=(220, 50, 60)); rect(d, 7, 3, 8, 8, (140, 146, 166)); rect(d, 3, 5, 5, 6, (240, 244, 255))
def emblem_hundred(d):
    glyph = {"1": ["010", "110", "010", "010", "111"], "0": ["111", "101", "101", "101", "111"], "%": ["101", "001", "010", "100", "101"]}
    for i, ch in enumerate("100%"):
        for r, row in enumerate(glyph[ch]):
            for c, v in enumerate(row):
                if v == "1": d.point((1 + i * 4 + c, 5 + r), fill=(255, 226, 90) if i < 3 else (255, 110, 120))
    for x in range(1, 15): d.point((x, 3), fill=(255, 226, 90)); d.point((x, 12), fill=(255, 226, 90))
def emblem_chest(d):
    rect(d, 1, 6, 14, 14, (150, 90, 40)); d.pieslice([1, 1, 14, 12], 180, 360, fill=(190, 120, 56)); rect(d, 1, 6, 14, 7, (90, 56, 28))
    rect(d, 1, 6, 2, 14, (250, 196, 40)); rect(d, 13, 6, 14, 14, (250, 196, 40)); rect(d, 7, 5, 8, 12, (250, 196, 40)); rect(d, 6, 8, 9, 10, (255, 238, 140)); d.point((7, 9), fill=INK)
    for p in [(5, 3), (10, 2), (12, 4)]: d.point(p, fill=(255, 238, 140))
def emblem_gem(d):
    d.polygon([(8, 1), (14, 6), (8, 15), (2, 6)], fill=(120, 220, 250)); d.polygon([(8, 1), (14, 6), (2, 6)], fill=(210, 248, 255)); d.polygon([(8, 6), (14, 6), (8, 15)], fill=(60, 160, 230))
    d.line([(5, 6), (8, 1), (11, 6)], fill=(255, 255, 255)); d.line([(8, 6), (8, 14)], fill=(150, 235, 255))
    for p in [(1, 2), (14, 1), (14, 13), (1, 12)]: d.point(p, fill=(255, 255, 255))
def emblem_nose(d):
    for x0, c in [(0, (47, 206, 75)), (11, (39, 183, 255))]:
        d.ellipse([x0, 2, x0 + 4, 6], fill=c); d.ellipse([x0, 6, x0 + 4, 10], fill=(255, 154, 31))
    d.ellipse([3, 4, 12, 13], fill=(238, 40, 48)); rect(d, 5, 5, 6, 7, (255, 170, 170)); d.point((4, 6), fill=(255, 170, 170))
    rect(d, 2, 1, 3, 2, (255, 255, 255)); rect(d, 12, 1, 13, 2, (255, 255, 255)); d.point((7, 14), fill=(120, 20, 28)); d.point((8, 14), fill=(120, 20, 28))
def emblem_hacker(d):
    d.pieslice([0, 0, 15, 15], 180, 360, fill=(40, 40, 52)); rect(d, 0, 7, 15, 14, (40, 40, 52)); d.ellipse([3, 5, 12, 14], fill=(14, 14, 20))
    rect(d, 4, 8, 6, 9, (60, 255, 110)); rect(d, 9, 8, 11, 9, (60, 255, 110)); rect(d, 6, 12, 9, 12, (60, 255, 110)); d.point((2, 3), fill=(110, 110, 130)); d.point((3, 2), fill=(110, 110, 130))


def emblem_sword(d):
    d.line([(3, 12), (12, 2)], fill=(215, 222, 240), width=2); d.line([(12, 2), (13, 1)], fill=(255, 255, 255), width=1)
    d.line([(2, 8), (7, 13)], fill=(250, 196, 40), width=2); d.line([(3, 12), (1, 14)], fill=(150, 90, 40), width=2)
    for p in [(13, 4), (11, 1)]: d.point(p, fill=(255, 255, 255))
def emblem_target(d):
    d.ellipse([1, 1, 14, 14], fill=(240, 240, 245)); d.ellipse([3, 3, 12, 12], fill=(230, 50, 60)); d.ellipse([5, 5, 10, 10], fill=(240, 240, 245)); d.ellipse([6, 6, 9, 9], fill=(230, 50, 60))
    d.line([(8, 8), (14, 2)], fill=(250, 196, 40), width=1); d.point((14, 1), fill=(255, 255, 255))
def emblem_crown(d):
    d.polygon([(1, 12), (1, 4), (5, 8), (8, 2), (11, 8), (14, 4), (14, 12)], fill=(250, 196, 40)); rect(d, 1, 12, 14, 14, (200, 140, 20))
    for p in [(8, 1), (1, 3), (14, 3)]: d.point(p, fill=(255, 238, 140))
    d.point((4, 11), fill=(230, 50, 60)); d.point((8, 11), fill=(60, 160, 230)); d.point((11, 11), fill=(230, 50, 60))


EMBLEMS = {
    "depart": emblem_flag, "nouveau": emblem_smile, "glace": emblem_ice, "tout_casse": emblem_screen, "artiste": emblem_palette,
    "explosif": emblem_firework, "conduite": emblem_wheel, "packs": emblem_pack, "megas": emblem_mega, "rows": emblem_chevrons,
    "crash": emblem_crash, "boutiste": emblem_trophy, "fan_maia": emblem_clown, "fan_duddy": emblem_cat, "fan_lunaris": emblem_cyber,
    "fan_bellegarde": emblem_cowboy, "noel": emblem_ball, "depuis": emblem_calendar, "premier_jour": emblem_sunrise, "revolution": emblem_flame,
    "editeur_gif": emblem_gif, "copieur": emblem_copy, "jval": emblem_helmet, "hacker": emblem_hacker, "cent": emblem_hundred, "shiny": emblem_gem, "megaclown": emblem_nose, "tresor": emblem_chest,
    "boss_slayer": emblem_sword, "lasthit": emblem_target, "mvp": emblem_crown,
}
# the medals that do not evolve: step of their colours
SINGLE = {"depart": 0, "nouveau": 1, "glace": 4, "tout_casse": 7, "artiste": 6, "explosif": 7, "conduite": 2, "boutiste": 9, "fan_maia": 2,
          "fan_duddy": 1, "fan_lunaris": 6, "fan_bellegarde": 0, "noel": 3, "depuis": 5, "premier_jour": 2, "revolution": 7, "boss_slayer": 3, "lasthit": 6, "mvp": 2, "editeur_gif": 4, "copieur": 1,
          "jval": 0, "hacker": 3, "cent": 10, "tresor": 2, "shiny": 8, "megaclown": 3}
FAMILIES = {"packs": 6, "megas": 6, "rows": 10, "crash": 10}


def medal(emblem, step, count):
    img = medal_base(step, count)
    layer = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    EMBLEMS[emblem](ImageDraw.Draw(layer))
    img.alpha_composite(outline_small(layer), (7, 10))
    return img.resize((32 * SCALE, 32 * SCALE), Image.NEAREST)


def outline_small(layer):
    big = Image.new("RGBA", (18, 18), (0, 0, 0, 0))
    big.alpha_composite(layer, (1, 1))
    return outline(big).crop((0, 0, 18, 18)).crop((1, 1, 17, 17)) if False else outline(big).resize((18, 18))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for key, step in SINGLE.items():
        medal(key, step, 1).save(os.path.join(OUT, key + ".png"))
    for key, count in FAMILIES.items():
        for level in range(1, count + 1):
            medal(key, STEPS[count][level - 1], count).save(os.path.join(OUT, f"{key}_{level}.png"))
    print(len(os.listdir(OUT)), "médailles dans", OUT)
