let requestSequence = 0

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The screenshot could not be decoded.'))
    image.src = source
  })
}

export async function readScreenshotPixels(source) {
  const image = await loadImage(source)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(image, 0, 0)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

export function buildRecognitionManifest(items, samples) {
  const enabled = new Map(items.filter(item => item.settings?.enabled !== false).map(item => [item.id, item]))
  return samples
    .filter(sample => enabled.has(sample.itemId) && (sample.recognitionImage || sample.originalImage))
    .map(sample => {
      const item = enabled.get(sample.itemId)
      return {
        id: sample.id,
        itemId: item.id,
        name: item.name,
        dataUrl: sample.recognitionImage || sample.originalImage,
        sourceType: 'cdn',
        romanNumeralGroup: item.romanNumeralGroup || null
      }
    })
}

function cellHasContent(imageData, x, y, width, height) {
  const { data, width: imageWidth } = imageData
  const left = Math.max(0, Math.floor(x + width * .16))
  const top = Math.max(0, Math.floor(y + height * .10))
  const right = Math.min(imageWidth, Math.ceil(x + width * .84))
  const bottom = Math.min(imageData.height, Math.ceil(y + height * .90))
  let count = 0, sum = 0, sumSq = 0, saturation = 0
  const step = 4
  for (let py = top; py < bottom; py += step) for (let px = left; px < right; px += step) {
    const i = (py * imageWidth + px) * 4
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const luma = .299 * r + .587 * g + .114 * b
    sum += luma; sumSq += luma * luma
    saturation += Math.max(r,g,b) - Math.min(r,g,b)
    count++
  }
  if (!count) return false
  const mean = sum / count
  const variance = Math.max(0, sumSq / count - mean * mean)
  return variance > 280 || (mean > 48 && saturation / count > 20)
}

export function assignDetectionsToGrid(imageData, detections, grid) {
  const { width, height } = imageData
  const bounds = {
    x: Math.round(width * (grid.x || 0) / 100),
    y: Math.round(height * (grid.y || 0) / 100),
    w: Math.round(width * (grid.w ?? 100) / 100),
    h: Math.round(height * (grid.h ?? 100) / 100)
  }
  const cols = Math.max(1, Number(grid.cols) || 12)
  const rows = Math.max(1, Number(grid.rows) || 5)
  const cellW = bounds.w / cols, cellH = bounds.h / rows
  const matched = new Map()
  for (const detection of detections || []) {
    const cx = detection.x + detection.w / 2
    const cy = detection.y + detection.h / 2
    if (cx < bounds.x || cy < bounds.y || cx >= bounds.x + bounds.w || cy >= bounds.y + bounds.h) continue
    const col = Math.min(cols - 1, Math.floor((cx - bounds.x) / cellW))
    const row = Math.min(rows - 1, Math.floor((cy - bounds.y) / cellH))
    const key = row * cols + col
    const previous = matched.get(key)
    if (!previous || detection.score > previous.score) matched.set(key, detection)
  }
  const slots = []
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const x = bounds.x + col * cellW, y = bounds.y + row * cellH
    const detection = matched.get(row * cols + col)
    if (!detection && !cellHasContent(imageData, x, y, cellW, cellH)) continue
    slots.push({
      id: `${row + 1}-${col + 1}`,
      slot: `${row + 1}:${col + 1}`,
      itemId: detection?.itemId || '',
      qty: '',
      identityConfidence: detection?.score || 0,
      quantityConfidence: 0,
      status: detection?.status || 'unknown',
      bounds: { x, y, w: cellW, h: cellH },
      matchName: detection?.name || ''
    })
  }
  return slots
}

export async function recognizeStash({ image, items, samples, grid, onProgress } = {}) {
  if (!image) throw new Error('Load a stash screenshot first.')
  const manifest = buildRecognitionManifest(items || [], samples || [])
  if (!manifest.length) throw new Error('No saved recognition samples found. Add and save an image crop to a Library item first.')
  onProgress?.('Preparing screenshot and saved library samples…')
  const imageData = await readScreenshotPixels(image)
  const worker = new Worker(new URL('../workers/matcher.worker.js', import.meta.url), { type: 'module' })
  const requestId = ++requestSequence
  const result = await new Promise((resolve, reject) => {
    const cleanup = () => { worker.terminate() }
    worker.onmessage = event => {
      if (event.data.requestId !== requestId) return
      cleanup()
      if (event.data.type === 'error') reject(new Error(event.data.error || 'Recognition worker failed.'))
      else resolve(event.data.result)
    }
    worker.onerror = event => { cleanup(); reject(new Error(event.message || 'Recognition worker could not start.')) }
    worker.postMessage({
      type: 'detect',
      requestId,
      imageData,
      manifest,
      settings: {
        cdnThreshold: .76,
        ingameThreshold: .86,
        minMargin: .035,
        region: {
          x: Math.round(imageData.width * (grid.x || 0) / 100),
          y: Math.round(imageData.height * (grid.y || 0) / 100),
          w: Math.round(imageData.width * (grid.w ?? 100) / 100),
          h: Math.round(imageData.height * (grid.h ?? 100) / 100)
        }
      }
    })
  })
  const slots = assignDetectionsToGrid(imageData, result.detections || [], grid)
  return { slots, matchCount: slots.filter(slot => slot.itemId).length, warning: result.warning, imageWidth: imageData.width, imageHeight: imageData.height }
}
