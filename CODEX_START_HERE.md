# Codex Start Here — BreadCheck MVP Rebuild

The old application prototype has been removed from this branch. Do not attempt to restore or extend its placeholder matcher, demo data, or unfinished loot-ledger UI.

## Product workflow

1. User builds a persistent image library of canonical PoE2 item records, with multiple reference samples per item.
2. User links each canonical item/variant to the correct PoE Ninja market entry.
3. User pastes/uploads a stash screenshot.
4. Scanner finds occupied grid slots and identifies item identity/variant (including Roman numeral distinctions).
5. A separate pass reads the Arabic stack quantity from the original screenshot. A stack of one visibly displays 1; OCR failure must never silently default to 1.
6. Results aggregate by canonical item ID, excluding user-configured ignored items.
7. Current reliable market prices are applied and the stash total is calculated in Divine Orbs.
8. Scan, detections, corrections, and price snapshots are persisted for later review.

## Non-negotiable recognition distinction

- Roman numerals are part of item identity/tier and must remain in the recognition crop.
- The Arabic stack counter in the top-left is quantity and must be read separately.
- Do not confuse Roman numerals with Arabic stack quantities.
- Item identity confidence and quantity confidence must be independent.

## First acceptance fixture

Use the user-provided stash screenshot from the project conversation as an acceptance fixture when it is available to Codex. It contains multiple stacks, repeated item types, Roman numeral item variants, and items that should be ignored (tablets, waystones, runes). The expected manually interpreted totals are in the user-provided full development brief.

Do not hardcode the screenshot's positions or expected results. The scanner must generalize to other stash screenshots.

## Engineering guardrails

- Build in stages: library → pricing/linking → grid/slot extraction → item identification → quantity OCR → aggregation → valuation/storage.
- No placeholder functionality presented as complete.
- Prefer local browser persistence (IndexedDB) for user images and scan data.
- Keep market data retrieval centralized and cache last-known-good data with freshness indicators.
- Missing/unreadable quantity is a review state, not quantity 1.
- Missing/unpriced market data is not zero.
- Preserve Roman numeral markings in recognition samples.
- Keep GitHub Pages compatibility. Vite base must work at `https://doobyy.github.io/BreadCheck/`.
- Run tests and production build at every meaningful stage.
- Commit work in logical increments and report actual test results.

## Existing baseline

This branch intentionally retains only the basic React/Vite toolchain, package lock, Vite config, GitHub Pages Actions workflow, and a minimal app shell. All previous application components, worker, placeholder data, and old tests were removed from this branch to give the MVP a clean foundation.
