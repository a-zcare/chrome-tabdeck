#!/usr/bin/env python3
"""Regenerate placeholder gallery covers (overwrites original illustrated artwork).

Each cover is a deterministic gradient with a geometric accent and the
service name set in DejaVu Sans. Output keeps the existing file names so saved
tiles that reference `gallery/<name>.webp` keep working.

Usage: python3 scripts/generate-covers.py --force
This replaces original artwork with basic generated placeholder covers.
Requires Pillow with WebP support.
"""
import colorsys, hashlib, json, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'gallery'
FONT = next((arg for arg in sys.argv[1:] if arg != '--force'), '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
LABELS = {
    'GCP': 'GCP', 'GeminiApi': 'Gemini API', 'TMDB': 'TMDB', 'aider': 'Aider',
    'antigravity': 'Antigravity', 'azcare': 'A-Z Care', 'azella': 'Azella', 'canva': 'Canva',
    'chatgpt': 'ChatGPT', 'claude': 'Claude', 'continue-dev': 'Continue', 'copilot': 'Copilot',
    'coursera': 'Coursera', 'cursor': 'Cursor', 'cv': 'CV', 'deepseek': 'DeepSeek', 'devin': 'Devin',
    'dokobit': 'Dokobit', 'figma': 'Figma', 'flowiseai': 'Flowise', 'gemini': 'Gemini',
    'github': 'GitHub', 'githubCopilot': 'GitHub Copilot', 'gmail': 'Gmail', 'google': 'Google',
    'grapheneos': 'GrapheneOS', 'grok': 'Grok', 'hashicorp': 'HashiCorp', 'hermes': 'Hermes',
    'hetzner': 'Hetzner', 'linkedin': 'LinkedIn', 'mkdocs': 'MkDocs', 'n8n': 'n8n', 'ollama': 'Ollama',
    'openclaw': 'OpenClaw', 'opencode-ai': 'opencode', 'opentofu': 'OpenTofu',
    'perplexity': 'Perplexity', 'redhat': 'Red Hat', 'replit': 'Replit', 'roadmap': 'Roadmap',
    'comfyui': 'ComfyUI', 'duckdns': 'DuckDNS', 'ollama-api': 'Ollama API',
    'open-webui': 'Open WebUI', 'qdrant': 'Qdrant', 'searxng': 'SearXNG',
    'seasonvar': 'Seasonvar', 'ss': 'SS', 'youtube': 'YouTube', 'youtubemusic': 'YouTube Music',
}
SIZES = [(512, 373, 80, ''), (256, 186, 78, '256'), (96, 70, 75, '96')]


def rgb(h, s, v):
    return tuple(int(c * 255) for c in colorsys.hsv_to_rgb(h % 1, s, v))


def cover(name, label):
    seed = hashlib.sha256(name.encode()).digest()
    hue = seed[0] / 255
    W, H, S = 1024, 746, 2
    a, b = rgb(hue, 0.62, 0.42), rgb(hue + 0.08, 0.72, 0.86)
    img = Image.new('RGB', (W, H))
    px = img.load()
    for y in range(H):
        for x in range(W):
            t = (x / W * 0.6 + y / H * 0.4)
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
    d = ImageDraw.Draw(img, 'RGBA')
    shape = seed[1] % 3
    r = 180 + seed[2] % 120
    cx, cy = 700 + seed[3] % 200, 150 + seed[4] % 200
    if shape == 0:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 255, 255, 38))
    elif shape == 1:
        d.rounded_rectangle((cx - r, cy - r, cx + r, cy + r), radius=64, fill=(255, 255, 255, 34))
    else:
        d.polygon([(cx, cy - r), (cx + r, cy + r), (cx - r, cy + r)], fill=(255, 255, 255, 34))
    d.ellipse((-160, H - 260, 340, H + 240), fill=(0, 0, 0, 40))
    initials = ''.join(w[0] for w in label.replace('-', ' ').split()[:2]).upper()
    big = ImageFont.truetype(FONT, 260)
    d.text((70, 90), initials, font=big, fill=(255, 255, 255, 235))
    size = 92
    while True:
        small = ImageFont.truetype(FONT, size)
        if d.textlength(label, font=small) <= W - 140 or size <= 40:
            break
        size -= 4
    d.text((72, H - 90 - size), label, font=small, fill=(255, 255, 255, 230))
    return img


def main():
    if '--force' not in sys.argv:
        print('Refusing to overwrite original illustrated bookmark artwork. Use --force to replace it with placeholder covers.')
        sys.exit(1)
    names = json.loads((ROOT / 'src' / 'gallery.json').read_text())
    for file in names:
        stem = file.removesuffix('.webp')
        img = cover(stem, LABELS[stem])
        for w, h, q, sub in SIZES:
            target = OUT / sub / file if sub else OUT / file
            target.parent.mkdir(parents=True, exist_ok=True)
            img.resize((w, h), Image.LANCZOS).save(target, 'WEBP', quality=q, method=6)


if __name__ == '__main__':
    main()
