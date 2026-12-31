export const POE2_MARKET_CATEGORIES = [
  { type: 'Currency', label: 'Currency', kind: 'exchange', group: 'General' },
  { type: 'Fragments', label: 'Fragments', kind: 'exchange', group: 'General' },
  { type: 'Abyss', label: 'Abyssal Bones', kind: 'exchange', group: 'General' },
  { type: 'UncutGems', label: 'Uncut Gems', kind: 'exchange', group: 'General' },
  { type: 'LineageSupportGems', label: 'Lineage Gems', kind: 'exchange', group: 'General' },
  { type: 'Essences', label: 'Essences', kind: 'exchange', group: 'General' },
  { type: 'SoulCores', label: 'Soul Cores', kind: 'exchange', group: 'General' },
  { type: 'Idols', label: 'Idols', kind: 'exchange', group: 'General' },
  { type: 'Runes', label: 'Runes', kind: 'exchange', group: 'General' },
  { type: 'Ritual', label: 'Omens', kind: 'exchange', group: 'General' },
  { type: 'Expedition', label: 'Expedition', kind: 'exchange', group: 'General' },
  { type: 'Delirium', label: 'Liquid Emotions', kind: 'exchange', group: 'General' },
  { type: 'Breach', label: 'Catalysts', kind: 'exchange', group: 'General' },
  { type: 'Verisium', label: 'Verisium', kind: 'exchange', group: 'General' },
  { type: 'Forgemarks', label: 'Forgemarks & Bloodmarks', kind: 'exchange', group: 'General' },
  { type: 'UniqueWeapons', label: 'Unique Weapons', kind: 'stash', group: 'Equipment' },
  { type: 'UniqueArmours', label: 'Unique Armours', kind: 'stash', group: 'Equipment' },
  { type: 'UniqueAccessories', label: 'Unique Accessories', kind: 'stash', group: 'Equipment' },
  { type: 'UniqueFlasks', label: 'Unique Flasks', kind: 'stash', group: 'Equipment' },
  { type: 'UniqueCharms', label: 'Unique Charms', kind: 'stash', group: 'Equipment' },
  { type: 'UniqueJewels', label: 'Unique Jewels', kind: 'stash', group: 'Equipment' },
  { type: 'UniqueSanctumRelics', label: 'Unique Sanctum Relics', kind: 'stash', group: 'Equipment' },
  { type: 'UniqueTablets', label: 'Unique Tablets', kind: 'stash', group: 'Atlas' },
  { type: 'PrecursorTablets', label: 'Precursor Tablets', kind: 'stash', group: 'Atlas' }
]

export const MARKET_WORKER_URL = import.meta.env?.VITE_MARKET_WORKER_URL || 'https://breadcheck-poe2-market.paperpandastacks.workers.dev'

async function workerJson(path, fetcher = fetch) {
  const response = await fetcher(`${MARKET_WORKER_URL}${path}`, { headers: { Accept: 'application/json' }, cache: 'no-store' })
  if (!response.ok) {
    let message = `Market Worker request failed (${response.status})`
    try { const body = await response.json(); if (body?.message) message = body.message } catch {}
    throw Error(message)
  }
  const payload = await response.json()
  if (payload?.ok === false) throw Error(payload.message || payload.error || 'Market Worker request failed')
  return payload
}

export async function loadLeagues(fetcher = fetch) {
  const payload = await workerJson('/api/leagues', fetcher)
  return Array.isArray(payload.data) ? payload.data : []
}

export async function loadPoeNinjaCategory({ league, type, fetcher = fetch } = {}) {
  if (!league || !type) throw Error('A PoE2 league and market category are required')
  if (!POE2_MARKET_CATEGORIES.some(category => category.type === type)) throw Error(`Unsupported PoE Ninja category: ${type}`)
  const payload = await workerJson(`/api/market?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`, fetcher)
  if (!Array.isArray(payload.items)) throw Error(`Worker returned an invalid ${type} catalogue`)
  return payload.items.map(item => ({
    ...item,
    label: [item.name, item.variant, item.baseType && item.baseType !== item.name ? item.baseType : ''].filter(Boolean).join(' · ')
  })).sort((a, b) => a.label.localeCompare(b.label))
}

