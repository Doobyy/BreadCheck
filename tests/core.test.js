import assert from 'node:assert/strict'
import { nonMaxSuppression, gateCandidate, tieBreakRoman, differenceHash, hammingDistance } from '../src/workers/matcher.worker.js'
import { normalizePoeNinjaOverview, quoteItem, normalizeSnapshot, applyManualPriceOverride, loadPoeNinjaCategory, normalizeMarketEntries, POE2_MARKET_CATEGORIES } from '../src/services/economy.js'
assert.equal(nonMaxSuppression([{x:0,y:0,w:10,h:10,score:.9},{x:1,y:1,w:10,h:10,score:.8}]).length,1)
assert.equal(gateCandidate(.96,.90,.05,.82).accepted,true)
assert.equal(gateCandidate(.96,.94,.05,.82).accepted,false)
assert.equal(gateCandidate(.90,.80,.05,.93).accepted,false)
assert.equal(tieBreakRoman([{score:.99,romanNumeralGroup:'tier'},{score:.98,romanNumeralGroup:'tier'}],.05,.82).needsReview,true)
const pixels={width:3,height:2,data:new Uint8ClampedArray([255,0,0,255,0,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255,0,0,0,255])}
assert.equal(hammingDistance(differenceHash(pixels),differenceHash(pixels)),0)
const snap=normalizePoeNinjaOverview({core:{items:[{id:1,name:'Divine Orb'}]},lines:[{id:1,primaryValue:1,secondaryValue:180},{id:2,primaryValue:0.02}]},{league:'Test'})
assert.equal(quoteItem(snap,'1').divineValue,1)
assert.equal(quoteItem(snap,'2').divineValue,.02)
const old=normalizeSnapshot({updatedAt:'2020-01-01T00:00:00.000Z',items:{x:{primaryValue:1}}})
assert.equal(quoteItem(old,'x').priced,false)
const manual=applyManualPriceOverride(snap,{league:'Manual',updatedAt:new Date().toISOString(),items:{x:{primaryValue:2}}})
assert.equal(manual.manualOverride,true)
assert.equal(quoteItem(manual,'x').divineValue,2)

assert.equal(POE2_MARKET_CATEGORIES.some(x => x.type === 'Currency' && x.kind === 'exchange'), true)
assert.equal(POE2_MARKET_CATEGORIES.some(x => x.type === 'UniqueWeapons' && x.kind === 'stash'), true)
const parsedMarketEntries = normalizeMarketEntries({
  core: { items: [{ id: 'greater-exalted-orb', name: 'Greater Exalted Orb' }] },
  lines: [{ id: 'greater-exalted-orb', primaryValue: 0.1 }]
})
assert.equal(parsedMarketEntries[0].name, 'Greater Exalted Orb')
assert.equal(parsedMarketEntries[0].label, 'Greater Exalted Orb')

const marketEntries = await loadPoeNinjaCategory({
  league: 'Test League',
  type: 'Currency',
  fetcher: async url => {
    assert.match(url, /market-data\.json/)
    return { ok: true, json: async () => ({
      generatedAt: new Date().toISOString(),
      leagues: { 'Test League': { Currency: parsedMarketEntries } }
    }) }
  }
})
assert.equal(marketEntries[0].name, 'Greater Exalted Orb')
assert.equal(marketEntries[0].id, 'greater-exalted-orb')

console.log('core tests passed')
