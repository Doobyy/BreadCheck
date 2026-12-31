let workerPromise
let screenshotImagePromise
let screenshotImageSource

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/tesseract.js@5/+esm')
      const worker = await createWorker('eng', 1, {
        workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/worker.min.js',
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5/tesseract-core.wasm.js',
        langPath: 'https://tessdata.projectnaptha.com/4.0.0'
      })
      await worker.setParameters({
        tessedit_char_whitelist: '0123456789',
        tessedit_pageseg_mode: '8',
        preserve_interword_spaces: '0'
      })
      return worker
    })().catch(error => {
      workerPromise = null
      throw error
    })
  }
  return workerPromise
}

function loadImage(source) {
  if (screenshotImagePromise && screenshotImageSource === source) return screenshotImagePromise
  screenshotImageSource = source
  screenshotImagePromise = new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => { screenshotImagePromise = null; screenshotImageSource = null; reject(new Error('Could not load screenshot for quantity OCR.')) }
    image.src = source
  })
}

// Read the top-left overlay from the original screenshot. The library artwork
// crop intentionally starts lower down and excludes this quantity region.
export async function readStackQuantity(source, bounds) {
  const image = await loadImage(source)
  const x = Math.max(0, Math.round(bounds.x + 1))
  const y = Math.max(0, Math.round(bounds.y + 1))
  const cellWidth = bounds.cellWidth || bounds.w || 44
  const cellHeight = bounds.cellHeight || bounds.h || 44
  const width = Math.max(1, Math.min(Math.round(cellWidth * .56), image.naturalWidth - x))
  const height = Math.max(1, Math.min(Math.round(cellHeight * .38), image.naturalHeight - y))
  const canvas = document.createElement('canvas')
  const scale = 6
  canvas.width = width * scale
  canvas.height = height * scale
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.imageSmoothingEnabled = false
  context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height)

  // Emphasize the bright glyph and its dark outline before OCR.
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const gray = .299 * pixels.data[i] + .587 * pixels.data[i + 1] + .114 * pixels.data[i + 2]
    const value = gray > 165 ? 255 : gray < 90 ? 0 : Math.round((gray - 90) * 3.4)
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value
  }
  context.putImageData(pixels, 0, 0)

  const worker = await getWorker()
  const result = await worker.recognize(canvas)
  const raw = (result.data.text || '').replace(/[^0-9]/g, '')
  const confidence = Math.round(result.data.confidence || 0)
  const parsed = raw ? Number(raw) : null
  const valid = Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 9999
  return {
    quantity: valid && confidence >= 45 ? parsed : null,
    raw,
    confidence,
    status: valid && confidence >= 45 ? 'read' : raw ? 'uncertain' : 'none'
  }
}
