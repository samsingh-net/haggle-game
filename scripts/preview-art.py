#!/usr/bin/env python3
"""Draw Haggle's shape trees to PNG contact sheets, without a browser.

    node scripts/art-dump.js /tmp/art.json
    python3 scripts/preview-art.py /tmp/art.json /tmp/art-preview [--sheet docs/art-sheet.png]

Standard library plus Pillow only. It understands exactly what public/art.js
emits: svg, g, rect (rx), circle, ellipse, polygon, line and path (absolute
M L H V Q C Z), fill / stroke / stroke-width / opacity, and translate / scale /
rotate transforms on any node. Everything is flattened to polygons and drawn
3x oversize, then scaled down, so edges come out smooth.

It is a proofing tool, not a browser: strokes always get round caps and joins,
and a path with several sub-paths fills each one on its own (no holes).
"""

import json
import math
import os
import re
import sys

from PIL import Image, ImageDraw

SS = 3  # supersampling factor
IDENT = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


# ---------------------------------------------------------------- geometry --

def mul(m, n):
    """Matrix for 'apply n, then m' (SVG nesting order: parent m, child n)."""
    a, b, c, d, e, f = m
    a2, b2, c2, d2, e2, f2 = n
    return (a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2,
            a * e2 + c * f2 + e, b * e2 + d * f2 + f)


def apply(m, p):
    a, b, c, d, e, f = m
    return (a * p[0] + c * p[1] + e, b * p[0] + d * p[1] + f)


def nums(text):
    return [float(x) for x in re.findall(r'-?\d*\.?\d+(?:e-?\d+)?', text or '')]


def parse_transform(text):
    m = IDENT
    for name, args in re.findall(r'(translate|scale|rotate)\s*\(([^)]*)\)', text or ''):
        v = nums(args)
        if name == 'translate':
            t = (1, 0, 0, 1, v[0], v[1] if len(v) > 1 else 0)
        elif name == 'scale':
            t = (v[0], 0, 0, v[1] if len(v) > 1 else v[0], 0, 0)
        else:
            r = math.radians(v[0])
            cs, sn = math.cos(r), math.sin(r)
            t = (cs, sn, -sn, cs, 0, 0)
            if len(v) > 2:
                t = mul(mul((1, 0, 0, 1, v[1], v[2]), t), (1, 0, 0, 1, -v[1], -v[2]))
        m = mul(m, t)
    return m


def ellipse_points(cx, cy, rx, ry, steps=72):
    return [(cx + rx * math.cos(2 * math.pi * i / steps), cy + ry * math.sin(2 * math.pi * i / steps)) for i in range(steps)]


def rect_points(x, y, w, h, rx):
    rx = max(0.0, min(rx, w / 2, h / 2))
    if rx == 0:
        return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
    pts = []
    for cx, cy, start in ((x + w - rx, y + rx, -90), (x + w - rx, y + h - rx, 0), (x + rx, y + h - rx, 90), (x + rx, y + rx, 180)):
        for i in range(9):
            a = math.radians(start + 90 * i / 8)
            pts.append((cx + rx * math.cos(a), cy + rx * math.sin(a)))
    return pts


