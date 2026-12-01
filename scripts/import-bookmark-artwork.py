#!/usr/bin/env python3
"""Import original browser-bookmarks ZIP into Chrome TabDeck's offline gallery.

Usage:
  python3 -m pip install Pillow
  python3 scripts/import-bookmark-artwork.py ~/Downloads/browser-bookmarks-main.zip
"""
from __future__ import annotations

import argparse
import io
import json
from pathlib import Path
from zipfile import ZipFile

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
GALLERY = ROOT / 'public' / 'gallery'
SIZES = ((256, 186, 78), (96, 70, 75))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path, help='browser-bookmarks-main.zip')
    args = parser.parse_args()

    with ZipFile(args.archive) as source:
        files = {Path(p).name: p for p in source.namelist() if not p.endswith('/')}
        webps = sorted(n for n in files if n.lower().endswith('.webp'))
        if not webps:
            parser.error('No .webp images found in the ZIP archive')
        jpeg = [f'{Path(name).stem}.jpg' for name in webps]
        missing = [name for name in jpeg if name not in files]
        if missing:
            parser.error('Missing matching JPG originals: ' + ', '.join(missing))
        for name in webps + jpeg:
            with Image.open(io.BytesIO(source.read(files[name]))) as img:
                img.verify()

        for name in webps:
            content = source.read(files[name])
            target = GALLERY / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
            with Image.open(io.BytesIO(content)) as opened:
                image = opened.convert('RGB')
                for width, height, quality in SIZES:
                    dest = GALLERY / str(width) / name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    image.resize((width, height), Image.Resampling.LANCZOS).save(
                        dest, 'WEBP', quality=quality, method=6)
            jpg_name = f'{Path(name).stem}.jpg'
            jpg_target = GALLERY / 'jpg' / jpg_name
            jpg_target.parent.mkdir(parents=True, exist_ok=True)
            jpg_target.write_bytes(source.read(files[jpg_name]))

        if 'preview.jpg' in files:
            preview = ROOT / 'docs' / 'browser-bookmarks-preview.jpg'
            preview.parent.mkdir(parents=True, exist_ok=True)
            preview.write_bytes(source.read(files['preview.jpg']))
        gallery_json = ROOT / 'src' / 'gallery.json'
        gallery_json.parent.mkdir(parents=True, exist_ok=True)
        gallery_json.write_text(json.dumps(webps, ensure_ascii=False, indent=2) + '\n')
        print(f'Imported {len(webps)} original WebPs and {len(jpeg)} JPGs,')
        print(f'{len(webps)*len(SIZES)} resized WebPs; gallery index updated.')


if __name__ == '__main__':
    main()
