# BreadCheck PoE2 Market Worker

This is a standalone Cloudflare Worker for BreadCheck's PoE2 tradeable-item catalogue and market prices. It follows the useful ScarabEV pattern (scheduled refresh, KV-backed cache, retries through stale-cache fallback, and a stable frontend API), but is intentionally limited to PoE2 exchange categories.

It does **not** fetch unique weapons, armour, accessories, or other gear/stash-tab listings. It covers currency and currency-like exchange categories used by a profit-per-hour calculator.

## What it does

- Fetches PoE Ninja's documented PoE2 economy overview endpoints.
- Refreshes the current league and Standard every 15 minutes.
- Caches each league/category independently in Cloudflare KV.
- Keeps metadata-only entries even when no current price line exists.
- Returns prices and catalogue entries from one stable same-origin Worker API.
- Falls back to cached data for up to six hours when PoE Ninja is temporarily unavailable.
- Exposes category counts and an explicit Orb of Augmentation diagnostic.

The Worker does not assume every category refresh succeeds. One failed category does not prevent other categories from refreshing.

## Files

- `worker.js` — Worker implementation.
- `wrangler.toml` — deployment configuration and cron schedule.
- `package.json` — local test command.
- `worker.test.js` — normalization tests.

## Cloudflare setup

1. In Cloudflare, open **Workers & Pages** and create a Worker named `breadcheck-poe2-market`.
2. Create a KV namespace, for example `BREADCHECK_MARKET_CACHE`.
3. Open the Worker settings and add a KV binding:
   - Variable name: `MARKET_CACHE`
   - KV namespace: `BREADCHECK_MARKET_CACHE`
4. Upload/deploy the contents of this folder. If using Wrangler, replace the placeholder KV namespace ID in `wrangler.toml`, then run `npx wrangler deploy` from this folder.
5. Add the cron trigger `*/15 * * * *` in Worker settings if it was not created from the Wrangler config.
6. Visit the Worker URL and check `/api/health`.

No API key is required for the documented public PoE Ninja economy endpoints. Do not put secrets in the frontend.

## API

- `GET /` or `GET /api/health` — service status and supported categories.
- `GET /api/leagues` — current league list from PoE Ninja.
- `GET /api/market?league=Conquerors%20of%20Wraeclast&type=Currency` — one normalized category.
- `GET /api/catalog?league=Conquerors%20of%20Wraeclast` — all supported categories.
- `GET /api/catalog?league=Standard&types=Currency,Fragments,Essences` — selected categories.
- `GET /api/diagnostics?league=Conquerors%20of%20Wraeclast` — counts, cache state, and whether Orb of Augmentation is present.

The actual league ID must come from `/api/leagues`; do not guess it from a URL slug.

## First verification

After deploying, open:

1. `/api/health`
2. `/api/leagues`
3. `/api/market?league=Conquerors%20of%20Wraeclast&type=Currency`
4. `/api/diagnostics?league=Conquerors%20of%20Wraeclast`

Check that Currency includes Orb of Augmentation and that the diagnostics report its presence. If it is missing from the Worker's normalized output, compare the upstream overview payload with its metadata and price-line counts; do not add a hardcoded item name as a fake catalogue entry.

## Local tests

Run `npm test` in this folder. The tests use Node's built-in test runner and do not call PoE Ninja.

## BreadCheck frontend integration (later step)

Once the Worker is deployed and verified, configure BreadCheck with its base URL and replace the static `market-data.json` loader with calls to `/api/catalog` or `/api/market`. Keep the Worker URL in a single frontend configuration value so it can be changed without editing the market service.
