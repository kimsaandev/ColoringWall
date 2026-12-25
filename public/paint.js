// A page has one fixed line drawing. Index its fillable regions once so a late
// joiner can resolve the whole history before touching any of the display pixels.
const LINE_THRESHOLD = 185
const WHITE = 0xffffff
const MAX_PIXELS = 4096 * 1024

function indexRegions(source, width, height) {
  const size = width * height
  const labels = new Int32Array(size)
  for (let p = 0; p < size; p++) {
    const i = 4 * p
    // Zero is a boundary. A negative label means unvisited paper.
    if (source[i] + source[i + 1] + source[i + 2] >= LINE_THRESHOLD * 3) labels[p] = -1
  }

  // The queue doubles as a compact list of pixel indices grouped by region.
  // Enqueue each pixel once and never step diagonally across a thin outline.
  const pixels = new Uint32Array(size)
  const offsets = [0]
  let head = 0
  let tail = 0
  let region = 0
  function visit(p) {
    if (labels[p] !== -1) return
    labels[p] = region
    pixels[tail++] = p
  }
  for (let start = 0; start < size; start++) {
    if (labels[start] !== -1) continue
    region++
    visit(start)
    while (head < tail) {
      const p = pixels[head++]
      const x = p % width
      if (x > 0) visit(p - 1)
      if (x + 1 < width) visit(p + 1)
      if (p >= width) visit(p - width)
      if (p + width < size) visit(p + width)
    }
    offsets.push(tail)
  }
  return { labels, pixels, offsets: Uint32Array.from(offsets) }
}

function parseColor(color) {
  if (typeof color !== 'string' || !/^#[a-f\d]{6}$/i.test(color)) return -1
  return Number.parseInt(color.slice(1), 16)
}

export class Painting {
  constructor(canvas, image) {
    const { naturalWidth: w, naturalHeight: h } = image
    if (!w || !h) throw new Error('The drawing has no dimensions')
    const scale = Math.min(1, 4096 / w, 4096 / h, Math.sqrt(MAX_PIXELS / (w * h)))
    this.width = canvas.width = Math.max(1, Math.floor(w * scale))
    this.height = canvas.height = Math.max(1, Math.floor(h * scale))
    const ctx = canvas.getContext('2d', { alpha: false })
    this.ctx = ctx
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, this.width, this.height)
    ctx.drawImage(image, 0, 0, this.width, this.height)
    this.frame = ctx.getImageData(0, 0, this.width, this.height)
    this.source = this.frame.data.slice()
    this.regions = indexRegions(this.source, this.width, this.height)
    this.colors = new Uint32Array(this.regions.offsets.length).fill(WHITE)
  }

  regionAt(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return 0
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0
    return this.regions.labels[y * this.width + x]
  }

  canFill(x, y, color) {
    const id = this.regionAt(x, y)
    const rgb = parseColor(color)
    return id > 0 && rgb >= 0 && this.colors[id] !== rgb
  }

  // Multiply against the original drawing, so recoloring never accumulates
  // tint and a white fill restores the paper and its original shading exactly.
  paintRegion(id, rgb) {
    const { pixels, offsets } = this.regions
    const data = this.frame.data
    const r = (rgb >> 16) / 255
    const g = ((rgb >> 8) & 255) / 255
    const b = (rgb & 255) / 255
    for (let k = offsets[id - 1]; k < offsets[id]; k++) {
      const i = 4 * pixels[k]
      data[i] = this.source[i] * r
      data[i + 1] = this.source[i + 1] * g
      data[i + 2] = this.source[i + 2] * b
    }
    this.colors[id] = rgb
  }

  fill(x, y, color) {
    if (!this.canFill(x, y, color)) return false
    this.paintRegion(this.regionAt(x, y), parseColor(color))
    this.ctx.putImageData(this.frame, 0, 0)
    return true
  }

  sync(history) {
    if (!Array.isArray(history)) return
    const next = new Uint32Array(this.colors.length).fill(WHITE)
    for (const entry of history) {
      if (!entry) continue
      const id = this.regionAt(entry.x, entry.y)
      const rgb = parseColor(entry.color)
      if (id > 0 && rgb >= 0) next[id] = rgb
    }
    for (let id = 1; id < next.length; id++) {
      if (next[id] !== this.colors[id]) this.paintRegion(id, next[id])
    }
    this.ctx.putImageData(this.frame, 0, 0)
  }
}
