/*
Downloads, as Safari has them.

The downloads button, in the bar beside bookmarks while there are downloads to show: a down arrow in a
circle whose edge fills clockwise in blue as the downloads come in (all of them together; an arc going round
while the size isn't known), the arrow giving a small bounce when one finishes.

A click on it (or ⌥⌘L) opens the popover: each download a row with the file's own icon, its name, and a
line under it (how much of how much has come and about how long is left; its size once done; Failed), with
its own ring and a stop in it while it comes in, or a magnifier that shows it in the Finder once done. A
finished one opens with a click and can be dragged out; a right-click has Open, Show in Finder, Copy Address,
Remove From List and Stop. Clear, at the head, takes away the finished and failed ones. The list stays
until cleared, as Safari's; the button goes once it's empty, unless Settings › Appearance › Buttons in the bar
› Downloads keeps it there (off unless ticked), its popover then saying there are none.

Every download is also kept, across launches, for the Downloads page (pages/downloads, js/miniPages.js):
until removed or cleared there, the newest 500. The popover's own list is this launch's, as Safari's is.

The popover is in the browser UI, which goes above the page while it's open, see-through but for the tabs
and the popover, as the bookmarks' and the extensions' popovers do.
*/

const remoteMenu = require('remoteMenuRenderer.js')
const settings = require('util/settings/settings.js')
const popoverMotion = require('util/popoverMotion.js')
const keybindings = require('keybindings.js')

function sizeString (bytes) {
  const prefixes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let size = bytes
  let i = 0
  while (size > 900) { // "0.9 KB" rather than "949 B"
    size /= 1024
    i++
  }
  return (Math.round(size * 10) / 10) + ' ' + prefixes[i]
}

// about how long is left, in words: "5 seconds left", "2 minutes left"
function timeLeftString (seconds) {
  if (!isFinite(seconds) || seconds <= 0) return ''
  if (seconds < 60) return l('downloadSecondsLeft').replace('%n', Math.max(1, Math.round(seconds)))
  if (seconds < 3600) return l('downloadMinutesLeft').replace('%n', Math.round(seconds / 60))
  return l('downloadHoursLeft').replace('%n', Math.round(seconds / 3600))
}

const RING = 2 * Math.PI * 9.25 // a ring's length (r 9.25 in the 24 grid)
const ARROW = '<g class="downloads-arrow"><path d="M12 7.5V16"/><path d="M8.75 12.75C8.75 12.75 11.15 16 12 16C12.85 16 15.25 12.75 15.25 12.75"/></g>'
const STOP = '<rect class="download-stop-mark" x="9.5" y="9.5" width="5" height="5" rx="1"/>'
// Pause, at the row's right end while one comes in: two bars; paused, the bars stay, and pointed at, a play
// mark shows it resumes (css/downloadManager.css)
const PAUSE_BUTTON = '<svg viewBox="0 0 24 24" aria-hidden="true"><g class="download-pause-bars"><path d="M9.5 8V16"/><path d="M14.5 8V16"/></g>' +
  '<path class="download-play-mark" d="M9.5 7.8V16.2C9.5 16.9 10.3 17.3 10.9 16.9L16.8 12.8C17.3 12.4 17.3 11.6 16.8 11.2L10.9 7.1C10.3 6.7 9.5 7.1 9.5 7.8Z"/></svg>'
const MAGNIFIER = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16L20 20"/></svg>'
const FILE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2.5H8C6.3 2.5 5 3.8 5 5.5V18.5C5 20.2 6.3 21.5 8 21.5H16C17.7 21.5 19 20.2 19 18.5V7.5L14 2.5Z"/><path d="M14 2.5V7.5H19"/></svg>'
function ringSVG (inner) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle class="downloads-track" cx="12" cy="12" r="9.25"/>' +
    '<circle class="downloads-ring" cx="12" cy="12" r="9.25" stroke-dasharray="' + RING.toFixed(2) + '" stroke-dashoffset="' + RING.toFixed(2) + '"/>' +
    inner + '</svg>'
}
// a ring filled to `fraction` (0-1)
function fillRing (ring, fraction) {
  ring.style.strokeDashoffset = (RING * (1 - Math.max(0, Math.min(1, fraction)))).toFixed(2)
}

