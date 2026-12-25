# BreadCheck Agent Handover

## Repository

- GitHub: https://github.com/Doobyy/BreadCheck
- Branch: `main`
- Latest commit: `1e32ab9 Refactor ledger around editable snippets`
- Working tree was clean at handover.

## What is implemented

BreadCheck is a Vite + React static PoE2 loot tracker designed for GitHub Pages.

- Session start/end controls, elapsed time, Divine rate override, and Div/hr.
- Paste, drag/drop, and file-picker capture flow.
- Dedicated `matcher.worker.js` worker entry point for image processing.
- Review staging table before saving a capture.
- Event-sourced run model: snippets are the source of truth; totals are derived from enabled snippets.
- IndexedDB persistence in `src/services/db.js` using the `breadcheck-ledger` database and `runs` object store.
- Snippet records contain `snippetId`, `timestamp`, `thumbnailWebp`, `pHash`, `enabled`, `note`, and editable `items[]`.
- Snippet inspection supports include/exclude, quantity edits, item swaps, unit-price overrides, source badges, line deletion, and manual item creation.
- Completed-run JSON export/import and flat line-item CSV export.
- GitHub Pages workflow at `.github/workflows/deploy.yml`.

## Important files

- `src/App.jsx` — active run lifecycle, IndexedDB loading/saving, derived summary totals.
- `src/components/PasteStage.jsx` — global paste/drop/file capture and worker staging.
- `src/components/SnippetLog.jsx` — snippet audit panel, line-item editing, `runTotals()`.
- `src/components/RunLedger.jsx` — completed-run history and exports.
- `src/services/db.js` — IndexedDB helpers.
- `src/workers/matcher.worker.js` — worker API, NMS, confidence/margin gates, pHash helper, placeholder detector.
- `src/services/economy.js` — static prices snapshot loader and quote normalization.
- `public/data/manifest.json` — placeholder icon manifest.
- `public/data/prices.json` — placeholder economy snapshot.

## Verification

Run from the repository root:

```bash
npm install
npm test
npm run build
```

The last verification passed both `npm test` and `npm run build`.

## Known limitations / next priorities

1. The worker detector is still placeholder logic. It does not yet perform real sprite/template matching across arbitrary screenshots. Real icon assets and a production CV pipeline are still required.
2. `pHash` currently uses a capture metadata string for duplicate detection in `PasteStage`; replace it with the worker's real image perceptual hash and persist the hash across sessions.
3. Economy snapshot data is not yet wired into the editable snippet UI. `unitValue` is currently seeded from placeholder/demo values. Integrate `economy.js`, stale indicators, manual JSON snapshot upload, and unpriced/stale pricing behavior.
4. The snippet inspector currently shows the submitted image but does not draw clickable crop boxes over it. Use each item's `cropBox` to render an overlay and synchronize selection with the line-item table.
5. The delete toast reports deletion, but the undo action is not fully wired into the rendered toast. Add a visible `UNDO` button that restores the last deleted snippet.
6. Add a run-level `+ Add Manual Item` control in addition to the existing per-snippet manual item button.
7. Add tests for `runTotals`, snippet enable/exclude behavior, CSV flattening, IndexedDB persistence, and import/export round trips.

## GitHub Pages

The workflow builds `dist` with Vite's relative `./` base and deploys it with GitHub Actions. In the repository settings, use:

`Settings → Pages → Source: GitHub Actions`

Do not open the source `index.html` directly from the file system. Use `npm run dev`, serve `dist`, or use the deployed Pages URL.

## Safe continuation workflow

1. Inspect the current implementation and run the verification commands above.
2. Keep run state event-sourced: never add a separate mutable aggregate counter.
3. Use `putRun()` after every user edit so refreshes do not lose audit changes.
4. Keep generated `dist/` and `node_modules/` out of Git; they are covered by `.gitignore`.
5. Commit focused changes to `main`, verify the build, then push.
