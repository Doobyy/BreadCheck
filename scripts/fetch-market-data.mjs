import { mkdir, writeFile } from 'node:fs/promises'
import { POE2_MARKET_CATEGORIES, normalizeMarketEntries } from '../src/services/economy.js'

const league = process.env.POE2_MARKET_LEAGUE || 'Standard'
const base = 'https://poe.ninja/poe2/api/economy'
const results = {}
const failures = []

for (const category of POE2_MARKET_CATEGORIES) {
  const endpoint = category.kind === 'exchange'
    ? 'exchange/current/overview'
    : 'stash/current/item/overview'
  const url = `${base}/${endpoint}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(category.type)}`
  try {
    const response = await fetch(url, { headers: { 'User-Agent': 'BreadCheck/1.0 (PoE2 stash valuation)' } })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const payload = await response.json()
    results[category.type] = normalizeMarketEntries(payload)
    console.log(`${category.type}: ${results[category.type].length} entries`)
  } catch (error) {
    failures.push(`${category.type}: ${error.message}`)
    results[category.type] = []
    console.warn(`Unable to refresh ${category.type}: ${error.message}`)
  }
  await new Promise(resolve => setTimeout(resolve, 250))
}

const successful = Object.values(results).filter(items => items.length > 0).length
if (!successful) throw new Error(`No PoE Ninja market categories could be loaded. ${failures.join('; ')}`)

const output = {
  generatedAt: new Date().toISOString(),
  league,
  leagues: { [league]: results },
  failedCategories: failures
}
await mkdir('public', { recursive: true })
await writeFile('public/market-data.json', JSON.stringify(output))
console.log(`Wrote public/market-data.json for ${league}: ${successful}/${POE2_MARKET_CATEGORIES.length} categories loaded.`)
