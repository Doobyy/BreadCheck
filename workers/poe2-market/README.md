# BreadCheck PoE2 Market Worker

This Worker is a thin, uncached proxy for PoE Ninja's public PoE2 economy API.

## Resource usage

- No Cloudflare KV binding or KV reads/writes.
- No scheduled trigger or background refresh.
- No periodic league/category polling.
- Requests are fetched from PoE Ninja only when BreadCheck asks for the data.
- The Worker retains a 3-attempt upstream retry with a 12-second timeout.

## Files

- `worker.js` — Worker implementation.
- `wrangler.toml` — deployment configuration (no KV or cron).
- `package.json` — local test command.
- `worker.test.js` — normalization tests.

## Deployment

From this directory, run `npx wrangler deploy`. Deploying this configuration removes the previous cron trigger and KV binding from the Worker. The existing KV namespace itself is not deleted; it is simply no longer referenced.

## API

- `GET /` or `GET /api/health` — service status and supported categories.
- `GET /api/leagues` — current league list from PoE Ninja.
- `GET /api/market?league=Conquerors%20of%20Wraeclast&type=Currency` — one exchange category.
- `GET /api/market?league=Conquerors%20of%20Wraeclast&type=UniqueTablets` — one stash-based unique equipment or Atlas tablet category.
- Exchange categories use PoE Ninja's `/exchange/current/overview`; equipment and tablet categories use `/stash/current/item/overview`.
- Stash categories: `UniqueWeapons`, `UniqueArmours`, `UniqueAccessories`, `UniqueFlasks`, `UniqueCharms`, `UniqueJewels`, `UniqueSanctumRelics`, `UniqueTablets`, and `PrecursorTablets`.
- The full library categorization list groups categories into General, Equipment, and Atlas. The market catalog endpoint remains exchange-only so equipment does not get mixed into the main currency valuation catalog.
- `GET /api/catalog?league=Conquerors%20of%20Wraeclast` — all exchange categories for the main valuation catalog.
- `GET /api/catalog?league=Standard&types=Currency,Fragments,Essences` — selected categories.
- `GET /api/diagnostics?league=Conquerors%20of%20Wraeclast` — counts and Orb of Augmentation presence.

The actual league ID must come from `/api/leagues`; do not guess it from a URL slug.

## Local tests

Run `npm test` in this folder. The tests use Node's built-in test runner and do not call PoE Ninja.
