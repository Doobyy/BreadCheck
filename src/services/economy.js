const FALLBACK = { league: 'Standard', updatedAt: '2026-01-01T00:00:00.000Z', divineRate: 1, items: {} }

export async function loadSnapshot(url = './data/prices.json') {
  try { const res = await fetch(url); if (!res.ok) throw new Error('Snapshot unavailable'); return normalizeSnapshot(await res.json()) }
  catch { return normalizeSnapshot(FALLBACK) }
}

export function normalizeSnapshot(snapshot) {
  const divineChaos = Number(snapshot.divineRate || snapshot.items?.['Divine Orb']?.chaosValue || 1)
  return { ...snapshot, divineRate: divineChaos, items: snapshot.items || {}, stale: isStale(snapshot.updatedAt) }
}

export function isStale(updatedAt, maxHours = 26) { return !updatedAt || Date.now() - new Date(updatedAt).getTime() > maxHours * 3600000 }

export function quoteItem(snapshot, key) {
  const item = snapshot.items?.[key]
  if (!item || !Number.isFinite(Number(item.chaosValue))) return { priced: false, chaosValue: 0, divineValue: 0 }
  const chaosValue = Number(item.chaosValue)
  return { priced: true, chaosValue, divineValue: chaosValue / Math.max(snapshot.divineRate, 0.0001) }
}
