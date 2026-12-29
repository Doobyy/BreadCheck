export const POE2_MARKET_CATEGORIES = [
  { type: 'Currency', label: 'Currency', kind: 'exchange' },
  { type: 'Fragments', label: 'Fragments', kind: 'exchange' },
  { type: 'Abyss', label: 'Abyssal Bones', kind: 'exchange' },
  { type: 'UncutGems', label: 'Uncut Gems', kind: 'exchange' },
  { type: 'LineageSupportGems', label: 'Lineage Gems', kind: 'exchange' },
  { type: 'Essences', label: 'Essences', kind: 'exchange' },
  { type: 'SoulCores', label: 'Soul Cores', kind: 'exchange' },
  { type: 'Idols', label: 'Idols', kind: 'exchange' },
  { type: 'Runes', label: 'Runes', kind: 'exchange' },
  { type: 'Ritual', label: 'Omens', kind: 'exchange' },
  { type: 'Expedition', label: 'Expedition', kind: 'exchange' },
  { type: 'Delirium', label: 'Liquid Emotions', kind: 'exchange' },
  { type: 'Breach', label: 'Catalysts', kind: 'exchange' },
  { type: 'Verisium', label: 'Verisium', kind: 'exchange' },
  { type: 'Forgemarks', label: 'Forgemarks & Bloodmarks', kind: 'exchange' },
  { type: 'UniqueWeapons', label: 'Unique Weapons', kind: 'stash' },
  { type: 'UniqueArmours', label: 'Unique Armours', kind: 'stash' },
  { type: 'UniqueAccessories', label: 'Unique Accessories', kind: 'stash' },
  { type: 'UniqueFlasks', label: 'Unique Flasks', kind: 'stash' },
  { type: 'UniqueCharms', label: 'Unique Charms', kind: 'stash' },
  { type: 'UniqueJewels', label: 'Unique Jewels', kind: 'stash' },
  { type: 'UniqueSanctumRelics', label: 'Unique Relics', kind: 'stash' },
  { type: 'UniqueTablets', label: 'Unique Tablets', kind: 'stash' },
  { type: 'PrecursorTablets', label: 'Precursor Tablets', kind: 'stash' }
]

const MARKET_CACHE_HOURS = 1

