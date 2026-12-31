import assert from 'node:assert/strict'
import { nonMaxSuppression, gateCandidate, tieBreakRoman, differenceHash, hammingDistance, rankTemplateCandidates, describeIcon, classifyRomanTier, getTemplatePatchRect, trimTabletRecognitionPixels } from '../src/workers/matcher.worker.js'
import { buildRecognitionManifest, assignDetectionsToGrid, detectAxisGridLines, detectStashGrid } from '../src/services/scanner.js'
import { fingerprintDistance, detectStandardStashContainers, getRecognitionCropRect, aspectFitRect, getFootprintCells, getFootprintBounds, resolveExistingLibraryMatch, isTabletLibraryCategory } from '../src/services/libraryBuilder.js'
import { normalizePoeNinjaOverview, quoteItem, normalizeSnapshot, applyManualPriceOverride, loadPoeNinjaCategory, POE2_MARKET_CATEGORIES } from '../src/services/economy.js'
import { MARKET_CATEGORIES, STASH_ITEM_CATEGORIES } from '../workers/poe2-market/worker.js'
assert.equal(nonMaxSuppression([{x:0,y:0,w:10,h:10,score:.9},{x:1,y:1,w:10,h:10,score:.8}]).length,1)
assert.equal(gateCandidate(.96,.90,.05,.82).accepted,true)
assert.equal(gateCandidate(.96,.94,.05,.82).accepted,false)
assert.equal(gateCandidate(.90,.80,.05,.93).accepted,false)
assert.equal(gateCandidate(.89,.70,.12,.90).accepted,false)
assert.equal(gateCandidate(.95,.82,.12,.90).accepted,true)
assert.equal(tieBreakRoman([{score:.99,romanNumeralGroup:'tier'},{score:.98,romanNumeralGroup:'tier'}],.05,.82).needsReview,true)
const pixels={width:3,height:2,data:new Uint8ClampedArray([255,0,0,255,0,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255,0,0,0,255])}
assert.equal(hammingDistance(differenceHash(pixels),differenceHash(pixels)),0)
assert.equal(fingerprintDistance('101010', '101000'), 1)
assert.equal(fingerprintDistance('101010', '000101'), 5)
const sameIdentitySamples = [
  { record: { id: 'sample-a', classification: 'linked', identity: { itemId: 'divine', name: 'Divine Orb' } }, distance: 6 },
  { record: { id: 'sample-b', classification: 'linked', identity: { itemId: 'divine', name: 'Divine Orb' } }, distance: 7 },
  { record: { id: 'sample-c', classification: 'linked', identity: { itemId: 'exalted', name: 'Exalted Orb' } }, distance: 12 }
]
assert.equal(resolveExistingLibraryMatch(sameIdentitySamples).confidentMatch.distance, 6, 'distance 6 should auto-link when the next distinct identity is clearly farther away')
const ambiguousIdentitySamples = [
  { record: { id: 'sample-a', classification: 'linked', identity: { itemId: 'divine' } }, distance: 6 },
  { record: { id: 'sample-b', classification: 'linked', identity: { itemId: 'exalted' } }, distance: 7 }
]
assert.equal(resolveExistingLibraryMatch(ambiguousIdentitySamples).confidentMatch, null, 'near-tied identities must remain suggestions')
assert.equal(resolveExistingLibraryMatch(ambiguousIdentitySamples).suggestedMatch.distance, 6)

