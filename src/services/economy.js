const FALLBACK = { league: 'Standard', updatedAt: null, primaryCurrency: 'divine', items: {} }
const DEFAULT_STALE_HOURS = 26

const finitePositive = value => Number.isFinite(Number(value)) && Number(value) > 0
const stamp = value => value ? new Date(value).toISOString() : null

export function isStale(updatedAt, maxHours = DEFAULT_STALE_HOURS, now = Date.now()) {
  const time = updatedAt ? new Date(updatedAt).getTime() : NaN
  return !Number.isFinite(time) || now - time > maxHours * 3600000 || time > now + 5 * 60000
}

function entryMap(source) {
  if (Array.isArray(source)) return Object.fromEntries(source.filter(x => x && (x.id || x.name)).map(x => [String(x.id || x.name), x]))
  return source && typeof source === 'object' ? source : {}
}

/** Normalize poe.ninja PoE2 exchange overview rows. primaryValue is already in
 * the league's primary reference currency; for PoE2 this is normally Divine. */
export function normalizeSnapshot(snapshot = {}) {
  const overview = snapshot.overview || snapshot
  const primaryCurrency = String(snapshot.primaryCurrency || overview.primaryCurrency || 'divine').toLowerCase()
  const rawItems = entryMap(snapshot.items || overview.items || overview.lines || snapshot.lines)
  const items = {}
  for (const [key, raw] of Object.entries(rawItems)) {
    const primary = Number(raw?.primaryValue ?? raw?.divineValue ?? raw?.value)
    const secondary = Number(raw?.secondaryValue)
    const legacyChaos = Number(raw?.chaosValue)
    const divineValue = finitePositive(primary) ? primary
      : primaryCurrency === 'divine' && finitePositive(raw?.value) ? Number(raw.value)
      : finitePositive(raw?.divineValue) ? Number(raw.divineValue) : NaN
    items[key] = {
      ...raw,
      id: raw?.id || key,
      name: raw?.name || raw?.currencyTypeName || key,
      divineValue: Number.isFinite(divineValue) ? divineValue : null,
      secondaryValue: Number.isFinite(secondary) ? secondary : null,
      chaosValue: finitePositive(legacyChaos) ? legacyChaos : null,
      priced: Number.isFinite(divineValue) && divineValue > 0
    }
  }
  const updatedAt = snapshot.updatedAt || snapshot.fetchedAt || snapshot.timestamp || null
  return { ...snapshot, league: snapshot.league || 'Unknown', primaryCurrency, updatedAt: stamp(updatedAt), items, stale: isStale(updatedAt) }
}

export function normalizePoeNinjaOverview(overview, { league = 'Unknown', type = 'Currency', updatedAt = new Date().toISOString() } = {}) {
  const core = overview?.core?.items || overview?.coreItems || []
  const names = new Map(core.map(item => [String(item.id), item.name]))
  const rows = (overview?.lines || []).map(line => ({
    ...line,
    name: line.name || names.get(String(line.id)) || line.detailsId || String(line.id),
    primaryValue: line.primaryValue,
    secondaryValue: line.secondaryValue
  }))
  return normalizeSnapshot({ league, type, updatedAt, primaryCurrency: 'divine', items: rows })
}

export async function loadSnapshot(url = './data/prices.json') {
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Snapshot unavailable (${response.status})`)
    return normalizeSnapshot(await response.json())
  } catch {
    return normalizeSnapshot(FALLBACK)
  }
}

export async function loadPoeNinjaPrices({ league, type = 'Currency', fetcher = fetch } = {}) {
  if (!league) throw new Error('A PoE2 league is required')
  const url = `https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`
  const response = await fetcher(url)
  if (!response.ok) throw new Error(`poe.ninja request failed (${response.status})`)
  return normalizePoeNinjaOverview(await response.json(), { league, type })
}

export async function loadLeagues(fetcher = fetch) {
  const response = await fetcher('https://poe.ninja/poe2/api/economy/leagues')
  if (!response.ok) throw new Error(`League request failed (${response.status})`)
  const data = await response.json()
  return Array.isArray(data) ? data : (data.leagues || data)
}

export function quoteItem(snapshot, key) {
  const item = snapshot?.items?.[key] || Object.values(snapshot?.items || {}).find(x => x.id === key || x.name === key)
  const value = Number(item?.divineValue)
  if (!item || item.priced === false || !finitePositive(value) || snapshot?.stale) {
    return { priced: false, stale: Boolean(snapshot?.stale), divineValue: null, secondaryValue: item?.secondaryValue ?? null }
  }
  return { priced: true, stale: false, divineValue: value, secondaryValue: item.secondaryValue ?? null }
}

export function applyManualPriceOverride(snapshot, json) {
  const override = typeof json === 'string' ? JSON.parse(json) : json
  const normalized = normalizeSnapshot(override)
  return { ...normalized, manualOverride: true, stale: false }
}