const downloadManager = {
  items: {}, // path -> { path, name, url, status, size: { received, total }, rate, at }
  order: [], // newest first
  rows: {}, // path -> its row's parts
  icons: {}, // path -> the file's icon (a data URL), once it's there
  button: null,
  popover: null,
  /* ---- the kept list, for the Downloads page ---- */
  kept: null, // newest first: { path, name, url, status, size, startedAt, finishedAt }
  listeners: [],
  onChange: function (fn) {
    downloadManager.listeners.push(fn)
  },
  changed: function () {
    clearTimeout(downloadManager.changing)
    downloadManager.changing = setTimeout(() => downloadManager.listeners.forEach(fn => fn()), 150)
  },
  keptList: function () {
    if (!downloadManager.kept) {
      const saved = settings.get('downloadHistory')
      downloadManager.kept = Array.isArray(saved) ? saved.filter(d => d && d.path) : []
    }
    // one coming in now: as it is now
    return downloadManager.kept.map(d => Object.assign({}, d, downloadManager.items[d.path] ? { status: downloadManager.items[d.path].status, paused: !!downloadManager.items[d.path].paused, size: downloadManager.items[d.path].size, rate: downloadManager.items[d.path].rate } : {}))
  },
  keep: function (item, statusChanged) {
    downloadManager.keptList()
    let kept = downloadManager.kept.find(d => d.path === item.path)
    if (!kept) {
      kept = { path: item.path, startedAt: Date.now() }
      downloadManager.kept.unshift(kept)
      downloadManager.kept.length = Math.min(downloadManager.kept.length, 500)
    }
    Object.assign(kept, { name: item.name, url: item.url || kept.url || '', status: item.status, size: item.size })
    if (item.status !== 'progressing' && !kept.finishedAt) kept.finishedAt = Date.now()
    // saved when it starts and ends, not with every bit that comes in
    if (statusChanged) downloadManager.saveKept()
    downloadManager.changed()
  },
  saveKept: function () {
    settings.set('downloadHistory', downloadManager.kept.map(d => ({ path: d.path, name: d.name, url: d.url, status: d.status === 'progressing' ? 'interrupted' : d.status, size: d.size, startedAt: d.startedAt, finishedAt: d.finishedAt })))
  },
  forget: function (path) {
    downloadManager.keptList()
    downloadManager.kept = downloadManager.kept.filter(d => d.path !== path)
    downloadManager.saveKept()
    downloadManager.changed()
  },
  forgetAll: function () {
    downloadManager.keptList()
    downloadManager.kept = downloadManager.kept.filter(d => downloadManager.items[d.path] && downloadManager.items[d.path].status === 'progressing')
    downloadManager.saveKept()
    downloadManager.changed()
  },

  list: null,
  clearButton: null,

  /* ---- the button ---- */

  buildButton: function () {
    const b = document.createElement('button')
    b.id = 'downloads-button'
    b.className = 'sidebar-button'
    b.tabIndex = -1
    b.hidden = true
    b.setAttribute('aria-label', l('downloads'))
    b.setAttribute('aria-haspopup', 'dialog')
    b.title = l('downloads')
    b.innerHTML = ringSVG(ARROW)
    b.addEventListener('click', function (e) {
      e.stopPropagation()
      downloadManager.toggle()
    })
    const footer = document.getElementById('sidebar-footer')
    footer.insertBefore(b, document.getElementById('bookmarks-menu-button'))
    downloadManager.button = b
  },
  // all the downloads together: shown or not, the ring's fill, going round while a size isn't known
  updateButton: function () {
    const b = downloadManager.button
    if (!b) return
    const all = Object.values(downloadManager.items)
    const active = all.filter(i => i.status === 'progressing')
    b.hidden = all.length === 0 && settings.get('showDownloadsButton') !== true
    const unknown = active.some(i => !i.size.total)
    b.classList.toggle('downloading', active.length > 0)
    b.classList.toggle('indeterminate', active.length > 0 && unknown)
    let fraction = 1
    if (active.length && !unknown) {
      const total = active.reduce((n, i) => n + i.size.total, 0)
      const received = active.reduce((n, i) => n + Math.min(i.size.received, i.size.total), 0)
      fraction = total ? received / total : 0
    }
    fillRing(b.querySelector('.downloads-ring'), fraction)
    b.title = active.length && !unknown ? l('downloads') + ' · ' + Math.round(fraction * 100) + '%' : l('downloads')
    if (!all.length) downloadManager.close()
  },
  // one finished: the ring whole a moment, the arrow's bounce
  bounce: function () {
    const b = downloadManager.button
    if (!b) return
    b.classList.remove('done')
    void b.offsetWidth
    b.classList.add('done')
    setTimeout(() => b.classList.remove('done'), 900)
  },

  /* ---- the popover ---- */

  buildPopover: function () {
    const p = document.createElement('div')
    p.id = 'downloads-popover'
    p.hidden = true
    p.setAttribute('role', 'dialog')
    p.setAttribute('aria-label', l('downloads'))
    const head = document.createElement('div')
    head.className = 'downloads-popover-head'
    const title = document.createElement('span')
    title.className = 'downloads-popover-title'
    title.textContent = l('downloads')
    const clear = document.createElement('button')
    clear.type = 'button'
    clear.className = 'downloads-popover-clear'
    clear.textContent = l('downloadsClear')
    clear.addEventListener('click', () => downloadManager.clear())
    head.append(title, clear)
    const list = document.createElement('div')
    list.className = 'downloads-popover-list has-thin-scrollbar'
    list.setAttribute('role', 'list')
    list.tabIndex = -1
    // the whole list, every download kept, on the Downloads page
    const all = document.createElement('button')
    all.type = 'button'
    all.className = 'downloads-popover-all'
    all.textContent = l('downloadsShowAll')
    all.addEventListener('click', function () {
      downloadManager.close()
      require('browserUI.js').openDownloads()
    })
    // nothing to show (the button kept in the bar with no downloads): says so
    const empty = document.createElement('div')
    empty.className = 'downloads-popover-empty'
    const emptyTitle = document.createElement('div')
    emptyTitle.className = 'downloads-popover-empty-title'
    emptyTitle.textContent = l('downloadsEmpty')
    const emptySub = document.createElement('div')
    emptySub.className = 'downloads-popover-empty-sub'
    emptySub.textContent = l('downloadsEmptySub')
    empty.append(emptyTitle, emptySub)
    p.append(head, list, empty, all)
    downloadManager.empty = empty
    document.body.appendChild(p)
    downloadManager.popover = p
    downloadManager.list = list
    downloadManager.clearButton = clear

    // the keys while it's open: Escape puts it away, the arrows go from row to row, Return opens one
    document.addEventListener('keydown', function (e) {
      if (!downloadManager.isOpen()) return
      if (e.key === 'Escape') {
        downloadManager.close()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const rows = Array.from(list.querySelectorAll('.download-row'))
        const at = rows.indexOf(document.activeElement)
        const next = rows[at === -1 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]
        if (next) next.focus()
      } else if (e.key === 'Enter' && document.activeElement && document.activeElement.dataset.path) {
        downloadManager.openFile(document.activeElement.dataset.path)
      }
    })
    // a click anywhere else, the window going to the back, or another popover opening puts it away
    document.addEventListener('mousedown', function (e) {
      if (downloadManager.isOpen() && !p.contains(e.target) && !downloadManager.button.contains(e.target)) downloadManager.close()
    }, true)
    window.addEventListener('blur', () => downloadManager.close())
    document.addEventListener('mini-popover-open', e => { if (e.detail !== 'downloads') downloadManager.close() })
    window.addEventListener('resize', () => downloadManager.isOpen() && downloadManager.place())
    // the layout changing (across the top, down a side) moves the button: the popover goes with it
    new MutationObserver(() => downloadManager.isOpen() && downloadManager.place()).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  },
  isOpen: function () {
    const p = downloadManager.popover
    return !!p && !p.hidden && p.dataset.closing !== '1'
  },
  toggle: function () {
    downloadManager.isOpen() ? downloadManager.close() : downloadManager.open()
  },
  open: function () {
    const p = downloadManager.popover
    if (!p || downloadManager.isOpen()) return
    const again = p.dataset.closing === '1'
    delete p.dataset.closing
    document.dispatchEvent(new CustomEvent('mini-popover-open', { detail: 'downloads' }))
    downloadManager.button.classList.add('open')
    if (again) {
      popoverMotion.show(p)
      return
    }
    // laid out unseen until the browser is above the page, then shown
    document.body.classList.add('downloads-live')
    p.style.visibility = 'hidden'
    p.hidden = false
    downloadManager.redrawAll()
    downloadManager.place()
    ipc.invoke('raiseBrowserUI', 'downloads').then(function () {
      p.style.visibility = ''
      if (p.dataset.closing === '1' || !downloadManager.button.classList.contains('open')) return
      downloadManager.list.focus({ preventScroll: true })
      popoverMotion.show(p)
    })
  },
  close: function () {
    const p = downloadManager.popover
    if (!p || p.hidden || p.dataset.closing === '1') return
    if (downloadManager.button) downloadManager.button.classList.remove('open')
    p.dataset.closing = '1'
    popoverMotion.hide(p).then(function (hidden) {
      if (!hidden || p.dataset.closing !== '1') return
      delete p.dataset.closing
      ipc.invoke('lowerBrowserUI', 'downloads').then(function () {
        if (p.hidden) document.body.classList.remove('downloads-live')
      })
    })
  },
  // its arrow at the button: out to the side of a column, its foot level with the button's; below it across the top
  place: function () {
    const p = downloadManager.popover
    const a = require('util/anchorRect.js')(downloadManager.button)
    const w = p.offsetWidth
    const h = p.offsetHeight
    let side = 'right'
    if (document.body.classList.contains('tabs-top')) side = 'below'
    else if (document.body.classList.contains('tabs-right')) side = 'left'
    let left, top
    if (side === 'below') {
      left = Math.max(8, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - 8))
      top = a.bottom + 10
      p.style.setProperty('--arrow-x', Math.round(a.left + a.width / 2 - left) + 'px')
    } else {
      left = side === 'right' ? a.right + 12 : a.left - w - 12
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
      top = Math.max(8, Math.min(a.bottom + 8 - h, window.innerHeight - h - 8))
      p.style.setProperty('--arrow-y', Math.round(a.top + a.height / 2 - top) + 'px')
    }
    p.style.left = Math.round(left) + 'px'
    p.style.top = Math.round(top) + 'px'
    p.classList.remove('below', 'right', 'left')
    p.classList.add(side)
  },

  /* ---- the rows ---- */

  makeRow: function (path) {
    const row = document.createElement('div')
    row.className = 'download-row'
    row.setAttribute('role', 'listitem')
    row.tabIndex = -1
    row.draggable = true
    row.dataset.path = path
    const icon = document.createElement('span')
    icon.className = 'download-icon'
    const words = document.createElement('span')
    words.className = 'download-words'
    const name = document.createElement('span')
    name.className = 'download-name'
    const line = document.createElement('span')
    line.className = 'download-line'
    words.append(name, line)
    const action = document.createElement('button')
    action.type = 'button'
    action.className = 'download-action'
    action.tabIndex = -1
    const pause = document.createElement('button')
    pause.type = 'button'
    pause.className = 'download-pause'
    pause.tabIndex = -1
    pause.innerHTML = PAUSE_BUTTON
    row.append(icon, words, action, pause)

    row.addEventListener('click', function (e) {
      if (e.target.closest('.download-action, .download-pause')) return
      downloadManager.openFile(path)
    })
    row.addEventListener('dragstart', function (e) {
      e.preventDefault()
      if (downloadManager.items[path]?.status === 'completed') ipc.invoke('startFileDrag', path)
    })
    row.addEventListener('contextmenu', function (e) {
      e.preventDefault()
      downloadManager.menu(path)
    })
    action.addEventListener('click', function (e) {
      e.stopPropagation()
      const item = downloadManager.items[path]
      if (!item) return
      if (item.status === 'progressing') {
        ipc.send('cancelDownload', path)
      } else if (item.status === 'completed') {
        ipc.invoke('showItemInFolder', path)
      }
    })
    pause.addEventListener('click', function (e) {
      e.stopPropagation()
      const item = downloadManager.items[path]
      if (!item || item.status !== 'progressing') return
      ipc.send(item.paused ? 'resumeDownload' : 'pauseDownload', path)
    })
    downloadManager.rows[path] = { row, icon, name, line, action, pause, kind: null }
    return row
  },
  drawRow: function (path) {
    const item = downloadManager.items[path]
    const parts = downloadManager.rows[path]
    if (!item || !parts) return
    parts.row.classList.toggle('failed', item.status === 'interrupted')
    parts.row.classList.toggle('done', item.status === 'completed')
    parts.name.textContent = item.name || ''
    parts.row.title = item.name || ''

    // the file's own icon once it's done (a generic page until then)
    const iconURL = downloadManager.icons[path]
    if (iconURL && !parts.icon.querySelector('img')) {
      const img = document.createElement('img')
      img.src = iconURL
      img.alt = ''
      parts.icon.replaceChildren(img)
    } else if (!iconURL && !parts.icon.firstChild) {
      parts.icon.innerHTML = FILE
    }

    // Pause or Resume while it comes in; none once it's done
    const coming = item.status === 'progressing'
    parts.pause.hidden = !coming
    parts.pause.classList.toggle('paused', coming && !!item.paused)
    const pauseLabel = item.paused ? l('downloadResume') : l('downloadPause')
    if (parts.pause.title !== pauseLabel) {
      parts.pause.title = pauseLabel
      parts.pause.setAttribute('aria-label', pauseLabel)
    }
    if (item.status === 'progressing') {
      const total = item.size.total
      const got = sizeString(item.size.received)
      const left = total && item.rate > 0 ? timeLeftString((total - item.size.received) / item.rate) : ''
      parts.line.textContent = (item.paused ? l('downloadPaused') + ' · ' : '') + (total
        ? l('downloadProgress').replace('%r', got).replace('%t', sizeString(total)) + (left && !item.paused ? ' · ' + left : '')
        : got)
      if (parts.kind !== 'stop') {
        parts.kind = 'stop'
        parts.action.innerHTML = ringSVG(STOP)
        parts.action.title = l('downloadCancel')
        parts.action.setAttribute('aria-label', l('downloadCancel'))
      }
      parts.action.classList.toggle('indeterminate', !total && !item.paused)
      parts.action.classList.add('downloading')
      fillRing(parts.action.querySelector('.downloads-ring'), total ? item.size.received / total : 0)
    } else if (item.status === 'completed') {
      parts.line.textContent = sizeString(item.size.total || item.size.received)
      if (parts.kind !== 'reveal') {
        parts.kind = 'reveal'
        parts.action.innerHTML = MAGNIFIER
        parts.action.classList.remove('downloading', 'indeterminate')
        parts.action.title = l('downloadShowInFinder')
        parts.action.setAttribute('aria-label', l('downloadShowInFinder'))
      }
    } else {
      parts.line.textContent = l('downloadStateFailed')
      parts.kind = 'none'
      parts.action.replaceChildren()
      parts.action.classList.remove('downloading', 'indeterminate')
    }
  },
  redrawAll: function () {
    const list = downloadManager.list
    if (!list) return
    const wanted = downloadManager.order.filter(p => downloadManager.items[p])
    wanted.forEach(function (path, i) {
      const row = downloadManager.rows[path] ? downloadManager.rows[path].row : downloadManager.makeRow(path)
      if (list.children[i] !== row) list.insertBefore(row, list.children[i] || null)
      downloadManager.drawRow(path)
    })
    Array.from(list.children).forEach(row => { if (!wanted.includes(row.dataset.path)) row.remove() })
    if (downloadManager.empty) {
      downloadManager.empty.hidden = wanted.length > 0
      list.hidden = wanted.length === 0
    }
    downloadManager.clearButton.disabled = !Object.values(downloadManager.items).some(i => i.status !== 'progressing')
  },
  menu: function (path) {
    const item = downloadManager.items[path]
    if (!item) return
    const done = item.status === 'completed'
    remoteMenu.open([
      [
        { label: l('downloadOpen'), enabled: done, click: () => downloadManager.openFile(path) },
        { label: l('downloadShowInFinder'), enabled: done, click: () => ipc.invoke('showItemInFolder', path) }
      ],
      [
        { label: l('downloadCopyAddress'), enabled: !!item.url, click: () => ipc.send('clipboardWriteItem', { 'text/plain': item.url }) }
      ],
      [
        item.status === 'progressing'
          ? { label: l('downloadStop'), click: () => ipc.send('cancelDownload', path) }
          : { label: l('downloadRemove'), click: () => downloadManager.remove(path) }
      ]
    ])
  },
  openFile: function (path) {
    if (downloadManager.items[path]?.status === 'completed') {
      electron.shell.openPath(path)
      downloadManager.close()
    }
  },
  remove: function (path) {
    delete downloadManager.items[path]
    delete downloadManager.icons[path]
    if (downloadManager.rows[path]) downloadManager.rows[path].row.remove()
    delete downloadManager.rows[path]
    downloadManager.order = downloadManager.order.filter(p => p !== path)
    downloadManager.redrawAll()
    downloadManager.updateButton()
  },
  // the finished and failed ones taken away; the ones still coming in stay
  clear: function () {
    Object.values(downloadManager.items).filter(i => i.status !== 'progressing').forEach(i => downloadManager.remove(i.path))
  },

  /* ---- from the main process ---- */

  received: function (info) {
    if (!info.path) {
      // where it's saved isn't chosen yet
      return
    }
    if (info.status === 'cancelled') {
      downloadManager.remove(info.path)
      downloadManager.forget(info.path)
      return
    }
    const was = downloadManager.items[info.path]
    const now = Date.now()
    const item = Object.assign({}, was || {}, info)
    // how fast it's coming, smoothed, for the time left
    if (was && info.status === 'progressing' && now > was.at) {
      const rate = (info.size.received - was.size.received) / ((now - was.at) / 1000)
      item.rate = was.rate ? was.rate * 0.7 + rate * 0.3 : rate
    }
    item.at = now
    downloadManager.items[info.path] = item
    if (!was) downloadManager.order.unshift(info.path)
    downloadManager.keep(item, !was || was.status !== info.status)

    if (info.status === 'completed' && (!was || was.status !== 'completed')) {
      downloadManager.bounce()
      ipc.invoke('downloadFileIcon', info.path).then(function (url) {
        if (url && downloadManager.items[info.path]) {
          downloadManager.icons[info.path] = url
          if (downloadManager.rows[info.path]) downloadManager.rows[info.path].icon.replaceChildren()
          downloadManager.drawRow(info.path)
        }
      })
    }
    if (downloadManager.isOpen()) {
      if (!was) {
        downloadManager.redrawAll()
        downloadManager.place()
      } else {
        downloadManager.drawRow(info.path)
        downloadManager.clearButton.disabled = !Object.values(downloadManager.items).some(i => i.status !== 'progressing')
      }
    }
    downloadManager.updateButton()
  },

  initialize: function () {
    downloadManager.buildButton()
    downloadManager.buildPopover()
    ipc.on('download-info', (e, info) => downloadManager.received(info))
    // Safari's: ⌥⌘L shows the downloads (Settings › Keyboard & Mouse)
    keybindings.defineShortcut('downloadsPopover', function () {
      if (Object.keys(downloadManager.items).length || settings.get('showDownloadsButton') === true) downloadManager.toggle()
    })
    // kept in the bar or not, as the setting changes
    settings.listen('showDownloadsButton', () => downloadManager.updateButton())
  }
}

module.exports = downloadManager
