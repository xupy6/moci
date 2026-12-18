#!/usr/bin/env python3
"""Regenerate 墨词 Moci app icons (requires Pillow + InstrumentSerif-Italic.ttf)."""
from pathlib import Path
import math
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'icons'
OUT.mkdir(parents=True, exist_ok=True)
S = 1024
FONT_PATH = Path('/tmp/InstrumentSerif-Italic.ttf')
if not FONT_PATH.exists():
    # Fallback: any italic serif available on the machine.
    for candidate in ['/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf']:
        if Path(candidate).exists():
            FONT_PATH = Path(candidate)
            break

font = ImageFont.truetype(str(FONT_PATH), 660)

def make_bg():
    img = Image.new('RGB', (S, S), (10, 10, 11))
    glow = Image.new('L', (S, S), 0)
    gp = glow.load()
    for y in range(S):
        for x in range(S):
            d = math.hypot((x - 260) / S, (y - 200) / S)
            gp[x, y] = max(0, int(58 * (1 - min(1, d * 1.55)) ** 2))
    img = Image.composite(Image.new('RGB', (S, S), (255, 255, 255)), img, glow)
    shade = Image.new('L', (S, S), 0)
    sp = shade.load()
    for y in range(S):
        for x in range(S):
            sp[x, y] = int(70 * max(0, (y / S - 0.55)) * 1.6)
    return Image.composite(Image.new('RGB', (S, S), (0, 0, 0)), img, shade)

def make_icon():
    img = make_bg()
    # A quiet orbit and a single ink dot — the wordmark sits inside.
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = S // 2, int(S * 0.53)
    r = 360
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(255, 231, 205, 92), width=3)
    dx, dy, dr = int(S * 0.752), int(S * 0.276), 25
    d.ellipse((dx - dr, dy - dr, dx + dr, dy + dr), fill=(217, 143, 97, 255))
    img = Image.alpha_composite(img.convert('RGBA'), layer).convert('RGB')
    draw = ImageDraw.Draw(img)
    bbox = draw.textbbox((0, 0), 'm', font=font)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (S - w) // 2 - bbox[0]
    y = (S - h) // 2 - bbox[1] + 45
    draw.text((x, y), 'm', font=font, fill=(248, 247, 243))
    return img

def save(img, name, size):
    img.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
    print('wrote', OUT / name, size)

icon = make_icon()
icon.resize((1024, 1024), Image.LANCZOS).save(OUT / 'icon-source-1024.png', optimize=True)
save(icon, 'icon-512.png', 512)
save(icon, 'icon-192.png', 192)
save(icon, 'icon-maskable-512.png', 512)
save(icon, 'apple-touch-icon.png', 180)
save(icon, 'favicon-32.png', 32)

(OUT / 'favicon.svg').write_text('''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="15" fill="#0b0b0c"/>
  <circle cx="32" cy="34" r="22" fill="none" stroke="#ffe7cd" stroke-opacity=".4" stroke-width="1"/>
  <circle cx="47.5" cy="17.5" r="1.9" fill="#d98f61"/>
  <text x="31" y="46" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="42" fill="#faf9f5">m</text>
</svg>
''')
print('wrote favicon.svg')
