import { Painting } from './paint.js'

const $ = (id) => document.getElementById(id)
const params = new URLSearchParams(location.search)
const wall = params.get('mode') === 'wall'
const operatorKey = wall && new URLSearchParams(location.hash.slice(1)).get('operator')
const canvas = $('art')
const area = $('workspace')
const debug = params.has('debug')
document.body.classList.toggle('wall', wall)

const palette = [
  ['#FF615B', 'Coral', '산호색'],
  ['#FF933F', 'Orange', '주황'],
  ['#FFCA38', 'Sunflower', '해바라기'],
  ['#FFED8B', 'Lemon', '레몬'],
  ['#BAE067', 'Lime', '연두'],
  ['#36BE83', 'Leaf', '초록'],
  ['#6DE4BF', 'Mint', '민트'],
  ['#25C3CC', 'Lagoon', '청록'],
  ['#97E2FF', 'Sky', '하늘'],
  ['#428AF6', 'Blue', '파랑', true],
  ['#8358CE', 'Violet', '보라', true],
  ['#C5ABFF', 'Lilac', '라일락'],
  ['#FC84B9', 'Pink', '분홍'],
  ['#FFB7AC', 'Blush', '연분홍'],
  ['#FFD79F', 'Peach', '살구'],
  ['#BB734B', 'Cocoa', '갈색', true],
  ['#283C63', 'Navy', '남색', true],
  ['#FFFFFF', 'Eraser', '지우개'],
]
let ko = false
try {
  ko = localStorage.getItem('cw.language') === 'ko'
} catch {}
let paint,
  socket,
  online = false,
  full = false,
  count = 0,
  selected = 0
let canUndo = false,
  canReset = false,
  loadFailed = false
const t = (en, kr) => (ko ? kr : en)
const name = (i) => palette[i][ko ? 2 : 1]

function updateStatus() {
  document.body.dataset.connected = String(online)
  $('connection').textContent = online
    ? t(count + ' online', count + '대 연결')
    : t('Connecting…', '연결 중…')
  $('undo').disabled = !online || !canUndo
  $('reset').hidden = !wall || !canReset || !online
  $('notice').hidden = !paint || (online && !full)
  $('notice').textContent = !online
    ? t('Reconnecting…', '다시 연결 중…')
    : t(
        'Wall full. Undo a fill or ask the host to reset.',
        '채색 한도에 도달했어요. 실행을 취소하거나 운영자에게 초기화를 요청하세요.'
      )
  $('debug').hidden = !debug
  if (debug)
    $('debug').textContent =
      location.host +
      ' · ' +
      $('connection').textContent +
      (paint ? ' · ' + canvas.width + '×' + canvas.height : '')
}

function label(id, text) {
  $(id).title = text
  $(id).setAttribute('aria-label', text)
}
function localize() {
  document.documentElement.lang = ko ? 'ko' : 'en'
  const title = t('Coloring Wall', '컬러링 월')
  document.querySelector('h1').textContent = title
  document.title = title + (wall ? t(' · Live wall', ' · 실시간 전시') : '')
  label('language', t('Switch to Korean', '영어로 전환'))
  for (const option of $('language').children)
    option.setAttribute('aria-current', String(option.lang === document.documentElement.lang))
  label(
    'art',
    wall
      ? t('Shared drawing', '함께 색칠한 그림')
      : t('Tap a region to color it', '색칠할 곳을 눌러 주세요')
  )
  label('wall-qr', t('Scan to color on your phone', '스마트폰으로 스캔해 색칠하기'))
  label(
    'fullscreen',
    document.fullscreenElement ? t('Exit full screen', '전체 화면 종료') : t('Full screen', '전체 화면')
  )
  label('minus', t('Zoom out', '축소'))
  label('plus', t('Zoom in', '확대'))
  label('fit', t('Fit drawing', '원래 크기'))
  label('undo', t('Undo my last fill', '내가 마지막으로 칠한 색 취소'))
  $('undo').querySelector('span').textContent = t('Undo', '실행 취소')
  $('palette-title').textContent = t('Pick a color', '색상 선택')
  $('join-title').textContent = t('Scan to color', 'QR로 참여하기')
  $('reset').textContent = t('Reset wall', '전체 초기화')
  $('confirm-title').textContent = t('Clear the whole wall?', '전체 그림을 지울까요?')
  $('confirm-info').textContent = t(
    'Everyone’s colors will be erased. This cannot be undone.',
    '모두가 칠한 색이 사라집니다. 되돌릴 수 없습니다.'
  )
  $('cancel').textContent = t('Cancel', '취소')
  $('confirm-reset').textContent = t('Clear for everyone', '전체 지우기')
  $('loading').textContent = loadFailed
    ? t(
        'Unable to load the drawing. Check the server and reload.',
        '도안을 불러오지 못했습니다. 서버를 확인하고 새로고침하세요.'
      )
    : t('Preparing the drawing…', '도안 준비 중…')
  for (const [i, swatch] of [...$('colors').children].entries()) {
    swatch.title = name(i)
    swatch.setAttribute('aria-label', name(i))
  }
  updateSelection()
  updateStatus()
}

$('language').onclick = () => {
  ko = !ko
  try {
    localStorage.setItem('cw.language', ko ? 'ko' : 'en')
  } catch {}
  localize()
}

function updateSelection() {
  $('selected').textContent = name(selected)
  for (const [i, swatch] of [...$('colors').children].entries())
    swatch.setAttribute('aria-pressed', String(i === selected))
  $('tip').textContent =
    zoom > 1
      ? t('Drag to move · Tap to fill', '밀어서 이동 · 눌러서 색칠')
      : palette[selected][0] === '#FFFFFF'
        ? t('Tap a space to erase', '지울 곳을 눌러 주세요')
        : t('Tap a space to fill it', '원하는 곳을 눌러 색칠하세요')
}

