#!/usr/bin/env python3
"""
Generate PWA icons, Apple touch icon, Android mipmap launcher icons,
Android adaptive foreground icons, and Android splash screens from
assets/gemi-icon-source.jpg.
"""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent
SOURCE_IMG = ROOT_DIR / "assets" / "gemi-icon-source.jpg"
PUBLIC_DIR = ROOT_DIR / "public"
ANDROID_RES = ROOT_DIR / "android" / "app" / "src" / "main" / "res"

BG_COLOR = (245, 242, 233)  # #F5F2E9


def extract_artwork(src_path: Path) -> Image.Image:
    im = Image.open(src_path).convert("RGB")
    w, h = im.size
    # Crop inward by 16% to strip the outer frame, and ignore the 4 rounded corner zones when finding artwork bbox
    margin_x = int(round(w * 164 / 1024))
    margin_y = int(round(h * 164 / 1024))
    inner = im.crop((margin_x, margin_y, w - margin_x, h - margin_y))

    iw, ih = inner.size
    px = inner.load()
    min_x, min_y = iw, ih
    max_x, max_y = -1, -1
    corner_skip = int(round(iw * 0.14))

    for y in range(ih):
        for x in range(iw):
            if (x < corner_skip or x >= iw - corner_skip) and (
                y < corner_skip or y >= ih - corner_skip
            ):
                continue
            r, g, b = px[x, y]
            dist = math.sqrt(
                (r - BG_COLOR[0]) ** 2
                + (g - BG_COLOR[1]) ** 2
                + (b - BG_COLOR[2]) ** 2
            )
            if dist > 28:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y

    if max_x < min_x or max_y < min_y:
        raise RuntimeError("Failed to detect artwork bounding box")

    pad = 4
    crop_box = (
        max(0, min_x - pad),
        max(0, min_y - pad),
        min(iw, max_x + pad + 1),
        min(ih, max_y + pad + 1),
    )
    artwork = inner.crop(crop_box).convert("RGBA")

    # Normalize near-background pixels smoothly to exact BG_COLOR for seamless edges
    apx = artwork.load()
    aw, ah = artwork.size
    for y in range(ah):
        for x in range(aw):
            r, g, b, a = apx[x, y]
            dist = math.sqrt(
                (r - BG_COLOR[0]) ** 2
                + (g - BG_COLOR[1]) ** 2
                + (b - BG_COLOR[2]) ** 2
            )
            if dist < 14:
                apx[x, y] = (*BG_COLOR, 255)
    return artwork


def render_centered_logo(
    artwork: Image.Image, width: int, height: int, fill_ratio: float
) -> Image.Image:
    canvas = Image.new("RGBA", (width, height), (*BG_COLOR, 255))
    target_box = max(1, int(round(min(width, height) * fill_ratio)))
    aw, ah = artwork.size
    scale = min(target_box / aw, target_box / ah)
    nw = max(1, int(round(aw * scale)))
    nh = max(1, int(round(ah * scale)))
    resized = artwork.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (width - nw) // 2
    oy = (height - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def main() -> None:
    if not SOURCE_IMG.exists():
        raise FileNotFoundError(f"Source icon missing: {SOURCE_IMG}")

    artwork = extract_artwork(SOURCE_IMG)
    print(f"Extracted tight artwork size: {artwork.size}")

    # 1. PWA & Web icons
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    render_centered_logo(artwork, 192, 192, 0.72).save(PUBLIC_DIR / "icon-192.png")
    render_centered_logo(artwork, 512, 512, 0.72).save(PUBLIC_DIR / "icon-512.png")
    render_centered_logo(artwork, 180, 180, 0.72).save(
        PUBLIC_DIR / "apple-touch-icon.png"
    )
    print("Saved PWA & Apple touch icons")

    # 2. Android legacy & round launcher icons
    legacy_sizes = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, size in legacy_sizes.items():
        d = ANDROID_RES / folder
        if not d.exists():
            continue
        icon_img = render_centered_logo(artwork, size, size, 0.72)
        icon_img.save(d / "ic_launcher.png")
        icon_img.save(d / "ic_launcher_round.png")

    # 3. Android Adaptive Icon foregrounds (54% fill inside 108dp safe zone)
    fg_sizes = {
        "mipmap-mdpi": 108,
        "mipmap-hdpi": 162,
        "mipmap-xhdpi": 216,
        "mipmap-xxhdpi": 324,
        "mipmap-xxxhdpi": 432,
    }
    for folder, size in fg_sizes.items():
        d = ANDROID_RES / folder
        if not d.exists():
            continue
        fg_img = render_centered_logo(artwork, size, size, 0.54)
        fg_img.save(d / "ic_launcher_foreground.png")
    print("Saved Android launcher & adaptive foreground icons")

    # 4. Android splash screens (preserve exact dimensions of existing files)
    splash_files = list(ANDROID_RES.glob("drawable*/splash.png"))
    for sf in splash_files:
        with Image.open(sf) as existing:
            sw, sh = existing.size
        splash_img = render_centered_logo(artwork, sw, sh, 0.28).convert("RGB")
        splash_img.save(sf)
    print(f"Updated {len(splash_files)} Android splash screens")


if __name__ == "__main__":
    main()
