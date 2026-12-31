#!/usr/bin/env python3
"""Rebuild approved SARU icon assets from build/icon-source.png (Pillow, dev only)."""
from math import ceil
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
assets = root / 'assets'
appx = root / 'build' / 'appx'
assets.mkdir(exist_ok=True)
appx.mkdir(parents=True, exist_ok=True)
with Image.open(root / 'build' / 'icon-source.png') as original:
    source = original.convert('RGBA')


def square(size, path):
    source.resize((size, size), Image.Resampling.LANCZOS).save(path)


square(512, assets / 'icon.png')
square(32, assets / 'tray.png')
source.resize((256, 256), Image.Resampling.LANCZOS).save(
    assets / 'icon.ico', sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)]
)
square(300, root / 'build' / 'store-listing-300x300.png')
for name, size in [('StoreLogo', 50), ('Square44x44Logo', 44), ('Square150x150Logo', 150)]:
    square(size, appx / f'{name}.png')
    for scale in (100, 125, 150, 200, 250, 300, 400):
        square(ceil(size * scale / 100), appx / f'{name}.scale-{scale}.png')
for size in (16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256):
    square(size, appx / f'Square44x44Logo.targetsize-{size}.png')
    square(size, appx / f'Square44x44Logo.targetsize-{size}_altform-unplated.png')
wide = Image.new('RGBA', (310, 150))
wide.paste(source.resize((150, 150), Image.Resampling.LANCZOS), (80, 0))
wide.save(appx / 'Wide310x150Logo.png')
print('SARU icon assets written:', assets, appx)
