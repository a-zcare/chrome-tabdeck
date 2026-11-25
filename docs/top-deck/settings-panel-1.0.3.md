# Top Deck 1.0.3 — settings panel and edit modules

## Reference comparison

Implemented against the editable screens in [Top Deck Figma](https://www.figma.com/design/0CTzJX1RwMjKjVD7TFVu4u): Browse/Desktop (`1:26`), Edit and modules/Desktop (`1:62`), Settings/Desktop (`1:123`) and Settings/420 px (`1:207`). The settings drawer is about 400 px on desktop so the live workspace remains visible; it fills narrow windows. The selected section content comes first, followed by the collapsible section list and a fixed action footer. Existing local cover artwork is retained instead of replacing tiles with the Figma mockup's letter samples.

## Screenshots from the built extension

- [Compact workspace, 1440 × 900](compact-1440.png)
- [Edit mode with module cards](editing.png)
- [Settings layout, English](settings-layout-en.png)
- [Profile cards](settings-profiles.png)
- [Settings at 1024 × 768](settings-layout-1024.png)
- [Settings at 420 px, Russian and extra-large text](settings-narrow-ru.png)
- [Paper theme](light-theme.png)

## Behavior

- Edit mode displays bookmark, calendar and note cards with a visibility switch and Left/Right controls. Calendar can be placed below bookmarks when both are visible on the same side.
- Module changes are kept in the active profile's existing settings and use the edit draft's save/discard flow. Existing top, bottom or overlay placements are retained until the user chooses a side.
- The profile screen displays an active marker. Header visibility is controlled from Profiles; the legacy global preference remains readable for compatibility.
- “Use one size for all tiles” ignores per-tile/group size overrides while enabled. It does not rewrite them, so disabling it restores prior sizes.
- No data schema migration was needed. Existing archive and profile shapes remain compatible.

## Verification

Automated checks: `npm test`, `npm run build`, and `npm run test:browser`. Browser coverage includes edit-mode modules persisting after reload without changing another profile, settings keyboard navigation/Escape, narrow layout overflow, theme/text-size/language persistence, existing 1.3.1 backup restoration, offline local covers, and the individual-size restore scenario.

Visual review ran against a production build in Chromium at 1440 × 900, 1024 × 768 and 420 × 860. Figma alignment was checked against the four frames above. This is Chromium-based automated review, not a manual Windows Chrome validation. Google OAuth requires a configured owner client and was not exercised as a live account in this UI review.
