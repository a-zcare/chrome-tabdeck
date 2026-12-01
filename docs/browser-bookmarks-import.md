# Original illustrated bookmark artwork

Chrome TabDeck already includes a local/offline gallery, but current assets are
lightweight generated placeholder covers. The archived browser-bookmarks ZIP
contains **51 illustrated designs**.

To restore the illustrated artwork while retaining gallery URLs:

```bash
python3 -m pip install Pillow
python3 scripts/import-bookmark-artwork.py ~/Downloads/browser-bookmarks-main.zip
npm test
npm run build
```

This updates `src/gallery.json`, restores original full-size WebP images to
`public/gallery/`, generates matching `public/gallery/256` and
`public/gallery/96` WebPs, and retains original JPGs in
`public/gallery/jpg/`.

Six names are not in the existing 45-item gallery: `comfyui`, `duckdns`,
`ollama-api`, `open-webui`, `qdrant`, and `searxng`.

**Do not delete browser-bookmarks until imported assets have been merged, the
extension has been verified, and external image URLs have been updated.**

Please check artwork ownership and brand/trademark guidelines before
redistributing these images.
