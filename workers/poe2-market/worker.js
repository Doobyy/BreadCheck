const API_BASE = "https://poe.ninja/poe2/api/economy";
const CACHE_PREFIX = "breadcheck:poe2:v1";
const FRESH_MS = 15 * 60 * 1000;
const MAX_STALE_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12000;
const USER_AGENT = "BreadCheck/1.0 (PoE2 market data; https://github.com/Doobyy/BreadCheck)";

// Exchange categories only: currency-like tradeables, not unique gear/stash tabs.
export const MARKET_CATEGORIES = [
  "Currency",
  "Fragments",
  "Abyss",
  "UncutGems",
  "LineageSupportGems",
  "Essences",
  "SoulCores",
  "Idols",
  "Runes",
  "Ritual",
  "Expedition",
  "Delirium",
  "Breach",
  "Verisium",
  "Forgemarks"
];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8"
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "GET") return json({ ok: false, error: "method_not_allowed" }, 405);

    try {
      if (url.pathname === "/" || url.pathname === "/api/health") {
        return json({
          ok: true,
          service: "breadcheck-poe2-market",
          categories: MARKET_CATEGORIES,
          cacheConfigured: Boolean(env.MARKET_CACHE),
          generatedAt: new Date().toISOString()
        });
      }

      if (url.pathname === "/api/image") {
        const raw = url.searchParams.get("url") || "";
        let imageUrl;
        try { imageUrl = new URL(raw); } catch { return json({ ok: false, error: "invalid_image_url" }, 400); }
        if (imageUrl.protocol !== "https:" || imageUrl.hostname !== "assets.poe.ninja" || !imageUrl.pathname.startsWith("/poe2/items/")) {
          return json({ ok: false, error: "image_host_not_allowed" }, 400);
        }
        const upstream = await fetch(imageUrl.toString(), {
          headers: { "User-Agent": USER_AGENT, "Referer": "https://poe.ninja/", "Accept": "image/avif,image/webp,image/*,*/*" }
        });
        if (!upstream.ok) return json({ ok: false, error: "image_upstream_failed", status: upstream.status }, 502);
        const contentType = upstream.headers.get("Content-Type") || "application/octet-stream";
        if (!contentType.startsWith("image/")) return json({ ok: false, error: "invalid_image_content_type" }, 502);
        const headers = new Headers({
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=86400, s-maxage=604800",
          "Content-Type": contentType,
          "X-Content-Type-Options": "nosniff"
        });
        const length = upstream.headers.get("Content-Length");
        if (length) headers.set("Content-Length", length);
        return new Response(upstream.body, { status: 200, headers });
      }

      if (url.pathname === "/api/leagues") {
        const cached = await readCache(env, leagueKey("leagues"));
        if (cached && Date.now() - cached.cachedAt < FRESH_MS) return json(withMeta(cached.data, cached, "kv"));
        const data = await fetchJson(`${API_BASE}/leagues`);
        const leagues = normalizeLeagues(data);
        const record = await writeCache(env, leagueKey("leagues"), leagues);
        return json(withMeta(leagues, record, "upstream"));
      }

      if (url.pathname === "/api/catalog") {
        const league = requiredLeague(url);
        const categories = {};
        const meta = {};
        const types = requestedCategories(url);
        // Keep cold-start catalogue requests bounded while avoiding a long serial fetch.
        for (let i = 0; i < types.length; i += 3) {
          const batch = types.slice(i, i + 3);
          const results = await Promise.all(batch.map(type => getCategory(env, league, type)));
          batch.forEach((type, index) => {
            categories[type] = results[index].data;
            meta[type] = results[index].meta;
          });
        }
        return json({
          ok: true, league, generatedAt: new Date().toISOString(),
          categories, meta,
          totals: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v.items.length]))
        });
      }

      if (url.pathname === "/api/market") {
        const league = requiredLeague(url);
        const type = String(url.searchParams.get("type") || "Currency");
        if (!MARKET_CATEGORIES.includes(type)) return json({ ok: false, error: "unsupported_category", supported: MARKET_CATEGORIES }, 400);
        const result = await getCategory(env, league, type);
        return json({ ok: true, league, type, ...result.data, _meta: result.meta });
      }

      if (url.pathname === "/api/diagnostics") {
        const league = String(url.searchParams.get("league") || "Standard");
        const checks = {};
        for (const type of MARKET_CATEGORIES) {
          try {
            const result = await getCategory(env, league, type);
            const augmentation = type === "Currency"
              ? result.data.items.find(item => item.name.toLowerCase() === "orb of augmentation")
              : null;
            checks[type] = {
              ok: result.data.items.length > 0,
              count: result.data.items.length,
              pricedCount: result.data.items.filter(item => item.priced).length,
              source: result.meta.source,
              stale: result.meta.stale,
              orbOfAugmentationFound: augmentation ? true : (type === "Currency" ? false : undefined),
              augmentation: augmentation || undefined
            };
          } catch (error) {
            checks[type] = { ok: false, error: String(error.message || error) };
          }
        }
        return json({ ok: Object.values(checks).some(x => x.ok), league, checkedAt: new Date().toISOString(), checks });
      }

      return json({ ok: false, error: "not_found" }, 404);
    } catch (error) {
      return json({ ok: false, error: "request_failed", message: String(error.message || error) }, 502);
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(refreshScheduledMarkets(env));
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Cache-Control": "no-store" }
  });
}