const makeCalibratedStash = () => {
  const width = 527, height = 220, data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) { data[i] = 18; data[i + 1] = 18; data[i + 2] = 18; data[i + 3] = 255 }
  return { width, height, data }
}
const paintCell = (image, col, valueAt) => {
  for (let y = 5; y < 38; y++) for (let x = 5; x < 38; x++) {
    const value = valueAt(x, y), i = (y * image.width + col * 44 + x) * 4
    image.data[i] = value; image.data[i + 1] = value; image.data[i + 2] = value
  }
}
const separateItems = makeCalibratedStash()
paintCell(separateItems, 0, x => 40 + x * 5)
paintCell(separateItems, 1, x => 40 + x * 5)
const separateDetections = detectStandardStashContainers(separateItems).containers
assert.equal(separateDetections.length, 2, 'visually identical adjacent icons must remain two independent atomic crops')
assert.ok(separateDetections.every(item => item.footprint.cols === 1 && item.footprint.rows === 1))
assert.ok(separateDetections.every(item => item.mergeEvidence === 'atomic-cell'))
assert.ok(separateDetections.every(item => item.footprintStatus === 'unresolved'))
const threeAdjacentItems = makeCalibratedStash()
paintCell(threeAdjacentItems, 0, x => 40 + x * 5)
paintCell(threeAdjacentItems, 1, x => 210 - x * 4)
paintCell(threeAdjacentItems, 2, x => 55 + x * 3)
const threeAdjacentDetections = detectStandardStashContainers(threeAdjacentItems).containers
assert.equal(threeAdjacentDetections.length, 3, 'three adjacent items must never be auto-unioned into a 3x1 crop')
assert.ok(threeAdjacentDetections.every(item => item.footprint.cols === 1 && item.footprint.rows === 1))
const redGlowItems = makeCalibratedStash()
paintCell(redGlowItems, 0, x => 40 + x * 5)
paintCell(redGlowItems, 1, x => 40 + x * 5)
for (let y = 0; y < 43; y++) {
  const i = (y * redGlowItems.width + 43) * 4
  redGlowItems.data[i] = 255; redGlowItems.data[i + 1] = 25; redGlowItems.data[i + 2] = 20
}
const redGlowDetections = detectStandardStashContainers(redGlowItems).containers
assert.equal(redGlowDetections.length, 2, 'a red UI glow over a grid seam must not change atomic cell extraction')
const spanningItem = makeCalibratedStash()
for (let y = 10; y < 33; y++) for (let globalX = 5; globalX < 82; globalX++) {
  const value = 40 + globalX * 1.5, i = (y * spanningItem.width + globalX) * 4
  spanningItem.data[i] = value; spanningItem.data[i + 1] = value; spanningItem.data[i + 2] = value
}
const spanningDetections = detectStandardStashContainers(spanningItem).containers
assert.equal(spanningDetections.length, 2, 'multi-cell artwork remains atomic until a footprint is explicitly confirmed')
assert.ok(spanningDetections.every(item => item.footprint.cols === 1 && item.footprint.rows === 1))
const spanningBoots = makeCalibratedStash()
for (let y = 5; y < 82; y++) for (let x = 5; x < 82; x++) {
  const value = 45 + ((x * 3 + y * 2) % 150), i = (y * spanningBoots.width + x) * 4
  spanningBoots.data[i] = value; spanningBoots.data[i + 1] = value; spanningBoots.data[i + 2] = value
}
const bootsDetections = detectStandardStashContainers(spanningBoots).containers
assert.equal(bootsDetections.length, 4, 'a 2x2 boots graphic is preserved as four atomic source cells, not falsely split into final item identities')
assert.ok(bootsDetections.every(item => item.footprintStatus === 'unresolved'))
assert.equal(getFootprintCells(0, 0, 2, 2).length, 4)
assert.deepEqual(getFootprintCells(4, 11, 2, 1), [])
assert.deepEqual(getFootprintCells(4, 0, 1, 2), [])
const bootsBounds = getFootprintBounds({ row: 0, col: 0, x: 0, y: 0, w: 43, h: 43 }, 2, 2)
assert.deepEqual({ w: bootsBounds.w, h: bootsBounds.h, count: bootsBounds.sourceCells.length }, { w: 87, h: 87, count: 4 })
assert.equal(getFootprintBounds({ row: 0, col: 11 }, 2, 1), null)
assert.equal(isTabletLibraryCategory('UniqueTablets'), true, 'PoE Ninja UniqueTablets must use the tablet-specific crop')
assert.equal(isTabletLibraryCategory('PrecursorTablets'), true, 'PoE Ninja PrecursorTablets must use the tablet-specific crop')
assert.equal(isTabletLibraryCategory('UniqueArmours'), false, 'non-tablet Ninja categories must keep the standard crop')
const standardCropRect = getRecognitionCropRect({ x: 0, y: 0, w: 43, h: 43 })
const tabletCropRect = getRecognitionCropRect({ x: 0, y: 0, w: 43, h: 43 }, { rightInset: 17 })
assert.deepEqual({ w: standardCropRect.w, h: standardCropRect.h }, { w: 37, h: 26 })
assert.deepEqual({ w: tabletCropRect.w, h: tabletCropRect.h }, { w: 23, h: 26 })
const tabletFit = aspectFitRect(tabletCropRect.w, tabletCropRect.h, 9, 8)
assert.ok(Math.abs(tabletFit.w / tabletFit.h - 23 / 26) < 1e-9, 'tablet fingerprints must preserve the cropped aspect ratio')

