const assert = require('node:assert/strict')
const { once, on } = require('node:events')
const { test } = require('node:test')
const QRCode = require('qrcode')
const { WebSocket } = require('ws')
const { createServer } = require('../server')

async function start(t, options) {
  const server = createServer(options)
  const sockets = []
  t.after(async () => {
    for (const ws of sockets) ws.terminate()
    await new Promise((resolve) => server.close(resolve))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const base = 'http://' + host
  const url = 'ws://' + host + '/'

  async function connect() {
    const ws = new WebSocket(url, { origin: base })
    sockets.push(ws)
    const messages = on(ws, 'message')
    await once(ws, 'open')
    return {
      ws,
      send: (data) => ws.send(JSON.stringify(data)),
      async next(type) {
        const { value } = await messages.next()
        const packet = JSON.parse(value[0].toString())
        assert.equal(packet.type, type)
        return packet
      },
    }
  }
  return { base, url, connect }
}

async function snapshot(client, history, canUndo = false, canReset = false, full = false) {
  assert.deepEqual(await client.next('sync'), { type: 'sync', history })
  assert.deepEqual(await client.next('tools'), { type: 'tools', canUndo, canReset })
  assert.deepEqual(await client.next('full'), { type: 'full', full })
}

const red = { x: 44, y: 9, color: '#f03B62' }
const blue = { x: 44, y: 9, color: '#159adf' }

test('QR contains only the mobile origin, static routes are restricted', async (t) => {
  const { base } = await start(t, { artwork: 'artwork.svg' })
  const qr = await fetch(base + '/qr.png?mode=wall&operator=example')
  assert.equal(qr.headers.get('content-type'), 'image/png')
  const expected = await QRCode.toBuffer(base + '/', { width: 320, margin: 4 })
  assert.deepEqual(Buffer.from(await qr.arrayBuffer()), expected)
  const script = await fetch(base + '/paint.js', { method: 'HEAD' })
  assert.match(script.headers.get('content-type'), /javascript/)
  const page = await fetch(base + '/artwork')
  assert.equal(page.headers.get('content-type'), 'image/svg+xml')
  assert.equal(await page.text(), await (await fetch(base + '/artwork.svg')).text())
  assert.equal((await fetch(base + '/server.js')).status, 404)
  assert.equal((await fetch(base + '/package.json')).status, 404)
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405)
  assert.throws(() => createServer({ artwork: '../private.svg' }), /ARTWORK/)
  assert.throws(() => createServer({ artwork: 'app.js' }), /ARTWORK/)
})

test('a different browser origin cannot connect', { timeout: 10_000 }, async (t) => {
  const { url } = await start(t)
  const socket = new WebSocket(url, { origin: 'http://other.invalid' })
  const [error] = await once(socket, 'error')
  assert.match(error.message, /401/)
})

test(
  'ordered fills, reconnect snapshots, ownership, reset and capacity',
  { timeout: 15_000 },
  async (t) => {
    const key = 'test-only'
    const { connect } = await start(t, { operatorKey: key, historyLimit: 2 })
    const a = await connect()
    await snapshot(a, [])
    assert.equal((await a.next('count')).count, 1)

    // A valid move acts as an ordering barrier after deliberately malformed inputs.
    a.ws.send('not JSON')
    a.ws.send(Buffer.from(JSON.stringify({ type: 'fill', ...red })))
    for (const invalid of [{ x: -1 }, { y: 4096 }, { x: 3.5 }, { y: '7' }, { color: '#abc' }]) {
      a.send({ type: 'fill', ...red, ...invalid })
    }
    a.send({ type: 'fill', ...red, owner: 'not-trusted' })
    assert.deepEqual(await a.next('fill'), { type: 'fill', ...red })
    assert.equal((await a.next('tools')).canUndo, true)

    const b = await connect()
    await snapshot(b, [red])
    for (const client of [a, b]) assert.equal((await client.next('count')).count, 2)
    b.send({ type: 'undo' })
    b.send({ type: 'operator', key: 'wrong' })
    assert.equal((await b.next('tools')).canReset, false)
    b.send({ type: 'reset', key: 'wrong' })
    b.send({ type: 'fill', ...blue })
    for (const client of [a, b]) {
      assert.deepEqual(await client.next('fill'), { type: 'fill', ...blue })
      if (client === b) assert.equal((await client.next('tools')).canUndo, true)
      assert.equal((await client.next('full')).full, true)
    }
    a.send({ type: 'fill', ...red })
    a.send({ type: 'undo' })
    await snapshot(a, [blue])
    await snapshot(b, [blue], true)
    b.ws.close()
    assert.equal((await a.next('count')).count, 1)

    const wall = await connect()
    await snapshot(wall, [blue])
    for (const client of [a, wall]) assert.equal((await client.next('count')).count, 2)
    wall.send({ type: 'operator', key })
    assert.equal((await wall.next('tools')).canReset, true)
    wall.send({ type: 'reset', key: 'wrong' })
    wall.send({ type: 'reset', key })
    await snapshot(a, [])
    await snapshot(wall, [], false, true)
  }
)
