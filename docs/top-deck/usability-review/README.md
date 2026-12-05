# Top Deck 1.0.8 usability review

The comparison starts from `1953a44` on `main`. The open PR #31 updates release documentation. Both builds use Manifest V3 and the same permissions.

## Findings and acceptance criteria

| Priority | Reproduce on the baseline | Expected behavior |
|---|---|---|
| P1 | Search for a tile in a named profile or for a calendar event. The type appears while the details are hidden. | Tiles show their visible profile name and group. Calendar entries show the date and source. Notes keep one type label. |
| P1 | Search a list long enough to overflow, then press Up to wrap to the last result. | The search field keeps focus and the selected result scrolls into view. Down wraps back to the first result. |
| P2 | Open a workspace on a wide screen and locate the control for adding a site. | The toolbar shows the localized Add site label on wide screens and keeps a labeled icon on narrow screens. |
| P2 | Compare the manifest and the privacy guide. | The guide explains when Top Deck requests access to open tabs and a site's favicon. |

## Screenshots

The visuals show the same synthetic workspace in Chromium, with the baseline on the left. The fixture contains long tile titles, nested bookmarks, a note, calendar events, and a birthday.

| State | Comparison |
|---|---|
| Populated workspace at 1440 px | [Workspace](compact-1440.jpg) |
| Mixed local search with a note and calendar event | [Search](mixed-search.jpg) |
| Edit mode with the module controls open | [Editing](editing.jpg) |
| Open calendar at 420 px | [Narrow calendar](calendar-420.jpg) |

Run `node scripts/visual-review.mjs` after building. Set `TABDECK_DIST` and `TABDECK_SCREENSHOT_DIR` to compare builds without overwriting the repository screenshots. The script also captures 768 and 1024 px, customizable themes, and Russian settings.

## Startup timings

Chrome for Testing 159 on Windows, headless, 1440 × 900. Each cell is the median of three launches. With the browser process running, timing starts at navigation to the new tab and ends when the first tile and search field are visible. For populated runs, a setup page seeds 250 additional tiles before the first timed navigation. The second sample opens another tab in the same profile.

| Profile | First baseline | First updated | Repeat baseline | Repeat updated |
|---|---:|---:|---:|---:|
| Factory defaults | 261 ms | 242 ms | 164 ms | 136 ms |
| 250 additional tiles | 164 ms | 160 ms | 117 ms | 130 ms |

The runs varied between 87 and 323 ms while other browser checks were running. Use these numbers as smoke measurements.

## Package and permissions

The standard ZIP was extracted and loaded as an unpacked extension in a new browser profile. The manifest reported 1.0.8, the checksum matched, and the archive contained 407 entries. Smoke checks covered the new-tab override, a local GitHub search, and the Add site dialog.

Workspace data and calendar caches use Chrome local storage. Custom images use IndexedDB. Preferences sync uses Chrome's sync storage when enabled. Bookmarks, the open-tab picker, the favicon control, Google Calendar and the remote holiday provider retain their existing permission checks. Google OAuth with a live account requires the owner-configured OAuth build and a test account.
