#!/usr/bin/env python3
"""Draw the site's own pictures from Haggle's art: the link-preview image,
the home-screen icons and the favicon.

    node scripts/art-dump.js art.json
    python scripts/site-images.py art.json public

Writes into the folder given (public/):
    og.png                 1200x630, shown when a link to the site is pasted
    og-models.png          the same for /models
    apple-touch-icon.png   180x180
    icon-192.png, icon-512.png   for site.webmanifest
    favicon.svg            the logo, as art.js draws it

Pillow only, and the same renderer as scripts/preview-art.py. The big words use the
site's own Baloo 2 (public/fonts) and the small ones Segoe UI when it is installed
(Windows), or Pillow's built-in face; pass --font and --font-bold to choose others. Run it again after the
logo, the cast's look or the tagline changes.
"""

import importlib.util
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('preview_art', os.path.join(HERE, 'preview-art.py'))
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)

# The daylight colours of public/styles.css.
PAPER = (228, 241, 239, 255)
INK = (34, 26, 58, 255)
MUTED = (77, 71, 102, 255)
TEAL = (31, 138, 132, 255)   # the logo's own teal (art.js)

TITLE = 'Haggle'
TAGLINE = ['Five messages to talk', 'the seller down.']
SUB = 'One item a day.'
SITE = 'haggle.samsingh.net'
SELLER = 'civic'  # Haggle #1's seller stands in the picture
# /models in the Claude round: the seller on that page, and no result. The other round shows og.png.
MODELS = dict(seller='roadbike', mood='surprised', lines=['Which Claude model', 'gets talked down', 'furthest?'], sub='Same items. Same buyers.', site=SITE + '/models')


def arg(flag, default):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else default


def face(path, size):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default(size)


def icon(logo, size):
    """The logo filling a square of its own teal, so no corner shows through."""
    im = Image.new('RGBA', (size, size), TEAL)
    im.alpha_composite(art.render(logo, size))
    return im.convert('RGB')


def og(dump, regular, bold, seller=SELLER, mood='happy', lines=TAGLINE, sub=SUB, site=SITE):
    im = Image.new('RGBA', (1200, 630), PAPER)
    # The stall fills the left half, edge to edge, like the game on a phone.
    scene = art.staged(dump['cast'][seller], mood, 900)
    left = (scene.width - 580) // 2
    im.paste(scene.crop((left, scene.height - 640, left + 580, scene.height - 10)), (0, 0))
    d = ImageDraw.Draw(im)
    x = 632
    im.alpha_composite(art.render(dump['logo'], 84), (x, 84))
    d.text((x + 100, 126), TITLE, font=face(bold, 68), fill=INK, anchor='lm')
    y = 218
    for line in lines:
        d.text((x, y), line, font=face(bold, 50), fill=INK)
        y += 60
    d.text((x, y + 24), sub, font=face(regular, 38), fill=INK)
    d.text((x, 506), site, font=face(regular, 30), fill=MUTED)
    return im.convert('RGB')


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    with open(sys.argv[1], encoding='utf-8') as fh:
        dump = json.load(fh)
    out = sys.argv[2]
    regular = arg('--font', 'C:/Windows/Fonts/segoeui.ttf')
    bold = arg('--font-bold', os.path.join(HERE, '..', 'public', 'fonts', 'baloo-2-800.woff2'))

    def save(im, name):
        path = os.path.join(out, name)
        im.save(path, optimize=True)
        print('wrote', path, im.size, '%.0f KB' % (os.path.getsize(path) / 1024))

    save(og(dump, regular, bold), 'og.png')
    save(og(dump, regular, bold, **MODELS), 'og-models.png')
    save(icon(dump['logo'], 180), 'apple-touch-icon.png')
    save(icon(dump['logo'], 192), 'icon-192.png')
    save(icon(dump['logo'], 512), 'icon-512.png')
    with open(os.path.join(out, 'favicon.svg'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(dump['logoSvg'] + '\n')
    print('wrote', os.path.join(out, 'favicon.svg'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
