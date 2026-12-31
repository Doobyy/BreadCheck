# Developer Library Workshop

This is a local-only authoring tool. It is not exposed in production builds and its saved records are not connected to BreadCheck's live scanner yet.

## Open it

1. Run `npm install` once.
2. Run `npm run dev`.
3. Open the local Vite URL with `?dev=1`, for example `http://localhost:5173/?dev=1`.
4. The **Library Workshop** tab appears only when Vite is running in development mode.

## Workflow

1. Paste a screenshot or upload a PNG/JPG/WebP.
2. Choose a detection strategy:
   - **Standard stash:** solve the 5×12 reference grid, find occupied cells, and merge adjacent cells where the internal seam is not visible. This supports multi-cell footprints instead of treating every cell as an item.
   - **Currency / specialized:** search for bordered rectangular containers at several likely item footprints without assuming a fixed grid.
3. Choose the stock resolution profile.
4. Click **Analyze & Crop All Containers**.
5. Classify each crop as a PoE Ninja item, custom item, Ignore, or leave it unclassified.
6. Save classified records locally. Export a JSON backup from the saved-record panel.

Ninja listings are fetched on demand through the existing Worker relay. The workshop does not write to Cloudflare KV, create cron jobs, or deploy anything.

## Crop normalization

For each 43×43 base-cell unit:
- Source content starts 3px in from the left.
- Source content starts 14px down from the top (3px edge + 11px stack-count exclusion).
- Source content ends 3px above the bottom edge.
- Source content is 37×26px.
- Transparent padding is restored to a 40×29px output: 1px left, 2px right, 3px bottom.

For multi-cell items, this geometry is applied per 43px cell unit, producing 40×29 pixels per footprint cell. This keeps stack counts out while retaining the lower icon artwork and tier numerals.

## Saved record types

- **Ninja:** stores category, listing ID, name, variant and base type for future market mapping.
- **Custom:** stores a custom name/category and optional manually maintained price + denomination.
- **Ignore:** stores the crop and a visual fingerprint. Future crops with a very close fingerprint are pre-classified as Ignore; the threshold is intentionally conservative.
- **Unclassified:** remains in the current review queue and is not saved until classified.

All records live in a separate IndexedDB object store named `builderRecords`. They are deliberately separate from the current recognition library.
