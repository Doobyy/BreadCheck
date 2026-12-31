import { detectStashGrid } from './scanner.js'

const CALIBRATED_STASH = { width: 527, height: 220, cell: 43, pitch: 44, columns: 12, rows: 5 }

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const luminance = (data, width, x, y) => {
  const i = (y * width + x) * 4
  return .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]
}
function regionVariance(image, rect) {
  const { data, width, height } = image
  const left = clamp(Math.floor(rect.x + rect.w * .18), 0, width - 1)
  const right = clamp(Math.ceil(rect.x + rect.w * .82), 1, width)
  const top = clamp(Math.floor(rect.y + rect.h * .18), 0, height - 1)
  const bottom = clamp(Math.ceil(rect.y + rect.h * .82), 1, height)
  let sum = 0, sumSq = 0, saturation = 0, count = 0
  for (let y = top; y < bottom; y += 3) for (let x = left; x < right; x += 3) {
    const i = (y * width + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2]
    const l = .299 * r + .587 * g + .114 * b
    sum += l; sumSq += l * l; saturation += Math.max(r, g, b) - Math.min(r, g, b); count++
  }
  if (!count) return 0
  const mean = sum / count
  return Math.max(0, sumSq / count - mean * mean) + saturation / count * 2
}
function hasArtwork(image, rect) { return regionVariance(image, rect) > 22 }
function extractOccupiedCells(image, grid) {
  // Library ingestion is deliberately atomic: never infer item ownership
  // from artwork, divider colour, or neighbouring-cell similarity.
  return grid.cells
    .filter(cell => hasArtwork(image, cell))
    .map(cell => ({
      ...cell,
      footprint: { cols: 1, rows: 1 },
      source: 'stash-grid',
      confidence: 1,
      mergeEvidence: 'atomic-cell',
      footprintStatus: 'unresolved'
    }))
}
export function getFootprintCells(row, col, cols, rows, gridColumns = 12, gridRows = 5) {
  if (![row, col, cols, rows].every(Number.isInteger) || row < 0 || col < 0 || cols < 1 || rows < 1 || col + cols > gridColumns || row + rows > gridRows) return []
  return Array.from({ length: rows * cols }, (_, index) => ({ row: row + Math.floor(index / cols), col: col + index % cols }))
}
export function getFootprintBounds(origin, cols, rows, pitchX = 44, pitchY = 44) {
  if (!Number.isInteger(origin?.row) || !Number.isInteger(origin?.col)) return null
  const sourceCells = getFootprintCells(origin.row, origin.col, cols, rows)
  if (!sourceCells.length) return null
  return { ...origin, w: cols * pitchX - 1, h: rows * pitchY - 1, footprint: { cols, rows }, sourceCells }
}
export function detectStandardStashContainers(image) {
  const grid = image.width === CALIBRATED_STASH.width && image.height === CALIBRATED_STASH.height
    ? (() => {
        const cells = []
        for (let row = 0; row < 5; row++) for (let col = 0; col < 12; col++) {
          cells.push({ row, col, x: col * 44, y: row * 44, w: 43, h: 43 })
        }
        return { cells, pitch: 44, xLines: Array.from({length:13},(_,i)=>i*44), yLines: Array.from({length:6},(_,i)=>i*44), confidenceX:1, confidenceY:1 }
      })()
    : detectStashGrid(image, { minPitch: 24, maxPitch: 120 })
  const containers = extractOccupiedCells(image, grid)
  return {
    containers,
    layout: {
      type: 'stash-grid',
      rows: 5,
      columns: 12,
      pitch: grid.cells[0]?.w || ((grid.xLines.at(-1) - grid.xLines[0]) / 12),
      confidenceX: grid.confidenceX,
      confidenceY: grid.confidenceY,
      xLines: grid.xLines,
      yLines: grid.yLines
    }
  }
}
function edgeMean(image, x1, y1, x2, y2, horizontal) {
  const { data, width, height } = image
  let total = 0, count = 0
  const length = horizontal ? x2 - x1 : y2 - y1
  for (let p = 0; p < length; p += Math.max(3, Math.floor(length / 8))) {
    const x = horizontal ? x1 + p : x1
    const y = horizontal ? y1 : y1 + p
    if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1) continue
    const delta = horizontal
      ? Math.abs(luminance(data, width, x, y - 1) - luminance(data, width, x, y + 1))
      : Math.abs(luminance(data, width, x - 1, y) - luminance(data, width, x + 1, y))
    total += delta; count++
  }
  return count ? total / count : 0
}
function intersectionOverUnion(a, b) {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return x * y / Math.max(1, a.w * a.h + b.w * b.h - x * y)
}
export function detectBorderedContainers(image) {
  const { width, height } = image
  const candidates = []
  // Search independently of a fixed stash grid. Candidate frames may be
  // 1x1, 1x2, 2x1, 2x2 or larger; dimensions are only a scale prior.
  const base = [40, 43, 46]
  const dimensions = [[1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 1], [2, 3], [3, 2]]
    .flatMap(([cols, rows]) => base.flatMap(cellW => base.map(cellH => [Math.round(cellW * cols), Math.round(cellH * rows)])))
  const seenDimensions = new Set()
  for (const [w, h] of dimensions) {
    const dimensionKey = `${w}x${h}`
    if (seenDimensions.has(dimensionKey)) continue
    seenDimensions.add(dimensionKey)
    if (w > width || h > height || w / h < .42 || w / h > 2.4) continue
    const step = Math.max(6, Math.round(Math.min(w, h) / 8))
    for (let y = 0; y <= height - h; y += step) for (let x = 0; x <= width - w; x += step) {
      const top = edgeMean(image, x, y, x + w, y, true)
      const bottom = edgeMean(image, x, y + h - 1, x + w, y + h - 1, true)
      const left = edgeMean(image, x, y, x, y + h, false)
      const right = edgeMean(image, x + w - 1, y, x + w - 1, y + h, false)
      const border = (top + bottom + left + right) / 4
      if (border < 17) continue
      const rect = { x, y, w, h }
      const artwork = regionVariance(image, rect)
      if (artwork < 18) continue
      candidates.push({ ...rect, footprint: { cols: Math.max(1, Math.round(w / 43)), rows: Math.max(1, Math.round(h / 43)) }, score: border * .7 + Math.min(artwork, 90) * .3, source: 'border-detection', confidence: Math.min(.99, border / 55) })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const kept = []
  for (const candidate of candidates) {
    if (kept.some(existing => intersectionOverUnion(existing, candidate) > .48)) continue
    kept.push(candidate)
    if (kept.length >= 500) break
  }
  return kept.sort((a, b) => a.y - b.y || a.x - b.x).map(({ score, ...rect }) => rect)
}
export async function detectLibraryContainers(source, mode = 'stash') {
  const image = await readImageData(source)
  if (mode === 'stash') {
    const result = detectStandardStashContainers(image)
    return { ...result, imageWidth: image.width, imageHeight: image.height }
  }
  const containers = detectBorderedContainers(image)
  return { containers, layout: { type: 'border-detection', confidence: null }, imageWidth: image.width, imageHeight: image.height }
}
export async function readImageData(source) {
  const image = await loadImage(source)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(image, 0, 0)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}
const imagePromises = new Map()
function loadImage(source) {
  if (imagePromises.has(source)) return imagePromises.get(source)
  if (imagePromises.size > 0) imagePromises.clear()
  const pending = new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => { imagePromises.delete(source); reject(new Error('Screenshot could not be decoded.')) }
    image.src = source
  })
  imagePromises.set(source, pending)
  return pending
}
export function isTabletLibraryCategory(category) {
  return category === 'Tablet' || category === 'UniqueTablets' || category === 'PrecursorTablets'
}
export function getRecognitionCropRect(bounds, { rightInset = 3 } = {}) {
  const cols = bounds.footprint?.cols || 1, rows = bounds.footprint?.rows || 1
  return {
    x: bounds.x + 3,
    y: bounds.y + 14,
    w: Math.max(1, Math.round(bounds.w - 3 - rightInset - (cols - 1))),
    h: Math.max(1, Math.round(bounds.h - 17 - (rows - 1)))
  }
}
export function aspectFitRect(sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight)
  const width = sourceWidth * scale, height = sourceHeight * scale
  return { x: (targetWidth - width) / 2, y: (targetHeight - height) / 2, w: width, h: height }
}
export async function makeRecognitionCrop(source, bounds, { rightInset = 3 } = {}) {
  const image = await loadImage(source)
  const crop = getRecognitionCropRect(bounds, { rightInset })
  const canvas = document.createElement('canvas')
  // Keep the captured pixels at their native dimensions: do not stretch a
  // tablet's narrower crop back into the standard crop's wider aspect ratio.
  canvas.width = crop.w
  canvas.height = crop.h
  const context = canvas.getContext('2d')
  context.imageSmoothingEnabled = false
  context.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h)
  return canvas.toDataURL('image/png')
}
export async function fingerprintImage(source) {
  const image = await loadImage(source)
  const canvas = document.createElement('canvas')
  canvas.width = 9; canvas.height = 8
  const context = canvas.getContext('2d', { willReadFrequently: true })
  // Fingerprint in a fixed frame without distorting the source crop.
  context.fillStyle = '#808080'
  context.fillRect(0, 0, 9, 8)
  const fit = aspectFitRect(image.naturalWidth, image.naturalHeight, 9, 8)
  context.drawImage(image, fit.x, fit.y, fit.w, fit.h)
  const pixels = context.getImageData(0, 0, 9, 8).data
  let bits = ''
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const a = (y * 9 + x) * 4, c = (y * 9 + x + 1) * 4
    const left = .299 * pixels[a] + .587 * pixels[a + 1] + .114 * pixels[a + 2]
    const right = .299 * pixels[c] + .587 * pixels[c + 1] + .114 * pixels[c + 2]
    bits += left > right ? '1' : '0'
  }
  return bits
}
export function fingerprintDistance(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity
  let distance = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) distance++
  return distance
}


