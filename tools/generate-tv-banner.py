#!/usr/bin/env python3
"""
Generuje banner leanback dla Android TV (320x180) oraz ikonę TV.

Android TV wymaga w manifeście aplikacji banera 320x180 (atrybut
android:banner). Uruchomienie:

    pip install pillow
    python3 tools/generate-tv-banner.py

Wynik: icons/tv-banner-320x180.png, icons/tv-banner-640x360.png
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"

BG = (9, 9, 12, 255)
PANEL = (20, 20, 24, 255)
DARK_RED = (177, 6, 15, 255)
RED = (229, 9, 20, 255)
WHITE = (255, 255, 255, 255)
MUTED = (168, 168, 168, 255)


def draw_mark(size: int) -> Image.Image:
    """Logo P z trójkątem play (jak favicon/ikony PWA)."""
    scale = 4
    canvas = size * scale
    img = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def sc(v):
        return canvas * (v / 108.0)

    d.rectangle([sc(31), sc(21), sc(46), sc(87)], fill=DARK_RED)
    d.rounded_rectangle(
        [sc(44), sc(21), sc(83), sc(64)],
        radius=int(canvas * (21.5 / 108.0)),
        fill=RED,
    )
    d.polygon([(sc(51), sc(35.5)), (sc(65.5), sc(42.5)), (sc(51), sc(49.5))], fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


def banner(width: int, height: int) -> Image.Image:
    img = Image.new("RGBA", (width, height), BG)
    d = ImageDraw.Draw(img)

    # delikatne tło: ciemny panel + czerwony akcent po lewej
    d.rectangle([0, 0, int(width * 0.06), height], fill=DARK_RED)
    d.rectangle([int(width * 0.06), 0, width, height], fill=PANEL)

    mark_size = int(height * 0.52)
    mark = draw_mark(mark_size)
    img.alpha_composite(mark, (int(width * 0.12), (height - mark_size) // 2))

    text_x = int(width * 0.12) + mark_size + int(width * 0.05)
    avail = width - text_x - int(width * 0.05)

    def fit_font(text, preferred, minimum):
        size = preferred
        while size > minimum:
            try:
                font = ImageFont.load_default(size=int(size))
            except TypeError:  # starsze Pillow
                return ImageFont.load_default(), d.textlength(text, font=ImageFont.load_default())
            if d.textlength(text, font=font) <= avail:
                return font, d.textlength(text, font=font)
            size *= 0.92
        font = ImageFont.load_default(size=int(minimum))
        return font, d.textlength(text, font=font)

    title_font, title_width = fit_font("PureVideo", height * 0.20, height * 0.09)
    pure_width = d.textlength("Pure", font=title_font)
    subtitle_font, subtitle_width = fit_font("Filmy · Seriale · Anime", height * 0.085, height * 0.045)

    title_size = int(getattr(title_font, "size", height * 0.2))
    subtitle_size = int(getattr(subtitle_font, "size", height * 0.085))
    block = title_size + int(height * 0.03) + subtitle_size
    base_y = max(int(height * 0.10), (height - block) // 2)

    d.text((text_x, base_y), "Pure", font=title_font, fill=WHITE)
    d.text((text_x + pure_width, base_y), "Video", font=title_font, fill=RED)
    d.text((text_x, base_y + title_size + int(height * 0.03)), "Filmy · Seriale · Anime", font=subtitle_font, fill=MUTED)

    return img


def main() -> None:
    ICONS.mkdir(exist_ok=True)
    for width, height in ((320, 180), (640, 360)):
        out = ICONS / f"tv-banner-{width}x{height}.png"
        banner(width, height).convert("RGB").save(out, optimize=True)
        print("zapisano", out.relative_to(ROOT))


if __name__ == "__main__":
    main()
