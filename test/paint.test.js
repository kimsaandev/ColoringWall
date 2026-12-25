const assert = require('node:assert/strict')
const test = require('node:test')

// Supply the pixels after the drawing is composited over white. The browser
// check exercises the real canvas, this fixture makes exact boundaries easy to test.
async function drawing(rows) {
  const { Painting } = await import('../public/paint.js')
  const width = rows[0].length
  const data = new Uint8ClampedArray(width * rows.length * 4)
  for (const [i, mark] of [...rows.join('')].entries()) {
    const shade = { '#': 0, '.': 255, '*': 200 }[mark]
    data.set([shade, shade, shade, 255], i * 4)
  }
  const ctx = {
    writes: 0,
    fillRect() {},
    drawImage() {},
    getImageData: () => ({ data }),
    putImageData() {
      this.writes++
    },
  }
  const canvas = { getContext: () => ctx }
  const painting = new Painting(canvas, { naturalWidth: width, naturalHeight: rows.length })
  const pixel = (x, y) => [...data.slice((x + y * width) * 4, (x + y * width) * 4 + 4)]
  return { painting, pixel, ctx }
}

test('fills cannot cross a diagonal outline or wrap around a row edge', async () => {
  const { painting, pixel } = await drawing(['.#..', '..#.', '...#'])
  assert.equal(painting.fill(0, 0, '#ff0000'), true)
  assert.deepEqual(pixel(2, 2), [255, 0, 0, 255])
  assert.deepEqual(pixel(1, 0), [0, 0, 0, 255])
  assert.deepEqual(pixel(3, 0), [255, 255, 255, 255])
  assert.equal(painting.canFill(2, 2, '#FF0000'), false)
  assert.equal(painting.canFill(1, 0, '#FF0000'), false)
  assert.equal(painting.canFill(2, 0, '#FF0000'), true)
})

test('recolor and erase retain the original paper shading', async () => {
  const { painting, pixel } = await drawing(['.*'])
  painting.fill(0, 0, '#000000')
  painting.fill(1, 0, '#ff0080')
  assert.deepEqual(pixel(1, 0), [200, 0, 100, 255])
  painting.fill(0, 0, '#FFFFFF')
  assert.deepEqual(pixel(1, 0), [200, 200, 200, 255])
})

test('replay uses the final fill of each region, draws once and tolerates bad input', async () => {
  const { painting, pixel, ctx } = await drawing(['..#.', '..#.'])
  for (const x of [4, -1, 1.5, '1', null]) assert.equal(painting.fill(x, 0, '#ffff00'), false)
  assert.equal(painting.fill(1, 2, '#ffff00'), false)
  assert.equal(ctx.writes, 0)
  const history = [
    { x: 0, y: 0, color: '#ff0000' },
    { x: 1, y: 1, color: '#0088ff' },
    { x: 3, y: 0, color: '#00ff00' },
    { x: 0, y: 1, color: '#bad' },
    { x: 4, y: 0, color: '#aaff00' },
    null,
  ]
  painting.sync(history)
  assert.equal(ctx.writes, 1)
  assert.deepEqual(pixel(0, 0), [0, 136, 255, 255])
  assert.deepEqual(pixel(3, 1), [0, 255, 0, 255])
  painting.sync(history.slice(0, 1))
  assert.deepEqual(pixel(1, 1), [255, 0, 0, 255])
  assert.deepEqual(pixel(3, 0), [255, 255, 255, 255])
  painting.sync([])
  assert.deepEqual(pixel(0, 0), [255, 255, 255, 255])
})