function requiredLeague(url) {
  const league = String(url.searchParams.get("league") || "").trim();
  if (!league) throw new Error("Missing required ?league= parameter. Use /api/leagues to see league IDs.");
  return league;
}

function requestedCategories(url) {
  const raw = url.searchParams.get("types");
  if (!raw) return MARKET_CATEGORIES;
  const requested = [...new Set(raw.split(",").map(x => x.trim()).filter(Boolean))];
  const invalid = requested.filter(x => !MARKET_CATEGORIES.includes(x));
  if (invalid.length) throw new Error(`Unsupported categories: ${invalid.join(", ")}`);
  return requested;
}

function leagueKey(name) {
  return `${CACHE_PREFIX}:${String(name).toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
}
function categoryKey(league, type) {
  return `${CACHE_PREFIX}:market:${String(league).toLowerCase().replace(/[^a-z0-9-]/g, "-")}:${type}`;
}

async function getCategory(env, league, type) {
  const key = categoryKey(league, type);
  const cached = await readCache(env, key);
  const age = cached ? Date.now() - cached.cachedAt : Infinity;
  if (cached && age <= FRESH_MS) {
    return { data: cached.data, meta: cacheMeta(cached, "kv", false) };
  }

  try {
    const endpoint = `${API_BASE}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
    const payload = await fetchJson(endpoint);
    const normalized = normalizeOverview(payload);
    if (!normalized.items.length) throw new Error(`PoE Ninja returned no catalogue items for ${type}`);
    const record = await writeCache(env, key, normalized);
    return { data: normalized, meta: cacheMeta(record, "upstream", false) };
  } catch (error) {
    if (cached && age <= MAX_STALE_MS) {
      return { data: cached.data, meta: { ...cacheMeta(cached, "kv-stale", true), refreshError: String(error.message || error) } };
    }
    throw new Error(`${type} for ${league}: ${String(error.message || error)}`);
  }
}

