/*
Share a Tab's own page: the tabs main/screenShare.js gives it, the one picked marked, and its answer sent back
(a tab's id, or none). One not open yet (never loaded since Mini started) can't be shared, and shows so. The
card sits over the middle of the page that asked.
*/
const { ipcRenderer } = require('electron')

const card = document.getElementById('card')
const list = document.getElementById('tabs')
const shareButton = document.getElementById('share')
const cancelButton = document.getElementById('cancel')

let tabs = []
let chosen = null
let answered = true

function hostOf (url) {
  try {
    const u = new URL(url)
    return u.protocol === 'mini:' ? '' : u.hostname.replace(/^www\./, '')
  } catch (e) {
    return ''
  }
}

function choose (id) {
  chosen = id
  list.querySelectorAll('.tab').forEach(row => {
    const on = row.dataset.id === id
    row.classList.toggle('chosen', on)
    row.setAttribute('aria-selected', String(on))
    if (on) row.scrollIntoView({ block: 'nearest' })
  })
  shareButton.disabled = !chosen
}

function answer (id) {
  if (answered) return
  answered = true
  document.body.classList.add('leaving')
  setTimeout(function () {
    ipcRenderer.send('screenShareTab', id || null)
    card.hidden = true
    document.body.classList.remove('shown', 'leaving')
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 120)
}

ipcRenderer.on('screenShareTabs', function (e, data) {
  document.documentElement.classList.toggle('dark', !!data.dark)
  document.getElementById('title').textContent = data.strings.title
  shareButton.textContent = data.strings.share
  cancelButton.textContent = data.strings.cancel
  tabs = data.tabs || []
  list.replaceChildren()
  tabs.forEach(function (tab) {
    const row = document.createElement('div')
    row.className = 'tab' + (tab.loaded ? '' : ' off')
    row.dataset.id = tab.id
    row.setAttribute('role', 'option')

    const icon = document.createElement('div')
    icon.className = 'icon'
    const host = hostOf(tab.url)
    if (tab.favicon) {
      const img = document.createElement('img')
      img.src = tab.favicon
      img.onerror = () => { icon.textContent = (host || tab.title || '?').charAt(0) }
      icon.appendChild(img)
    } else {
      icon.textContent = (host || tab.title || '?').charAt(0)
    }

    const words = document.createElement('div')
    words.className = 'words'
    const name = document.createElement('div')
    name.className = 'name'
    name.textContent = tab.title || host || tab.url
    const under = document.createElement('div')
    under.className = 'host'
    under.textContent = tab.loaded ? host : data.strings.notLoaded
    words.append(name, under)

    row.append(icon, words)
    if (tab.current) {
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.textContent = data.strings.thisTab
      row.appendChild(badge)
    }
    if (tab.loaded) {
      row.addEventListener('click', () => choose(tab.id))
      row.addEventListener('dblclick', () => answer(tab.id))
    }
    list.appendChild(row)
  })

  // over the middle of the page that asked
  const page = data.page || { x: 0, y: 0, width: innerWidth, height: innerHeight }
  card.hidden = false
  const width = card.offsetWidth
  const height = card.offsetHeight
  card.style.left = Math.max(16, Math.round(page.x + (page.width - width) / 2)) + 'px'
  card.style.top = Math.max(16, Math.round(page.y + (page.height - height) / 2)) + 'px'

  // the first tab other than the one asking, as it's the one most often meant
  const first = tabs.find(t => t.loaded && !t.current) || tabs.find(t => t.loaded)
  choose(first ? first.id : null)
  answered = false
  document.body.classList.remove('leaving')
  document.body.classList.add('shown')
  list.focus()
})

ipcRenderer.on('screenShareTabsHide', function () {
  answered = true
  card.hidden = true
  document.body.classList.remove('shown', 'leaving')
})

shareButton.addEventListener('click', () => chosen && answer(chosen))
cancelButton.addEventListener('click', () => answer(null))
document.getElementById('scrim').addEventListener('click', () => answer(null))

document.addEventListener('keydown', function (e) {
  if (e.key === 'Tab') document.body.classList.add('keyboard')
  if (e.key === 'Escape') {
    answer(null)
  } else if (e.key === 'Enter' && chosen && document.activeElement !== cancelButton) {
    e.preventDefault()
    answer(chosen)
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const open = tabs.filter(t => t.loaded)
    const at = open.findIndex(t => t.id === chosen)
    const next = open[Math.max(0, Math.min(open.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]
    if (next) choose(next.id)
  }
})
document.addEventListener('mousedown', () => document.body.classList.remove('keyboard'))
