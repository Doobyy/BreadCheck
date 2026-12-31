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
function median(values) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}
function seamArtworkCoverage(image, a, b, axis, grid) {
  const { data, width, height } = image
  const vertical = axis === 'vertical'
  const start = vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x)
  const end = vertical ? Math.min(a.y + a.h, b.y + b.h) : Math.min(a.x + a.w, b.x + b.w)
  const maxCol = Math.max(...grid.cells.map(cell => cell.col))
  const maxRow = Math.max(...grid.cells.map(cell => cell.row))
  const linePositions = vertical
    ? Array.from({ length: maxCol }, (_, col) => {
        const cell = grid.cells.find(item => item.row === 0 && item.col === col)
        return cell.x + cell.w
      })
    : Array.from({ length: maxRow }, (_, row) => {
        const cell = grid.cells.find(item => item.col === 0 && item.row === row)
        return cell.y + cell.h
      })
  const seamX = vertical ? Math.min(a.x + a.w, b.x + b.w) : null
  const seamY = vertical ? null : Math.min(a.y + a.h, b.y + b.h)
  let broken = 0, count = 0, run = 0, longestRun = 0
  // Detect interruptions in the one-pixel grid border itself. A true break
  // should differ from the normal separator colour AND visually continue the
  // artwork on both sides of that separator.
  for (let p = start + (end - start) * .08; p < start + (end - start) * .92; p += 1) {
    const along = Math.round(p)
    const x = vertical ? seamX : along
    const y = vertical ? along : seamY
    const beforeX = vertical ? x - 1 : x
    const beforeY = vertical ? y : y - 1
    const afterX = vertical ? x + 1 : x
    const afterY = vertical ? y : y + 1
    if ([x, beforeX, afterX].some(px => px < 0 || px >= width) || [y, beforeY, afterY].some(py => py < 0 || py >= height)) continue
    const pixel = (px, py) => {
      const i = (py * width + px) * 4
      return [data[i], data[i + 1], data[i + 2]]
    }
    const center = pixel(x, y)
    const before = pixel(beforeX, beforeY)
    const after = pixel(afterX, afterY)
    const references = linePositions
      .filter(pos => pos !== (vertical ? seamX : seamY))
      .map(pos => pixel(vertical ? pos : along, vertical ? along : pos))
    if (!references.length) continue
    const baseline = [0, 1, 2].map(channel => median(references.map(rgb => rgb[channel])))
    const borderDistance = Math.hypot(center[0] - baseline[0], center[1] - baseline[1], center[2] - baseline[2])
    const beforeDistance = Math.hypot(center[0] - before[0], center[1] - before[1], center[2] - before[2])
    const afterDistance = Math.hypot(center[0] - after[0], center[1] - after[1], center[2] - after[2])
    const redGlow = center[0] > 105 && center[0] > center[1] * 1.35 && center[0] > center[2] * 1.35 && (center[0] - Math.max(center[1], center[2])) > 45
    // The two artwork pixels beside a real seam can legitimately have
    // different colours (especially on detailed equipment art). Requiring
    // both to match the seam pixel rejected genuine 2x2 items. The sustained
    // interruption test below is the safeguard against isolated UI effects.
    const isBorderBreak = !redGlow && borderDistance > 30
    if (isBorderBreak) {
      broken++
      run++
      longestRun = Math.max(longestRun, run)
    } else run = 0
    count++
  }
  if (!count) return 0
  const coverage = broken / count
  // A sustained interruption is the merge signal; an intact separator keeps
  // adjacent occupied cells independent, even when their icons touch visually.
  return coverage >= .28 && longestRun >= 8 ? coverage : 0
}
function mergeOccupiedCells(image, grid) {
  const occupied = grid.cells.filter(cell => hasArtwork(image, cell))
  const remaining = new Set(occupied.map(cell => `${cell.row}:${cell.col}`))
  const byKey = new Map(occupied.map(cell => [`${cell.row}:${cell.col}`, cell]))
  const groups = []
  while (remaining.size) {
    const firstKey = remaining.values().next().value
    remaining.delete(firstKey)
    const queue = [byKey.get(firstKey)], group = []
    while (queue.length) {
      const cell = queue.shift()
      group.push(cell)
      for (const [dr, dc, axis] of [[-1, 0, 'horizontal'], [1, 0, 'horizontal'], [0, -1, 'vertical'], [0, 1, 'vertical']]) {
        const key = `${cell.row + dr}:${cell.col + dc}`
        if (!remaining.has(key)) continue
        const next = byKey.get(key)
        // Keep the threshold high enough to reject ordinary adjacent icons,
        // but allow genuine graphics whose transparent padding leaves part
        // of the internal seam visible (notably 2x2 equipment artwork).
        if (seamArtworkCoverage(image, cell, next, axis, grid) >= .35) {
          remaining.delete(key); queue.push(next)
        }
      }
    }
    const x = Math.min(...group.map(c => c.x)), y = Math.min(...group.map(c => c.y))
    const right = Math.max(...group.map(c => c.x + c.w)), bottom = Math.max(...group.map(c => c.y + c.h))
    groups.push({ x, y, w: right - x, h: bottom - y, footprint: { cols: Math.max(...group.map(c => c.col)) - Math.min(...group.map(c => c.col)) + 1, rows: Math.max(...group.map(c => c.row)) - Math.min(...group.map(c => c.row)) + 1 }, source: 'stash-grid', confidence: .85 })
  }
  return groups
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
  const containers = mergeOccupiedCells(image, grid)
  return { containers, layout: { type: 'stash-grid', rows: 5, columns: 12, pitch: grid.cells[0]?.w || ((grid.xLines.at(-1) - grid.xLines[0]) / 12), confidenceX: grid.confidenceX, confidenceY: grid.confidenceY, xLines: grid.xLines, yLines: grid.yLines } }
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