async function refreshScheduledMarkets(env) {
  if (!env.MARKET_CACHE) {
    console.error("MARKET_CACHE KV binding is missing");
    return;
  }
  let leagues = [];
  try {
    leagues = normalizeLeagues(await fetchJson(`${API_BASE}/leagues`));
    await writeCache(env, leagueKey("leagues"), leagues);
  } catch (error) {
    console.error("Unable to refresh PoE2 league list", String(error.message || error));
    const old = await readCache(env, leagueKey("leagues"));
    leagues = old?.data || [];
  }

  const current = leagues.find(x => x.current) || leagues[0];
  const targets = [...new Set([current?.id, "Standard"].filter(Boolean))];
  for (const league of targets) {
    // Small batches avoid hammering the upstream API and stay within Worker subrequest limits.
    for (let i = 0; i < MARKET_CATEGORIES.length; i += 3) {
      const batch = MARKET_CATEGORIES.slice(i, i + 3);
      await Promise.all(batch.map(async type => {
        try {
          const endpoint = `${API_BASE}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
          const payload = await fetchJson(endpoint);
          const data = normalizeOverview(payload);
          if (!data.items.length) throw new Error("empty catalogue response");
          await writeCache(env, categoryKey(league, type), data);
          console.log("Refreshed", league, type, data.items.length);
        } catch (error) {
          console.error("Category refresh failed", league, type, String(error.message || error));
        }
      }));
      if (i + 3 < MARKET_CATEGORIES.length) await sleep(300);
    }
  }
}

async function fetchJson(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Upstream HTTP " + response.status);
      return await response.json();
    } catch (error) {
      lastError = error.name === "AbortError" ? new Error("Upstream request timed out") : error;
      if (attempt < 3) await sleep(attempt * 400);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError || new Error("Upstream request failed");
}

export function normalizeLeagues(payload) {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.leagues) ? payload.leagues : [];
  return list.map((entry, index) => ({
    id: String(entry?.id || entry?.name || "").trim(),
    name: String(entry?.name || entry?.id || "").trim(),
    current: Boolean(entry?.current || entry?.category?.current)
  })).filter(x => x.id);
}

// Merge every metadata source with every price line. Metadata-only items are retained
// and explicitly marked unpriced, rather than being dropped from the searchable catalogue.
export function normalizeOverview(payload = {}) {
  const sources = [
    payload?.items,
    payload?.core?.items,
    payload?.coreItems
  ];
  const metadata = new Map();
  for (const source of sources) {
    const entries = Array.isArray(source)
      ? source
      : source && typeof source === "object"
        ? Object.entries(source).map(([id, value]) => ({ id, ...(value && typeof value === "object" ? value : {}) }))
        : [];
    for (const item of entries) {
      if (!item || typeof item !== "object") continue;
      const id = String(item.id ?? item.itemId ?? item.detailsId ?? "").trim();
      const name = String(item.name || item.baseType || item.detailsId || "").trim();
      if (!id && !name) continue;
      const key = id || name.toLowerCase();
      metadata.set(key, { ...(metadata.get(key) || {}), ...item, id: id || key });
    }
  }

  const lines = Array.isArray(payload?.lines) ? payload.lines : [];
  const byId = new Map();
  for (const line of lines) {
    if (!line || typeof line !== "object") continue;
    const id = String(line.id ?? line.itemId ?? line.detailsId ?? "").trim();
    const key = id || String(line.name || line.baseType || "").toLowerCase();
    if (!key) continue;
    byId.set(key, { ...(byId.get(key) || {}), ...line, id: id || key });
  }

  const allKeys = new Set([...metadata.keys(), ...byId.keys()]);
  const items = [...allKeys].map(key => {
    const meta = metadata.get(key) || {};
    const line = byId.get(key) || {};
    const name = String(line.name || meta.name || line.baseType || meta.baseType || line.detailsId || meta.detailsId || "").trim();
    const value = Number(line.primaryValue ?? line.chaosValue ?? line.chaosEquivalent);
    const priced = Number.isFinite(value) && value > 0;
    return {
      id: String(line.id || meta.id || key),
      name,
      variant: String(line.variant || meta.variant || ""),
      baseType: String(line.baseType || meta.baseType || name),
      detailsId: String(line.detailsId || meta.detailsId || ""),
      icon: String(line.icon || meta.icon || meta.image || ""),
      primaryValue: priced ? value : null,
      chaosValue: Number.isFinite(Number(line.chaosValue)) && Number(line.chaosValue) > 0 ? Number(line.chaosValue) : null,
      listingCount: line.listingCount ?? null,
      priced
    };
  }).filter(item => item.name);

  items.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return {
    items,
    sourceCounts: {
      metadata: metadata.size,
      priceLines: byId.size,
      merged: items.length
    }
  };
}

async function readCache(env, key) {
  if (!env.MARKET_CACHE) return null;
  try {
    const raw = await env.MARKET_CACHE.get(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && value.data && Number.isFinite(value.cachedAt) ? value : null;
  } catch {
    return null;
  }
}
async function writeCache(env, key, data) {
  const record = { data, cachedAt: Date.now(), updatedAt: new Date().toISOString() };
  if (env.MARKET_CACHE) await env.MARKET_CACHE.put(key, JSON.stringify(record), { expirationTtl: 60 * 60 * 24 * 3 });
  return record;
}
function cacheMeta(record, source, stale) {
  return {
    source, stale, updatedAt: record.updatedAt,
    ageSeconds: Math.max(0, Math.floor((Date.now() - record.cachedAt) / 1000))
  };
}
function withMeta(data, record, source) {
  return { ok: true, data, _meta: cacheMeta(record, source, false) };
}
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