function buildPalette() {
  palette.forEach(([hex, , , dark], i) => {
    const button = document.createElement('button')
    button.className = 'swatch'
    button.dataset.color = hex
    button.style.setProperty('--color', hex)
    if (dark) button.style.setProperty('--tick', '#fff')
    if (hex === '#FFFFFF') {
      button.classList.add('eraser')
      button.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M4 15L14 4L21 11L13 20H9Z M8 11L15 18 M10 20H21"/></svg>'
    }
    button.onclick = () => {
      selected = i
      updateSelection()
    }
    $('colors').append(button)
  })
}

// Zoom and pan only change the local view. The server always sees drawing pixels.
let zoom = 1,
  dx = 0,
  dy = 0,
  gesture
function fitDrawing() {
  if (!paint) return
  const space = wall ? 14 : 24
  const w = area.clientWidth,
    h = area.clientHeight
  const ratio = Math.max(0.001, Math.min((w - space) / canvas.width, (h - space) / canvas.height)) * zoom
  const width = ratio * canvas.width,
    height = ratio * canvas.height
  const clamp = (pos, excess) => Math.sign(pos) * Math.min(Math.abs(pos), Math.max(0, (excess + space) / 2))
  dx = clamp(dx, width - w)
  dy = clamp(dy, height - h)
  canvas.style.width = width + 'px'
  canvas.style.height = height + 'px'
  canvas.style.transform = 'translate(' + ((w - width) / 2 + dx) + 'px,' + ((h - height) / 2 + dy) + 'px)'
  $('minus').disabled = zoom === 1
  $('plus').disabled = zoom === 4
  $('fit').textContent = zoom + '×'
}
function magnify(level) {
  dx *= level / zoom
  dy *= level / zoom
  zoom = level
  fitDrawing()
  updateSelection()
}
$('minus').onclick = () => magnify(Math.max(1, zoom - 1))
$('plus').onclick = () => magnify(Math.min(4, zoom + 1))
$('fit').onclick = () => magnify(1)
new ResizeObserver(fitDrawing).observe(area)
function pulse(x, y) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const ring = $('pulse')
  const a = area.getBoundingClientRect(),
    b = canvas.getBoundingClientRect()
  ring.style.left = b.left - a.left + (x * b.width) / canvas.width + 'px'
  ring.style.top = b.top - a.top + (y * b.height) / canvas.height + 'px'
  ring.hidden = false
  for (const anim of ring.getAnimations()) {
    anim.currentTime = 0
    anim.play()
  }
}
function send(event) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event))
}
canvas.onpointerdown = (e) => {
  if (wall || !e.isPrimary || e.button !== 0) return
  canvas.setPointerCapture(e.pointerId)
  gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, dx, dy }
}
canvas.onpointermove = (e) => {
  if (gesture?.id !== e.pointerId) return
  const x = e.clientX - gesture.x,
    y = e.clientY - gesture.y
  if (Math.hypot(x, y) > 6) gesture.drag = true
  if (zoom > 1 && gesture.drag) {
    dx = gesture.dx + x
    dy = gesture.dy + y
    fitDrawing()
  }
}
canvas.onpointercancel = () => {
  gesture = null
}
canvas.onpointerup = (e) => {
  if (gesture?.id !== e.pointerId) return
  const { drag } = gesture
  gesture = null
  if (drag || !online || full) return
  const box = canvas.getBoundingClientRect()
  const x = Math.floor(((e.clientX - box.left) * canvas.width) / box.width)
  const y = Math.floor(((e.clientY - box.top) * canvas.height) / box.height)
  const color = palette[selected][0]
  if (paint.canFill(x, y, color)) send({ type: 'fill', x, y, color })
}
$('undo').onclick = () => send({ type: 'undo' })
$('reset').onclick = () => $('question').showModal()
$('cancel').onclick = () => $('question').close()
$('confirm-reset').onclick = () => {
  if (online && canReset) send({ type: 'reset', key: operatorKey })
  $('question').close()
}
$('fullscreen').hidden = !document.fullscreenEnabled
$('fullscreen').onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen()
  else await document.documentElement.requestFullscreen()
}
document.addEventListener('fullscreenchange', localize)

function connect() {
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/'
  socket = new WebSocket(url)
  socket.onopen = () => {
    if (operatorKey) send({ type: 'operator', key: operatorKey })
  }
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    switch (m.type) {
      case 'sync':
        paint.sync(m.history)
        online = true
        break
      case 'count':
        count = m.count
        break
      case 'tools':
        canUndo = m.canUndo
        canReset = m.canReset
        break
      case 'full':
        full = m.full
        break
      case 'fill':
        if (paint.fill(m.x, m.y, m.color)) pulse(m.x, m.y)
        return
    }
    updateStatus()
  }
  socket.onclose = () => {
    online = canUndo = canReset = false
    $('question').close()
    updateStatus()
    setTimeout(connect, 1600)
  }
}

async function start() {
  if (wall) {
    $('wall-qr').src = '/qr.png'
    $('address').textContent = location.host
  } else buildPalette()
  localize()
  const image = new Image()
  image.src = '/artwork'
  await image.decode()
  paint = new Painting(canvas, image)
  $('loading').hidden = true
  canvas.hidden = false
  fitDrawing()
  connect()
}
start().catch((error) => {
  loadFailed = true
  localize()
  console.error(error)
})
