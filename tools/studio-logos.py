"""Draws the studio logo options from one list of shapes each: an SVG, a 1400 px PNG and Y8's exact 175 px PNG.
Run from the project root: python tools/studio-logos.py (needs Pillow). Coordinates are on a 175 x 175 grid."""
from PIL import Image, ImageDraw

OUT = 'store-assets/y8/studio-logo/'
K = 16  # drawn at 16x, then scaled down for smooth edges


def draw(name, bg, shapes):
    im = Image.new('RGB', (175 * K, 175 * K), bg)
    d = ImageDraw.Draw(im)
    svg = [f'<rect width="175" height="175" fill="{bg}"/>']
    for kind, color, *a in shapes:
        if kind == 'poly':
            d.polygon([(x * K, y * K) for x, y in a[0]], fill=color)
            svg.append(f'<polygon points="{" ".join(f"{x},{y}" for x, y in a[0])}" fill="{color}"/>')
        elif kind == 'rect':  # x, y, w, h, radius
            x, y, w, h, r = a
            d.rounded_rectangle([x * K, y * K, (x + w) * K - 1, (y + h) * K - 1], r * K, fill=color)
            svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{color}"/>')
        elif kind == 'oval':  # centre x, centre y, radius x, radius y
            x, y, rx, ry = a
            d.ellipse([(x - rx) * K, (y - ry) * K, (x + rx) * K, (y + ry) * K], fill=color)
            svg.append(f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{color}"/>')
    im.resize((1400, 1400), Image.LANCZOS).save(f'{OUT}source/{name}-1400.png')
    im.resize((175, 175), Image.LANCZOS).save(f'{OUT}{name}-175x175.png', optimize=True)
    with open(f'{OUT}source/{name}.svg', 'w', encoding='utf8') as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 175 175">\n' + '\n'.join(svg) + '\n</svg>\n')


# 1. A spark built from square pixels.
P = 17
GRID = ['....o....', '....o....', '...oyo...', '..oywyo..', 'ooywwwyoo', '..oywyo..', '...oyo...', '....o....', '....o....']
C = {'o': '#ff7a2f', 'y': '#ffc62e', 'w': '#fff6d6'}
spark = [('rect', C[c], 11 + x * P, 11 + y * P, P, P, 0) for y, row in enumerate(GRID) for x, c in enumerate(row) if c != '.']
spark += [('rect', '#4fd8ff', 11 + x * P, 11 + y * P, P, P, 0) for x, y in ((7, 1), (1, 7))]
draw('1-pixel-spark', '#1b1a4b', spark)

# 2. A one-eyed creature with a play button for a pupil.
INK = '#23233f'
draw('2-play-critter', '#18bfa6', [
    ('poly', INK, [(35, 72), (36, 14), (78, 42)]),
    ('poly', INK, [(140, 72), (139, 14), (97, 42)]),
    ('rect', INK, 22, 36, 131, 122, 52),
    ('poly', '#ff6b5e', [(44, 62), (44, 28), (70, 46)]),
    ('poly', '#ff6b5e', [(131, 62), (131, 28), (105, 46)]),
    ('rect', '#ff6b5e', 30, 44, 115, 106, 45),
    ('oval', INK, 87.5, 88, 40, 40),
    ('oval', '#ffffff', 87.5, 88, 33, 33),
    ('poly', INK, [(76, 68), (76, 108), (109, 88)]),
    ('rect', INK, 70, 134, 35, 7, 3.5),
])

# 3. A toy block with a big arcade button on top.
draw('3-button-block', '#ffd23f', [
    ('poly', '#fff3c4', [(87.5, 23), (153.5, 60), (87.5, 97), (21.5, 60)]),
    ('poly', '#7b3ff2', [(21.5, 60), (87.5, 97), (87.5, 165), (21.5, 128)]),
    ('poly', '#4b1fb0', [(153.5, 60), (87.5, 97), (87.5, 165), (153.5, 128)]),
    ('oval', '#a81350', 87.5, 59, 38, 21),
    ('rect', '#a81350', 49.5, 38, 76, 21, 0),
    ('oval', '#ff3d7f', 87.5, 38, 38, 21),
    ('oval', '#ff9dbf', 76, 31, 13, 5),
    ('oval', '#ffffff', 54.5, 112, 14, 18),
    ('oval', '#ffffff', 120.5, 112, 14, 18),
    ('oval', '#23233f', 59, 115, 7, 9),
    ('oval', '#23233f', 116, 115, 7, 9),
])
