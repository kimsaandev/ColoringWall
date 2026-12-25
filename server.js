const { randomBytes } = require('node:crypto')
const { readFile } = require('node:fs/promises')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const QRCode = require('qrcode')
const { WebSocket, WebSocketServer } = require('ws')

const publicDir = path.join(__dirname, 'public')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
}

function httpHandler(artwork) {
  if (!/^[a-z0-9][a-z0-9_ .-]*\.(png|jpe?g|svg)$/i.test(artwork)) {
    throw new Error('ARTWORK must name a PNG, JPEG or SVG file inside public/')
  }
  // Only these routes map to files. Never pass an arbitrary request path to readFile.
  const files = new Map([
    ['/', 'index.html'],
    ['/index.html', 'index.html'],
    ['/app.js', 'app.js'],
    ['/paint.js', 'paint.js'],
    ['/style.css', 'style.css'],
    ['/mark.svg', 'mark.svg'],
    ['/rounded.woff2', 'rounded.woff2'],
    ['/artwork.svg', 'artwork.svg'],
    ['/artwork', artwork],
  ])

  return async (req, res) => {
    const route = req.url.split('?')[0]
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    try {
      let data, mime
      if (route === '/qr.png') {
        // The phone URL never includes the wall's query string or operator fragment.
        const host = req.headers.host
        if (!host || host.length > 255 || !/^[a-z0-9.\[\]:-]+$/i.test(host)) {
          res.writeHead(400).end()
          return
        }
        data = await QRCode.toBuffer(`http://${host}/`, { width: 320, margin: 4 })
        mime = 'image/png'
      } else {
        const file = files.get(route)
        if (!file) {
          res.writeHead(404).end('Not found')
          return
        }
        data = await readFile(path.join(publicDir, file))
        mime = types[path.extname(file).toLowerCase()]
        if (mime === 'image/svg+xml') {
          res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'")
        }
      }
      res.writeHead(200, { 'Content-Type': mime, 'Content-Length': data.length })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500).end('Asset unavailable')
    }
  }
}

function validFill({ x, y, color }) {
  return (
    Number.isInteger(x) &&
    x >= 0 &&
    x < 4096 &&
    Number.isInteger(y) &&
    y >= 0 &&
    y < 4096 &&
    typeof color === 'string' &&
    /^#[0-9a-f]{6}$/i.test(color)
  )
}

function createServer({
  operatorKey = randomBytes(32).toString('hex'),
  artwork = process.env.ARTWORK || 'artwork.svg',
  historyLimit = 10_000,
} = {}) {
  const server = http.createServer(httpHandler(artwork))
  const wss = new WebSocketServer({
    server,
    path: '/',
    maxPayload: 512,
    verifyClient: ({ origin, req }) => !origin || origin === `http://${req.headers.host}`,
  })
  const history = []

  function send(ws, payload) {
    if (ws.readyState !== WebSocket.OPEN) return
    if (ws.bufferedAmount > 2 * 1024 * 1024) return ws.terminate()
    ws.send(payload)
  }

  function broadcast(message) {
    const payload = JSON.stringify(message)
    for (const ws of wss.clients) send(ws, payload)
  }

  function count() {
    broadcast({ type: 'count', count: wss.clients.size })
  }

  function tools(ws) {
    send(ws, JSON.stringify({ type: 'tools', canUndo: ws.moves > 0, canReset: ws.operator }))
  }

  function sync(clients) {
    // Connection ownership stays on the server. Replay only the public pixel operations.
    const snapshot = JSON.stringify({ type: 'sync', history: history.map((item) => item.fill) })
    const capacity = JSON.stringify({ type: 'full', full: history.length >= historyLimit })
    for (const ws of clients) {
      send(ws, snapshot)
      tools(ws)
      send(ws, capacity)
    }
  }

  wss.on('connection', (ws) => {
    ws.owner = Symbol()
    ws.moves = 0
    ws.operator = false
    ws.alive = true
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.on('error', () => ws.terminate())
    ws.on('close', count)
    sync([ws])
    count()

    ws.on('message', (raw, binary) => {
      if (binary) return
      let msg
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return

      if (msg.type === 'operator') {
        ws.operator = Boolean(operatorKey) && msg.key === operatorKey
        tools(ws)
      } else if (msg.type === 'fill' && validFill(msg) && history.length < historyLimit) {
        const fill = { x: msg.x, y: msg.y, color: msg.color }
        history.push({ owner: ws.owner, fill })
        ws.moves++
        // Echo the accepted move to its author too, so simultaneous taps render in one order.
        broadcast({ type: 'fill', ...fill })
        tools(ws)
        if (history.length === historyLimit) broadcast({ type: 'full', full: true })
      } else if (msg.type === 'undo' && ws.moves > 0) {
        const index = history.findLastIndex((item) => item.owner === ws.owner)
        history.splice(index, 1)
        ws.moves--
        sync(wss.clients)
      } else if (msg.type === 'reset' && ws.operator && msg.key === operatorKey) {
        history.length = 0
        for (const client of wss.clients) client.moves = 0
        sync(wss.clients)
      }
    })
  })

  // Detect phones that leave Wi-Fi without sending a close frame.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) {
        ws.alive = false
        ws.ping()
      }
    }
  }, 30_000)
  heartbeat.unref()
  server.once('close', () => clearInterval(heartbeat))
  return server
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000)
  const host = process.env.HOST || '0.0.0.0'
  const operatorKey = randomBytes(32).toString('hex')
  const server = createServer({ operatorKey })
  server.listen(port, host, () => {
    const addresses =
      host === '0.0.0.0'
        ? Object.values(os.networkInterfaces())
            .flat()
            .filter((n) => !n.internal && n.family === 'IPv4')
            .map((n) => n.address)
        : [host]
    if (!addresses.length) addresses.push('127.0.0.1')

    console.log('\nColoring Wall\nUse the address on the same network as your phones.')
    for (const address of addresses) {
      const name = address.includes(':') ? `[${address}]` : address
      const url = `http://${name}:${server.address().port}/`
      console.log(`\nPhone      ${url}\nWall       ${url}?mode=wall`)
      console.log(`Operator   ${url}?mode=wall#operator=${operatorKey}`)
    }
    console.log('\nKeep the operator link private. Press Ctrl+C to stop.\n')
  })
}

module.exports = { createServer }