const legacyTabletPixels = { width: 37, height: 26, data: new Uint8ClampedArray(37 * 26 * 4) }
legacyTabletPixels.data[0] = 123
const trimmedLegacyTablet = trimTabletRecognitionPixels(legacyTabletPixels)
assert.deepEqual({ width: trimmedLegacyTablet.width, height: trimmedLegacyTablet.height }, { width: 23, height: 26 }, 'legacy standard-width tablet crops are right-trimmed for recognition')
assert.equal(trimmedLegacyTablet.data[0], 123, 'tablet crop keeps the original top-left anchor')
const alreadyTrimmedTablet = { width: 23, height: 26, data: new Uint8ClampedArray(23 * 26 * 4) }
assert.equal(trimTabletRecognitionPixels(alreadyTrimmedTablet), alreadyTrimmedTablet, 'already-trimmed tablet crops are not trimmed twice')
const tabletCell = { x: 100, y: 200, w: 43, h: 43 }
assert.deepEqual(getTemplatePatchRect(tabletCell, 23, 26, 'curated-library'), { x: 103, y: 214, w: 23, h: 26 },
  'right-trimmed Tablet crops must retain the Library Builder top-left crop anchor')
assert.deepEqual(getTemplatePatchRect(tabletCell, 37, 26, 'curated-library'), { x: 103, y: 214, w: 37, h: 26 },
  'standard curated crops must use the same fixed crop origin')
assert.deepEqual(getTemplatePatchRect(tabletCell, 23, 26, 'user-sample'), { x: 110, y: 208, w: 23, h: 26 },
  'manually supplied samples remain center-aligned')

const ranked = rankTemplateCandidates([
  { item: { itemId: 'a', name: 'A' }, vector: [1, 0] },
  { item: { itemId: 'a', name: 'A second sample' }, vector: [.99, .01] },
  { item: { itemId: 'b', name: 'B' }, vector: [0, 1] }
], [1, 0])
assert.equal(ranked.length, 2)
assert.equal(ranked[0].item.itemId, 'a')
const duplicateLabels = rankTemplateCandidates([
  { item: { itemId: 'divine-a', name: 'Divine Orb', tier: 1 }, vector: [1, 0] },
  { item: { itemId: 'divine-b', name: 'Divine Orb', tier: 1 }, vector: [.99, .01] },
  { item: { itemId: 'greater-divine', name: 'Divine Orb', variant: 'Greater', tier: 2 }, vector: [.98, .02] },
  { item: { itemId: 'gem-1', name: 'Uncut Support Gem Level 1' }, vector: [.97, .03] },
  { item: { itemId: 'gem-5', name: 'Uncut Support Gem Level 5' }, vector: [.96, .04] }
], [1, 0])
assert.equal(duplicateLabels.length, 4, 'duplicate library records collapse, but distinct tiers and gem levels remain')
assert.equal(duplicateLabels[0].item.itemId, 'divine-a')
const manifest = buildRecognitionManifest([{ id: 'a', name: 'A', ninjaIcon: 'https://assets.poe.ninja/item.webp', variant: 'Greater', marketLink: { type: 'Currency' } }], [{ id: 's', itemId: 'a', recognitionImage: 'data:image/png;base64,AA==' }])
assert.equal(manifest.length, 2)
assert.equal(manifest[0].sourceType, 'user-sample')
assert.equal(manifest[1].sourceType, 'poe.ninja-cdn')
assert.equal(manifest[1].tier, 2)
assert.equal(manifest[1].requiresVariantReview, undefined)
const curatedTabletManifest = buildRecognitionManifest([], [], [{
  id: 'freedom-library-record',
  classification: 'ninja',
  footprintStatus: 'confirmed',
  crop: 'data:image/png;base64,AA==',
  footprint: { cols: 1, rows: 1 },
  identity: { type: 'ninja', category: 'UniqueTablets', itemId: '406', name: 'Freedom of Faith', variant: '', baseType: 'Ritual Tablet' }
}])
assert.equal(curatedTabletManifest.length, 1, 'stash-category Ninja identities must enter the scanner without an exchange catalogue item')
assert.equal(curatedTabletManifest[0].name, 'Freedom of Faith')
assert.equal(curatedTabletManifest[0].itemId, 'curated:406', 'curated scanner ID must match App synthetic identity ID')
assert.equal(curatedTabletManifest[0].sourceType, 'curated-library')
assert.equal(curatedTabletManifest[0].tabletCrop, true, 'Ninja stash tablet templates receive tablet-specific right-edge normalization')

const syntheticProfile = new Float32Array(250)
for (let i = 0; i < 13; i++) syntheticProfile[20 + i * 15] = 20
const detectedLines = detectAxisGridLines(syntheticProfile, 13, 15, 15)
assert.equal(detectedLines.lines.length, 13)

