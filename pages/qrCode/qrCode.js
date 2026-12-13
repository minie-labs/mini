/*
Create QR Code's own page: the code for what main/miniQRCode.js gives it, drawn in round dots, with the
three corner squares rounded and the fox in the middle, black on white. The same drawing, larger, is what Copy
puts on the clipboard and Download saves. Editing the address redraws the code.
*/
const { ipcRenderer } = require('electron')

const card = document.getElementById('card')
const canvas = document.getElementById('code')
const address = document.getElementById('address')
const tooLong = document.getElementById('too-long')
const copyButton = document.getElementById('copy')
const downloadButton = document.getElementById('download')

let strings = {}
let matrix = null // { size, modules: '0101...' }
let closing = false

const fox = new Image()
fox.src = 'fox.svg'
const foxReady = fox.decode().catch(() => {})
const foxAspect = 241.35 / 190.03

// the quiet margin around the code, in modules (a camera needs some white to find it)
const MARGIN = 4

// the middle left clear for the fox: about 0.3 of the code across (11 modules of 37), an odd number of them
function logoModules (size) {
  const n = Math.max(11, Math.round(size * 0.28))
  return n % 2 ? n : n + 1
}

function draw (ctx, px) {
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, px, px)
  if (!matrix) return
  const size = matrix.size
  const m = px / (size + MARGIN * 2)
  const at = n => (n + MARGIN) * m
  const dark = (r, c) => matrix.modules.charCodeAt(r * size + c) === 49
  const finder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7)
  const logo = logoModules(size)
  const lo = (size - logo) / 2
  const inLogo = (r, c) => r >= lo && r < lo + logo && c >= lo && c < lo + logo

  ctx.fillStyle = '#000000'
  // the dots
  ctx.beginPath()
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!dark(r, c) || finder(r, c) || inLogo(r, c)) continue
      ctx.moveTo(at(c) + m * 0.9, at(r) + m / 2)
      ctx.arc(at(c) + m / 2, at(r) + m / 2, m * 0.4, 0, Math.PI * 2)
    }
  }
  ctx.fill()

  // the corner squares: a rounded ring, a rounded square in it
  ;[[0, 0], [0, size - 7], [size - 7, 0]].forEach(function ([r, c]) {
    const x = at(c)
    const y = at(r)
    ctx.beginPath()
    ctx.roundRect(x, y, 7 * m, 7 * m, 2.2 * m)
    ctx.roundRect(x + m, y + m, 5 * m, 5 * m, 1.4 * m)
    ctx.fill('evenodd')
    ctx.beginPath()
    ctx.roundRect(x + 2 * m, y + 2 * m, 3 * m, 3 * m, 0.9 * m)
    ctx.fill()
  })

  // the fox
  if (fox.complete && fox.naturalWidth) {
    // with a clear module or so all round it
    const w = (logo - 3) * m
    const h = w / foxAspect
    ctx.drawImage(fox, at(lo) + (logo * m - w) / 2, at(lo) + (logo * m - h) / 2, w, h)
  }
}

function render () {
  const px = canvas.clientWidth || 264
  const scale = window.devicePixelRatio || 1
  canvas.width = Math.round(px * scale)
  canvas.height = Math.round(px * scale)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  draw(ctx, px)
}

// the picture to copy or save: 720 pixels square
function picture () {
  const out = document.createElement('canvas')
  out.width = out.height = 720
  draw(out.getContext('2d'), 720)
  return out.toDataURL('image/png')
}

let asked = 0
async function update () {
  const mine = ++asked
  const result = await ipcRenderer.invoke('qrCodeMatrix', address.value.trim()).catch(() => ({ empty: true }))
  if (mine !== asked) return
  matrix = result.size ? result : null
  tooLong.hidden = !result.tooLong
  tooLong.textContent = result.tooLong ? strings.tooLong : ''
  copyButton.disabled = downloadButton.disabled = !matrix
  await foxReady
  render()
}

function close () {
  if (closing) return
  closing = true
  const done = function () {
    card.hidden = true
    ipcRenderer.send('qrCodeClose')
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    done()
  } else {
    document.body.classList.add('leaving')
    setTimeout(done, 120)
  }
}

ipcRenderer.on('qrCodeShow', function (e, data) {
  strings = data.strings || {}
  closing = false
  document.body.classList.remove('leaving', 'keyboard')
  document.documentElement.classList.toggle('dark', !!data.dark)
  document.getElementById('title').textContent = strings.title
  document.getElementById('close').setAttribute('aria-label', strings.close)
  copyButton.textContent = strings.copy
  downloadButton.textContent = strings.download
  address.value = data.url
  card.hidden = false
  // under the tab, kept inside the window
  const w = card.offsetWidth
  const h = card.offsetHeight
  card.style.left = Math.round(Math.max(12, Math.min(data.x, window.innerWidth - w - 12))) + 'px'
  card.style.top = Math.round(Math.max(12, Math.min(data.y, window.innerHeight - h - 12))) + 'px'
  update()
  // the address chosen, ready to copy or type over
  address.focus()
  address.select()
})

let typing = null
address.addEventListener('input', function () {
  clearTimeout(typing)
  typing = setTimeout(update, 120)
})

copyButton.addEventListener('click', async function () {
  if (!matrix) return
  const done = await ipcRenderer.invoke('qrCodeCopy', picture()).catch(() => false)
  if (done) {
    copyButton.textContent = strings.copied
    setTimeout(() => { copyButton.textContent = strings.copy }, 1500)
  }
})

downloadButton.addEventListener('click', async function () {
  if (!matrix) return
  const saved = await ipcRenderer.invoke('qrCodeDownload', { dataURL: picture(), url: address.value.trim() }).catch(() => false)
  if (saved) close()
})

document.getElementById('close').addEventListener('click', close)
document.getElementById('outside').addEventListener('mousedown', close)
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    e.preventDefault()
    close()
  } else if (e.key === 'Tab') {
    document.body.classList.add('keyboard')
  }
})
window.matchMedia('(resolution: 1dppx)').addEventListener('change', render)