// The exchange feed is a price feed, not a complete recognition catalogue.
// Keep common PoE2 currency bases selectable even when no quote is published.
const CURRENCY_CATALOG = [
  'Scroll of Wisdom', 'Orb of Transmutation', 'Orb of Augmentation',
  'Regal Orb', 'Orb of Alchemy', 'Exalted Orb', 'Chaos Orb', 'Vaal Orb',
  'Divine Orb', 'Orb of Chance', 'Orb of Annulment', "Arcanist's Etcher",
  "Armourer's Scrap", "Blacksmith's Whetstone", "Artificer's Orb",
  "Gemcutter's Prism", "Glassblower's Bauble", "Lesser Jeweller's Orb",
  "Greater Jeweller's Orb", "Perfect Jeweller's Orb",
  'Greater Orb of Transmutation', 'Perfect Orb of Transmutation',
  'Greater Orb of Augmentation', 'Perfect Orb of Augmentation',
  'Greater Regal Orb', 'Perfect Regal Orb', 'Greater Exalted Orb',
  'Perfect Exalted Orb', 'Greater Chaos Orb', 'Perfect Chaos Orb',
  'Transmutation Shard', 'Regal Shard', 'Chance Shard', "Artificer's Shard",
  'Exalted Shard', 'Chaos Shard', 'Mirror Shard', 'Fracturing Orb',
  "Hinekora's Lock", 'Mirror of Kalandra'
].map(name => ({
  id: `catalog:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  name, variant: '', baseType: name, detailsId: '', category: 'Currency',
  primaryValue: null, listingCount: null, label: name, catalogOnly: true
}))

function completeMarketCatalogue(items, type) {
  if (type !== 'Currency') return items
  const byName = new Map(items.map(item => [item.name.toLowerCase(), item]))
  for (const item of CURRENCY_CATALOG) {
    if (!byName.has(item.name.toLowerCase())) byName.set(item.name.toLowerCase(), item)
  }
  return [...byName.values()].sort((a, b) => a.label.localeCompare(b.label))
}

const MARKET_DATA_URL = `${import.meta.env?.BASE_URL || '/'}market-data.json`

export function normalizeMarketEntries(payload = {}) {
  const coreItems = Array.isArray(payload?.core?.items) ? payload.core.items : []
  const coreNames = new Map(coreItems.map(item => [String(item.id), item.name]))
  return (Array.isArray(payload?.lines) ? payload.lines : []).map(line => {
    const name = line.name || coreNames.get(String(line.id)) || line.baseType || line.detailsId || String(line.id ?? '')
    const id = String(line.itemId ?? line.id ?? line.detailsId ?? name)
    return {
      id,
      name,
      variant: line.variant || '',
      baseType: line.baseType || '',
      detailsId: line.detailsId || '',
      category: line.category || '',
      icon: line.icon || '',
      primaryValue: Number(line.primaryValue ?? line.divineValue ?? 0) || null,
      listingCount: line.listingCount ?? null,
      label: [name, line.variant, line.baseType && line.baseType !== name ? line.baseType : ''].filter(Boolean).join(' · ')
    }
  }).filter(item => item.name).sort((a, b) => a.label.localeCompare(b.label))
}

export async function loadPoeNinjaCategory({ league, type, fetcher = fetch, force = false } = {}) {
  if (!league || !type) throw Error('A PoE2 league and market category are required')
  if (!POE2_MARKET_CATEGORIES.some(category => category.type === type)) throw Error(`Unsupported PoE Ninja category: ${type}`)
  const cacheKey = `breadcheck-ninja-market:${league}:${type}`
  if (!force) {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null')
      if (cached?.updatedAt && Date.now() - new Date(cached.updatedAt).getTime() < MARKET_CACHE_HOURS * 3600000 && Array.isArray(cached.items)) return completeMarketCatalogue(cached.items, type)
    } catch {}
  }

  // GitHub Pages is static hosting: read the hourly server-fetched catalogue from the same origin.
  const response = await fetcher(MARKET_DATA_URL, { cache: 'no-cache' })
  if (!response.ok) throw Error(`Market catalogue unavailable (${response.status}). Reload BreadCheck or try again shortly.`)
  const catalogue = await response.json()
  const items = catalogue?.leagues?.[league]?.[type]
  if (!Array.isArray(items)) {
    const available = Object.keys(catalogue?.leagues || {})
    throw Error(available.length
      ? `No ${type} catalogue found for ${league}. Available league: ${available.join(', ')}.`
      : 'The market catalogue is empty. The scheduled market-data refresh may have failed.')
  }
  if (items.length === 0) throw Error(`No current market entries were returned for ${type} in ${league}. Try another category later.`)
  try { localStorage.setItem(cacheKey, JSON.stringify({ updatedAt: catalogue.generatedAt || new Date().toISOString(), items })) } catch {}
  return items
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
export async function loadLeagues(fetcher = fetch) { const response = await fetcher('https://poe.ninja/poe2/api/economy/leagues'); if (!response.ok) throw Error(`League request failed (${response.status})`); const data = await response.json(); return Array.isArray(data) ? data : (data.leagues || data) }
export function quoteItem(snapshot, key) { const item = snapshot?.items?.[key] || Object.values(snapshot?.items || {}).find(x => x.id === key || x.name === key), value = Number(item?.divineValue); if (!item || item.priced === false || !finitePositive(value) || snapshot?.stale) return { priced: false, stale: Boolean(snapshot?.stale), divineValue: null, secondaryValue: item?.secondaryValue ?? null }; return { priced: true, stale: false, divineValue: value, secondaryValue: item.secondaryValue ?? null } }
export function applyManualPriceOverride(snapshot, json) { const normalized = normalizeSnapshot(typeof json === 'string' ? JSON.parse(json) : json); return { ...normalized, manualOverride: true, stale: false } }