assert.equal(detectedLines.lines[0], 20)
const syntheticStash = { width: 620, height: 320, data: new Uint8ClampedArray(620 * 320 * 4) }
for (let i = 0; i < syntheticStash.data.length; i += 4) { syntheticStash.data[i] = 20; syntheticStash.data[i + 1] = 20; syntheticStash.data[i + 2] = 20; syntheticStash.data[i + 3] = 255 }
for (let x = 50; x <= 566; x += 43) for (let y = 50; y <= 265; y++) for (let dx = 0; dx < 2; dx++) { const p = (y * 620 + x + dx) * 4; syntheticStash.data[p] = 230; syntheticStash.data[p + 1] = 230; syntheticStash.data[p + 2] = 230 }
for (let y = 50; y <= 265; y += 43) for (let x = 50; x <= 566; x++) for (let dy = 0; dy < 2; dy++) { const p = ((y + dy) * 620 + x) * 4; syntheticStash.data[p] = 230; syntheticStash.data[p + 1] = 230; syntheticStash.data[p + 2] = 230 }
const fullScreenshotGrid = detectStashGrid(syntheticStash, { minPitch: 40, maxPitch: 46 })
assert.equal(fullScreenshotGrid.cells.length, 60)
assert.equal(Math.round(fullScreenshotGrid.cells[0].w), 43)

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
assert.equal(POE2_MARKET_CATEGORIES.some(x => x.type === 'UniqueTablets' && x.kind === 'stash' && x.group === 'Atlas'), true)
assert.equal(POE2_MARKET_CATEGORIES.some(x => x.type === 'PrecursorTablets' && x.kind === 'stash' && x.group === 'Atlas'), true)
assert.equal(POE2_MARKET_CATEGORIES.filter(x => x.group === 'Equipment').length, 7)
assert.deepEqual(STASH_ITEM_CATEGORIES, ['UniqueWeapons','UniqueArmours','UniqueAccessories','UniqueFlasks','UniqueCharms','UniqueJewels','UniqueSanctumRelics','UniqueTablets','PrecursorTablets'])
assert.ok(MARKET_CATEGORIES.includes('Currency'))
assert.ok(!MARKET_CATEGORIES.includes('UniqueWeapons'))
assert.equal(POE2_MARKET_CATEGORIES.some(x => x.type === 'UniqueWeapons'), false)
const parsedMarketEntries = [
  { id: 'greater-exalted-orb', name: 'Greater Exalted Orb', baseType: 'Exalted Orb', primaryValue: 0.1, priced: true },
  { id: 'orb-of-augmentation', name: 'Orb of Augmentation', baseType: 'Orb of Augmentation', primaryValue: null, priced: false }
]

const marketEntries = await loadPoeNinjaCategory({
  league: 'Test League',
  type: 'Currency',
  fetcher: async url => {
    assert.match(url, /\/api\/market\?league=Test%20League&type=Currency$/)
    return { ok: true, json: async () => ({ ok: true, items: parsedMarketEntries }) }
  }
})
assert.equal(marketEntries[0].name, 'Greater Exalted Orb')
assert.equal(marketEntries[0].id, 'greater-exalted-orb')


const iconData = (w,h,mutate=false) => {
  const data = new Uint8ClampedArray(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4, face=((x-w/2)**2+(y-h/2)**2)<(Math.min(w,h)*.34)**2
    const ridge=((x+y)%13)<4
    const value=face?(ridge?225:105):24
    data[i]=value;data[i+1]=value;data[i+2]=value;data[i+3]=255
  }
  if(mutate){
    // Alter only the two masked overlay corners.
    for(let y=0;y<h*.25;y++)for(let x=0;x<w*.25;x++){const i=(y*w+x)*4;data[i]=255;data[i+1]=0;data[i+2]=0}
    for(let y=h*.75;y<h;y++)for(let x=w*.75;x<w;x++){const i=(y*w+x)*4;data[i]=0;data[i+1]=255;data[i+2]=0}
  }
  return {width:w,height:h,data}
}
const colourPattern = (swap=false) => {
  const width=64,height=64,data=new Uint8ClampedArray(width*height*4)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const value=40+Math.round(170*((x*3+y*5)%64)/63),i=(y*width+x)*4
    data[i]=swap?value*.45:value
    data[i+1]=value
    data[i+2]=swap?value:value*.45
    data[i+3]=255
  }
  return {width,height,data}
}
const colourA=describeIcon(colourPattern(false)),colourB=describeIcon(colourPattern(true))
const colourSimilarity=colourA.reduce((sum,value,index)=>sum+value*colourB[index],0)
assert.ok(colourSimilarity<.99, 'the hybrid descriptor should retain useful colour differences')
const cleanDescriptor=describeIcon(iconData(64,64))
const overlayDescriptor=describeIcon(iconData(64,64,true))
const descriptorSimilarity=cleanDescriptor.reduce((sum,value,index)=>sum+value*overlayDescriptor[index],0)
assert.ok(descriptorSimilarity>.99, 'stack/tier corner overlays should not change the base-artwork descriptor')
assert.equal(cleanDescriptor.length, overlayDescriptor.length)

console.log('core tests passed')