def path_subpaths(d):
    """Flatten path data into [(points, closed)]."""
    tokens = re.findall(r'[MLHVQCZ]|-?\d*\.?\d+(?:e-?\d+)?', d or '')
    subs, cur, pos, start, i, cmd = [], [], (0.0, 0.0), (0.0, 0.0), 0, None

    def take(n):
        nonlocal i
        vals = [float(t) for t in tokens[i:i + n]]
        i += n
        return vals

    while i < len(tokens):
        if tokens[i] in 'MLHVQCZ':
            cmd = tokens[i]
            i += 1
            if cmd == 'Z':
                if cur:
                    subs.append((cur, True))
                cur, pos = [], start
                continue
        if cmd == 'M':
            if cur:
                subs.append((cur, False))
            x, y = take(2)
            pos = start = (x, y)
            cur = [pos]
            cmd = 'L'
        elif cmd == 'L':
            x, y = take(2)
            pos = (x, y)
            cur.append(pos)
        elif cmd == 'H':
            pos = (take(1)[0], pos[1])
            cur.append(pos)
        elif cmd == 'V':
            pos = (pos[0], take(1)[0])
            cur.append(pos)
        elif cmd == 'Q':
            x1, y1, x, y = take(4)
            p0 = pos
            for s in range(1, 13):
                t = s / 12
                cur.append(((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * x1 + t * t * x,
                            (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * y1 + t * t * y))
            pos = (x, y)
        elif cmd == 'C':
            x1, y1, x2, y2, x, y = take(6)
            p0 = pos
            for s in range(1, 17):
                t = s / 16
                u = 1 - t
                cur.append((u ** 3 * p0[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x,
                            u ** 3 * p0[1] + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y))
            pos = (x, y)
        else:
            raise ValueError('unsupported path data: ' + d)
        if not cur:
            cur = [pos]
    if cur:
        subs.append((cur, False))
    return subs


def shape_subpaths(node):
    a = node.get('attrs', {})
    g = lambda k, default=0.0: float(a.get(k, default))
    tag = node['tag']
    if tag == 'rect':
        return [(rect_points(g('x'), g('y'), g('width'), g('height'), g('rx')), True)]
    if tag == 'circle':
        return [(ellipse_points(g('cx'), g('cy'), g('r'), g('r')), True)]
    if tag == 'ellipse':
        return [(ellipse_points(g('cx'), g('cy'), g('rx'), g('ry')), True)]
    if tag == 'polygon':
        v = nums(a.get('points', ''))
        return [(list(zip(v[0::2], v[1::2])), True)]
    if tag == 'line':
        return [([(g('x1'), g('y1')), (g('x2'), g('y2'))], False)]
    if tag == 'path':
        return path_subpaths(a.get('d', ''))
    return []


# ----------------------------------------------------------------- drawing --

def colour(text, opacity=1.0):
    if not text or text == 'none':
        return None
    h = text.lstrip('#')
    if len(h) == 3:
        h = ''.join(ch * 2 for ch in h)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), round(255 * opacity))


def draw_shape(img, node, m, opacity):
    a = node.get('attrs', {})
    fill = colour(a.get('fill', '#000000'))
    stroke = colour(a.get('stroke'))
    width = float(a.get('stroke-width', 1)) * math.sqrt(abs(m[0] * m[3] - m[1] * m[2]))
    subs = [([apply(m, p) for p in pts], closed) for pts, closed in shape_subpaths(node)]
    target = img if opacity >= 0.999 else Image.new('RGBA', img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(target)
    for pts, closed in subs:
        if fill and len(pts) >= 3:
            draw.polygon(pts, fill=fill)
    if stroke and width > 0:
        r = width / 2
        for pts, closed in subs:
            line = pts + [pts[0]] if closed and len(pts) > 1 else pts
            for (x0, y0), (x1, y1) in zip(line, line[1:]):
                length = math.hypot(x1 - x0, y1 - y0)
                if length > 1e-6:
                    nx, ny = (y0 - y1) / length * r, (x1 - x0) / length * r
                    draw.polygon([(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)], fill=stroke)
            for x, y in line:
                draw.ellipse((x - r, y - r, x + r, y + r), fill=stroke)
    if target is not img:
        alpha = target.getchannel('A').point(lambda v: round(v * opacity))
        target.putalpha(alpha)
        img.alpha_composite(target)


def draw_node(img, node, m, opacity):
    a = node.get('attrs', {})
    if 'transform' in a:
        m = mul(m, parse_transform(a['transform']))
    opacity *= float(a.get('opacity', 1))
    if node['tag'] in ('svg', 'g'):
        for child in node.get('children', []):
            draw_node(img, child, m, opacity)
    elif node['tag'] != 'title':
        draw_shape(img, node, m, opacity)


def render(tree, width, bg=None):
    """Render a shape tree to an RGBA image `width` pixels wide."""
    vb = nums(tree['attrs']['viewBox'])
    height = round(width * vb[3] / vb[2])
    big = Image.new('RGBA', (width * SS, height * SS), (0, 0, 0, 0))
    k = width * SS / vb[2]
    draw_node(big, tree, (k, 0, 0, k, -vb[0] * k, -vb[1] * k), 1.0)
    out = big.resize((width, height), Image.LANCZOS)
    if bg:
        base = Image.new('RGBA', out.size, colour(bg))
        base.alpha_composite(out)
        return base
    return out


# ------------------------------------------------------------------ sheets --

PAPER = '#fbf4ea'
NIGHT = '#1d1933'
INK = (43, 36, 64, 255)


def grid(cells, cols, cell_w, cell_h, bg=PAPER, pad=10, labels=None, label_colour=INK, col_labels=None):
    """Lay images out in a grid. cells: list of RGBA images (or None)."""
    rows = math.ceil(len(cells) / cols)
    lab = 14 if labels else 0
    top = 16 if col_labels else 0
    sheet = Image.new('RGBA', (pad + cols * (cell_w + pad), top + pad + rows * (cell_h + lab + pad)), colour(bg))
    draw = ImageDraw.Draw(sheet)
    if col_labels:
        for c, text in enumerate(col_labels):
            draw.text((pad + c * (cell_w + pad) + 2, 4), text, fill=label_colour)
    for i, im in enumerate(cells):
        x = pad + (i % cols) * (cell_w + pad)
        y = top + pad + (i // cols) * (cell_h + lab + pad)
        if im is not None:
            sheet.alpha_composite(im, (x + (cell_w - im.width) // 2, y + (cell_h - im.height) // 2))
        if labels:
            draw.text((x + 2, y + cell_h + 1), str(labels[i])[: max(4, cell_w // 6)], fill=label_colour)
    return sheet


def stack(images, bg=PAPER, gap=0):
    w = max(im.width for im in images)
    h = sum(im.height for im in images) + gap * (len(images) - 1)
    out = Image.new('RGBA', (w, h), colour(bg))
    y = 0
    for im in images:
        out.alpha_composite(im, (0, y))
        y += im.height + gap
    return out


def beside(images, bg=PAPER, gap=0):
    w = sum(im.width for im in images) + gap * (len(images) - 1)
    h = max(im.height for im in images)
    out = Image.new('RGBA', (w, h), colour(bg))
    x = 0
    for im in images:
        out.alpha_composite(im, (x, 0))
        x += im.width + gap
    return out


def look_label(look):
    return '%s/%s/%s/%s' % (look.get('hair', '?'), look.get('accessory', '?')[:5], look.get('facialHair', '?')[:5], look.get('top', '?'))


def portrait_sheet(people, expressions, size, bg=PAPER, label_colour=INK, with_labels=True):
    cells, labels = [], []
    for p in people:
        for ex in expressions:
            cells.append(render(p['portraits'][ex], size))
            labels.append(look_label(p['look']) if ex == expressions[0] else '')
    return grid(cells, len(expressions), size, size, bg=bg, labels=labels if with_labels else None,
                label_colour=label_colour, col_labels=expressions)


def staged(person, expression, width):
    """The scene with the portrait standing in front of it, the way the app shows it."""
    scene = render(person['scene'], width)
    size = round(scene.height * 0.8)
    face = render(person['portraits'][expression], size)
    scene.alpha_composite(face, ((scene.width - size) // 2, scene.height - size))
    return scene


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    with open(sys.argv[1]) as fh:
        dump = json.load(fh)
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    exprs = dump['expressions']
    samples = dump['samples']
    cast = list(dump['cast'].values())

    def save(im, name):
        path = os.path.join(out, name)
        im.convert('RGB').save(path, optimize=True)
        print('wrote', path, im.size)

    # Portraits, big enough to judge the drawing: 8 looks per sheet.
    for n in range(0, len(samples), 8):
        save(portrait_sheet(samples[n:n + 8], exprs, 132), 'portraits-%d.png' % (n // 8 + 1))
    # The size the chat uses, at true scale, on light and on dark.
    people = cast if len(cast) >= 12 else samples
    small = [render(p['portraits'][ex], 64) for p in people for ex in exprs]
    save(grid(small, len(exprs) * 2, 64, 64, pad=5), 'small-light.png')
    save(grid(small, len(exprs) * 2, 64, 64, bg=NIGHT, pad=5), 'small-dark.png')
    for n in range(0, len(cast), 8):
        save(portrait_sheet(cast[n:n + 8], exprs, 132), 'cast-%d.png' % (n // 8 + 1))

    ids = list(dump['items'].keys())
    big = grid([render(dump['items'][i], 144) for i in ids], 7, 144, 144, labels=ids)
    real = grid([render(dump['items'][i], 72) for i in ids], 13, 72, 72, pad=8)
    real_dark = grid([render(dump['items'][i], 72) for i in ids], 13, 72, 72, bg=NIGHT, pad=8)
    tiny = grid([render(dump['items'][i], 40) for i in ids], 25, 40, 40, pad=6)
    save(stack([big, real, real_dark, tiny]), 'items.png')

    scenes = [staged(p, exprs[i % len(exprs)], 300) for i, p in enumerate(samples[:12])]
    save(grid(scenes, 4, 300, 225, pad=12), 'scenes.png')

    marks = [render(dump['logo'], s) for s in (160, 64, 32, 16)]
    stamps = [render(dump['stamps'][k], 240) for k in ('deal', 'walk')] + [render(dump['stamps'][k], 96) for k in ('deal', 'walk')]
    save(stack([grid(marks, 4, 160, 160), grid(marks, 4, 160, 160, bg=NIGHT), grid(stamps, 4, 240, 150), grid(stamps, 4, 240, 150, bg=NIGHT)]), 'marks.png')

    if '--sheet' in sys.argv:
        path = sys.argv[sys.argv.index('--sheet') + 1]
        people = cast if len(cast) >= 12 else samples
        half = (len(people) + 1) // 2
        left = portrait_sheet(people[:half], exprs, 72, with_labels=False)
        right = portrait_sheet(people[half:], exprs, 72, with_labels=False)
        faces = beside([left, right], gap=6)
        items = grid([render(dump['items'][i], 80) for i in ids[:24]], 12, 80, 80, pad=8)
        row = beside([staged(p, e, 270) for p, e in zip(people[:3], ('happy', 'thinking', 'deal'))] +
                     [render(dump['logo'], 120), render(dump['stamps']['deal'], 170), render(dump['stamps']['walk'], 170)], gap=14)
        sheet = stack([faces, items, row], gap=10)
        framed = Image.new('RGBA', (sheet.width + 24, sheet.height + 24), colour(PAPER))
        framed.alpha_composite(sheet, (12, 12))
        os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
        framed.convert('RGB').save(path, optimize=True)
        print('wrote', path, framed.size, '%.0f KB' % (os.path.getsize(path) / 1024))
    return 0


if __name__ == '__main__':
    sys.exit(main())