// A 64-bit difference hash tolerates small crop and scale variations. Automatic
// linking is allowed at a wider distance, but only with a clear lead over the
// next distinct identity so similar-looking items remain reviewable.
export const LIBRARY_MATCH_AUTO_LINK_DISTANCE = 8
export const LIBRARY_MATCH_SUGGEST_DISTANCE = 12
export const LIBRARY_MATCH_MIN_LEAD = 2
export function resolveExistingLibraryMatch(matches = []) {
  const bestMatch = matches[0] || null
  if (!bestMatch) return { bestMatch: null, runnerUp: null, priorIgnore: null, confidentMatch: null, suggestedMatch: null }
  const identityKey = match => match.record.classification === 'ignore'
    ? 'ignore'
    : JSON.stringify(match.record.identity || { id: match.record.id })
  const bestKey = identityKey(bestMatch)
  const runnerUp = matches.find(match => identityKey(match) !== bestKey) || null
  const hasClearLead = !runnerUp || runnerUp.distance - bestMatch.distance >= LIBRARY_MATCH_MIN_LEAD
  const priorIgnore = bestMatch.distance <= 10 && bestMatch.record.classification === 'ignore' ? bestMatch : null
  const confidentMatch = !priorIgnore && bestMatch.distance <= LIBRARY_MATCH_AUTO_LINK_DISTANCE && hasClearLead ? bestMatch : null
  const suggestedMatch = !priorIgnore && !confidentMatch && bestMatch.distance <= LIBRARY_MATCH_SUGGEST_DISTANCE ? bestMatch : null
  return { bestMatch, runnerUp, priorIgnore, confidentMatch, suggestedMatch }
}
