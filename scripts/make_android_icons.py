#!/usr/bin/env python3
"""Brand the Capacitor Android shell with 墨词 icons and splash screens."""
from pathlib import Path
import math
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / 'android' / 'app' / 'src' / 'main' / 'res'
ICON = ROOT / 'public' / 'icons' / 'icon-source-1024.png'
FONT_CANDIDATES = ['/tmp/InstrumentSerif-Italic.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf']
FONT = next((p for p in FONT_CANDIDATES if Path(p).exists()), FONT_CANDIDATES[-1])
PAPER = (239, 238, 234)

icon = Image.open(ICON).convert('RGB')

def rounded(img, radius_ratio=0.225):
    w, h = img.size
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=int(w * radius_ratio), fill=255)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out

def circle(img):
    w, h = img.size
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, w - 1, h - 1), fill=255)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out

def adaptive_foreground(size):
    """Transparent 108dp foreground: mark kept inside Android's 66dp safe zone."""
    S = 1024
    canvas = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    cx, cy = S // 2, int(S * 0.52)
    r = 285
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(255, 231, 205, 100), width=3)
    dx, dy, dr = int(S * 0.70), int(S * 0.30), 18
    d.ellipse((dx - dr, dy - dr, dx + dr, dy + dr), fill=(217, 143, 97, 255))
    font = ImageFont.truetype(FONT, 520)
    bbox = d.textbbox((0, 0), 'm', font=font)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(((S - w) // 2 - bbox[0], (S - h) // 2 - bbox[1] + 34), 'm', font=font, fill=(248, 247, 243, 255))
    return canvas.resize((size, size), Image.LANCZOS)

# Adaptive background color
bg_xml = RES / 'values' / 'ic_launcher_background.xml'
bg_xml.write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B0B0C</color>\n</resources>\n')

density = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, factor in density.items():
    dir_ = RES / f'mipmap-{name}'
    dir_.mkdir(parents=True, exist_ok=True)
    legacy = int(48 * factor)
    rounded(icon).resize((legacy, legacy), Image.LANCZOS).save(dir_ / 'ic_launcher.png', optimize=True)
    circle(icon).resize((legacy, legacy), Image.LANCZOS).save(dir_ / 'ic_launcher_round.png', optimize=True)
    adaptive_foreground(int(108 * factor)).save(dir_ / 'ic_launcher_foreground.png', optimize=True)

# Splash screens: paper background with the rounded brand icon centered.
rounded_icon = rounded(icon).resize((512, 512), Image.LANCZOS)
for path in RES.rglob('splash.png'):
    w, h = Image.open(path).size
    splash = Image.new('RGB', (w, h), PAPER)
    side = int(min(w, h) * 0.28)
    mark = rounded_icon.resize((side, side), Image.LANCZOS)
    splash.paste(mark, ((w - side) // 2, (h - side) // 2), mark)
    splash.save(path, optimize=True)

print('Android icons and splash screens updated')