export async function loadWorkerCatalog(league, fetcher = fetch) {
  if (!league) throw Error('Select a PoE2 league first')
  const payload = await workerJson(`/api/catalog?league=${encodeURIComponent(league)}`, fetcher)
  const categories = payload.categories || {}
  const items = {}
  for (const [type, category] of Object.entries(categories)) {
    for (const item of category.items || []) {
      const key = String(item.id || item.name)
      items[key] = {
        ...item,
        category: type,
        divineValue: Number.isFinite(Number(item.primaryValue)) && Number(item.primaryValue) > 0 ? Number(item.primaryValue) : null,
        priced: Boolean(item.priced && Number(item.primaryValue) > 0)
      }
    }
  }
  const stale = Object.values(payload.meta || {}).some(meta => meta?.stale)
  const updatedAt = Object.values(payload.meta || {}).map(meta => meta?.updatedAt).filter(Boolean).sort().at(-1) || payload.generatedAt || null
  return { league, items, categories, meta: payload.meta || {}, updatedAt, stale, primaryCurrency: 'divine', divineRate: 1, source: 'cloudflare-worker' }
}

const FALLBACK = { league: 'Standard', updatedAt: null, primaryCurrency: 'divine', items: {} }
const CACHE_KEY = 'breadcheck-price-cache'
const finitePositive = value => Number.isFinite(Number(value)) && Number(value) > 0
export function isStale(updatedAt, maxHours = 26, now = Date.now()) { const time = updatedAt ? new Date(updatedAt).getTime() : NaN; return !Number.isFinite(time) || now - time > maxHours * 3600000 || time > now + 300000 }
function entryMap(source) { if (Array.isArray(source)) return Object.fromEntries(source.filter(x => x && (x.id || x.name)).map(x => [String(x.id || x.name), x])); return source && typeof source === 'object' ? source : {} }
export function normalizeSnapshot(snapshot = {}) { const overview = snapshot.overview || snapshot, rawItems = entryMap(snapshot.items || overview.items || overview.lines || snapshot.lines), items = {}; for (const [key, raw] of Object.entries(rawItems)) { const divineValue = Number(raw?.divineValue ?? raw?.primaryValue ?? raw?.value), chaosValue = Number(raw?.chaosValue); items[key] = { ...raw, id: raw?.id || key, name: raw?.name || raw?.currencyTypeName || key, divineValue: finitePositive(divineValue) ? divineValue : null, chaosValue: finitePositive(chaosValue) ? chaosValue : null, priced: finitePositive(divineValue) } } const updatedAt = snapshot.updatedAt || snapshot.fetchedAt || snapshot.timestamp || null; return { ...snapshot, league: snapshot.league || 'Unknown', primaryCurrency: snapshot.primaryCurrency || 'divine', updatedAt, items, divineRate: Number(snapshot.divineRate || 1), stale: isStale(updatedAt) } }
export function normalizePoeNinjaOverview(overview, { league = 'Unknown', type = 'Currency', updatedAt = new Date().toISOString() } = {}) { const core = overview?.core?.items || overview?.coreItems || [], names = new Map(core.map(item => [String(item.id), item.name])), lines = (overview?.lines || []).map(line => ({ ...line, name: line.name || names.get(String(line.id)) || line.detailsId || String(line.id), divineValue: line.primaryValue })); return normalizeSnapshot({ league, type, updatedAt, items: lines }) }
export async function loadSnapshot(url = './data/prices.json') { try { const response = await fetch(url); if (!response.ok) throw Error('unavailable'); const snap = normalizeSnapshot(await response.json()); localStorage.setItem(CACHE_KEY, JSON.stringify(snap)); return snap } catch { return cachedSnapshot() } }
export function cachedSnapshot() { try { return normalizeSnapshot(JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') || FALLBACK) } catch { return normalizeSnapshot(FALLBACK) } }
export async function loadPoeNinjaPrices({ league, type = 'Currency', fetcher = fetch } = {}) { if (!league) throw Error('A PoE2 league is required'); const url = `https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`, response = await fetcher(url); if (!response.ok) throw Error(`poe.ninja request failed (${response.status})`); return normalizePoeNinjaOverview(await response.json(), { league, type }) }
export function quoteItem(snapshot, key) { const item = snapshot?.items?.[key] || Object.values(snapshot?.items || {}).find(x => x.id === key || x.name === key), value = Number(item?.divineValue); if (!item || item.priced === false || !finitePositive(value) || snapshot?.stale) return { priced: false, stale: Boolean(snapshot?.stale), divineValue: null, secondaryValue: item?.secondaryValue ?? null }; return { priced: true, stale: false, divineValue: value, secondaryValue: item.secondaryValue ?? null } }
export function applyManualPriceOverride(snapshot, json) { const normalized = normalizeSnapshot(typeof json === 'string' ? JSON.parse(json) : json); return { ...normalized, manualOverride: true, stale: false } }
