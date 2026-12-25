// Use installed Chrome, or set CHROME_PATH to another Chromium executable.
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { chromium } = require('playwright-core')
const jsQR = require('jsqr')
const { createServer } = require('../server.js')

// Two large, separate regions in the bundled illustration, in canvas fractions.
const sky = [0.245, 0.34]
const whale = [0.54, 0.55]
const white = '#ffffff'

async function decodeQR(page) {
  const pixels = await page.locator('#wall-qr').evaluate(async (image) => {
    await image.decode()
    const canvas = document.createElement('canvas')
    const { naturalWidth: w, naturalHeight: h } = image
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    return { w, h, data: Array.from(ctx.getImageData(0, 0, w, h).data) }
  })
  return jsQR(Uint8ClampedArray.from(pixels.data), pixels.w, pixels.h)?.data
}

async function paint(page, index, [x, y]) {
  const swatch = page.locator('.swatch[data-color^="#"]:not([data-color="#ffffff" i])').nth(index)
  await swatch.tap()
  const color = await swatch.getAttribute('data-color')
  assert.match(color, /^#[0-9a-f]{6}$/i)
  const box = await page.locator('#art').boundingBox()
  await page.touchscreen.tap(box.x + box.width * x, box.y + box.height * y)
  return color
}

async function expectPixels(pages, skyColor, whaleColor) {
  const samples = [
    [...sky, skyColor],
    [...whale, whaleColor],
  ]
  await Promise.all(
    pages.map((page) =>
      page.waitForFunction((targets) => {
        const canvas = document.querySelector('#art')
        const ctx = canvas.getContext('2d')
        return targets.every(([x, y, color]) => {
          const [r, g, b, a] = ctx.getImageData(x * canvas.width, y * canvas.height, 1, 1).data
          return a === 255 && ((r << 16) | (g << 8) | b) === parseInt(color.slice(1), 16)
        })
      }, samples)
    )
  )
}

async function connected(page, language) {
  await page.waitForSelector(`html[lang="${language}"] body[data-connected="true"] #art`)
}

async function run() {
  const key = 'a'.repeat(64)
  const server = createServer({ operatorKey: key })
  const errors = []
  let browser
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + server.address().port
    browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
    )

    async function open(path, viewport, mobile = true) {
      // A separate browser context gives each visitor independent local storage.
      const page = await browser.newPage({ viewport, hasTouch: mobile, isMobile: mobile })
      page.setDefaultTimeout(60000)
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text())
      })
      page.on('websocket', (ws) => {
        if (new URL(ws.url()).origin !== origin.replace('http:', 'ws:')) errors.push(ws.url())
      })
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (url.origin === origin) return route.continue()
        errors.push('External request to ' + url.origin)
        return route.abort()
      })
      await page.goto(origin + path)
      await connected(page, 'en')
      return page
    }

    const wall = await open('/?mode=wall#operator=' + key, { width: 1280, height: 720 }, false)
    assert.equal(await decodeQR(wall), origin + '/', 'QR must contain the guest URL only')
    const a = await open('/', { width: 390, height: 844 })
    assert.equal(await a.isVisible('#reset'), false)
    assert.doesNotMatch(await a.locator('body').innerText(), /[가-힣]/u)
    assert.doesNotMatch(await wall.locator('body').innerText(), /[가-힣]/u)
    await expectPixels([a, wall], white, white)
    const first = await paint(a, 0, sky)
    await expectPixels([a, wall], first, white)

    const b = await open('/', { width: 360, height: 740 })
    await expectPixels([b], first, white)
    await b.tap('#language')
    await connected(b, 'ko')
    const second = await paint(b, 1, whale)
    assert.notEqual(first, second)
    const all = [wall, a, b]
    await expectPixels(all, first, second)
    await b.reload()
    await connected(b, 'ko')
    assert.match(await b.locator('body').innerText(), /[가-힣]/u, 'Korean controls are visible')
    await connected(a, 'en')
    await connected(wall, 'en')
    await expectPixels(all, first, second)

    // A's undo must preserve B's newer fill, even after B reconnects.
    await a.tap('#undo')
    await expectPixels(all, white, second)
    await b.tap('#plus')
    assert.equal(await b.innerText('#fit'), '2×')
    await b.tap('.swatch.eraser')
    const box = await b.locator('#art').boundingBox()
    await b.touchscreen.tap(box.x + whale[0] * box.width, box.y + whale[1] * box.height)
    await expectPixels(all, white, white)
    await b.tap('#undo')
    await b.tap('#fit')
    await expectPixels(all, white, second)
    await wall.click('#language')
    await connected(wall, 'ko')
    await connected(a, 'en')
    await expectPixels(all, white, second)
    await wall.click('#reset')
    await wall.click('#cancel')
    await expectPixels(all, white, second)
    await wall.click('#reset')
    await wall.click('#confirm-reset')
    await expectPixels(all, white, white)
    assert.deepEqual(errors, [])
    console.log('PASS local QR, two touch clients, EN/KO, replay, zoom, eraser, own undo and operator reset')
  } finally {
    await browser?.close()
    server.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
