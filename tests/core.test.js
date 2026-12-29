import assert from 'node:assert/strict'
import { nonMaxSuppression, gateCandidate, tieBreakRoman, differenceHash, hammingDistance, rankTemplateCandidates } from '../src/workers/matcher.worker.js'
import { buildRecognitionManifest, assignDetectionsToGrid, detectAxisGridLines } from '../src/services/scanner.js'
import { normalizePoeNinjaOverview, quoteItem, normalizeSnapshot, applyManualPriceOverride, loadPoeNinjaCategory, normalizeMarketEntries, POE2_MARKET_CATEGORIES } from '../src/services/economy.js'
assert.equal(nonMaxSuppression([{x:0,y:0,w:10,h:10,score:.9},{x:1,y:1,w:10,h:10,score:.8}]).length,1)
assert.equal(gateCandidate(.96,.90,.05,.82).accepted,true)
assert.equal(gateCandidate(.96,.94,.05,.82).accepted,false)
assert.equal(gateCandidate(.90,.80,.05,.93).accepted,false)
assert.equal(tieBreakRoman([{score:.99,romanNumeralGroup:'tier'},{score:.98,romanNumeralGroup:'tier'}],.05,.82).needsReview,true)
const pixels={width:3,height:2,data:new Uint8ClampedArray([255,0,0,255,0,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255,0,0,0,255])}
assert.equal(hammingDistance(differenceHash(pixels),differenceHash(pixels)),0)
const ranked = rankTemplateCandidates([
  { item: { itemId: 'a', name: 'A' }, vector: [1, 0] },
  { item: { itemId: 'a', name: 'A second sample' }, vector: [.99, .01] },
  { item: { itemId: 'b', name: 'B' }, vector: [0, 1] }
], [1, 0])
assert.equal(ranked.length, 2)
assert.equal(ranked[0].item.itemId, 'a')
assert.equal(buildRecognitionManifest([{ id: 'a', name: 'A' }], [{ id: 's', itemId: 'a', recognitionImage: 'data:image/png;base64,AA==' }]).length, 1)
const syntheticProfile = new Float32Array(250)
for (let i = 0; i < 13; i++) syntheticProfile[20 + i * 15] = 20
const detectedLines = detectAxisGridLines(syntheticProfile, 13, 15, 15)
assert.equal(detectedLines.lines.length, 13)
assert.equal(detectedLines.lines[0], 20)
const mockImage = { width: 120, height: 50, data: new Uint8ClampedArray(120 * 50 * 4) }
const testCells = Array.from({ length: 60 }, (_, index) => ({ row: Math.floor(index / 12), col: index % 12, x: (index % 12) * 10, y: Math.floor(index / 12) * 10, w: 10, h: 10 }))
const gridSlots = assignDetectionsToGrid(mockImage, [{ itemId: 'a', cellIndex: 0, score: .9, status: 'accepted', name: 'A' }], { cells: testCells })
assert.equal(gridSlots.length, 1) // recognized cells remain visible even if occupancy heuristics are inconclusive
assert.equal(gridSlots[0].itemId, 'a')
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
  core: { items: [
    { id: 'greater-exalted-orb', name: 'Greater Exalted Orb', icon: 'greater.png' },
    { id: 'orb-of-augmentation', name: 'Orb of Augmentation', icon: 'augmentation.png' }
  ] },
  lines: [{ id: 'greater-exalted-orb', primaryValue: 0.1 }]
})
assert.equal(parsedMarketEntries.find(item => item.name === 'Greater Exalted Orb').label, 'Greater Exalted Orb')
assert.equal(parsedMarketEntries.find(item => item.name === 'Orb of Augmentation').priced, false)
assert.equal(parsedMarketEntries.find(item => item.name === 'Orb of Augmentation').icon, 'augmentation.png')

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
