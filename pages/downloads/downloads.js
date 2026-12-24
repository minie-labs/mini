/*
The Downloads page, as Search's: every download kept (js/downloadManager.js), in two cards.

Current downloads: each with the down arrow, its name, a short bar of how much has come and "Downloading ·
76.2 MB of 276.6 MB" (or Paused), and Pause (Resume) and Cancel under it.

Completed: each with a file's outline, its name and a line under it (its site and how long ago), faded when
the file is no longer where it was saved, or saying Failed. A click opens a finished file, it can be dragged
out, the magnifier at its end (while the pointer is on it) shows it in the Finder, and a right-click has
Open, Show in Finder, Copy Address and Remove From List.

Clear list, at the foot, takes away all but those still coming in, and leaves the files where they are. What
it shows is asked of the browser UI (js/miniPages.js), and drawn again as the downloads change.
*/

const currentSection = document.getElementById('current')
const completedSection = document.getElementById('completed')
const currentList = document.getElementById('current-list')
const completedList = document.getElementById('completed-list')
const empty = document.getElementById('empty')
const clear = document.getElementById('clear')

const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8V16"/><path d="M8.75 12.75C8.75 12.75 11.15 16 12 16C12.85 16 15.25 12.75 15.25 12.75"/></svg>'
const FILE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2.5H8C6.3 2.5 5 3.8 5 5.5V18.5C5 20.2 6.3 21.5 8 21.5H16C17.7 21.5 19 20.2 19 18.5V7.5L14 2.5Z"/><path d="M14 2.5V7.5H19"/></svg>'
const FILE_GONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2.5H8C6.3 2.5 5 3.8 5 5.5V13M10 21.5H16C17.7 21.5 19 20.2 19 18.5V7.5L14 2.5Z"/><path d="M14 2.5V7.5H19"/><circle cx="5.5" cy="18.5" r="3" fill="currentColor" stroke="none"/></svg>'
// Pause at the row's right end, as the popover's: two bars; paused, pointed at, a play mark (Resume)
const PAUSE_BUTTON = '<svg viewBox="0 0 24 24" aria-hidden="true"><g class="pause-bars"><path d="M9.5 8V16"/><path d="M14.5 8V16"/></g>' +
  '<path class="play-mark" d="M9.5 7.8V16.2C9.5 16.9 10.3 17.3 10.9 16.9L16.8 12.8C17.3 12.4 17.3 11.6 16.8 11.2L10.9 7.1C10.3 6.7 9.5 7.1 9.5 7.8Z"/></svg>'
const CANCEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8L16 16"/><path d="M16 8L8 16"/></svg>'
const MAGNIFIER = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16L20 20"/></svg>'

let all = []
const rows = {} // path -> row, kept so one coming in only has its line and bar changed

function sizeString (bytes) {
  const prefixes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let size = bytes || 0
  let i = 0
  while (size > 900) { size /= 1024; i++ }
  return (Math.round(size * 10) / 10).toLocaleString() + ' ' + prefixes[i]
}

// how long ago, as Search says it: Just now, 31 sec ago, 19 min ago, 3 h ago, 2 d ago, 1 wk ago
function ago (time) {
  const seconds = Math.floor((Date.now() - time) / 1000)
  if (seconds < 5) return l('timeJustNow')
  if (seconds < 60) return l('timeSecondsAgo').replace('%n', seconds)
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return l('timeMinutesAgo').replace('%n', minutes)
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return l('timeHoursAgo').replace('%n', hours)
  const days = Math.floor(hours / 24)
  if (days < 7) return l('timeDaysAgo').replace('%n', days)
  return l('timeWeeksAgo').replace('%n', Math.floor(days / 7))
}

function makeRow (d) {
  const row = document.createElement('div')
  row.className = 'row'
  row.tabIndex = -1
  row.setAttribute('role', 'listitem')
  row.dataset.path = d.path
  row.innerHTML = '<span class="icon"></span><span class="words"><span class="name"></span><span class="line"></span></span>'
  rows[d.path] = row
  return row
}

function fillCurrent (row, d) {
  row.draggable = false
  row.querySelector('.icon').innerHTML = ARROW
  row.querySelector('.name').textContent = d.name || ''
  row.title = d.name || ''
  const total = d.size && d.size.total
  const received = (d.size && d.size.received) || 0
  const line = row.querySelector('.line')
  if (!line.querySelector('.bar')) {
    line.innerHTML = '<span class="bar"><i></i></span><span class="what"></span>'
  }
  const bar = line.querySelector('.bar')
  bar.classList.toggle('indeterminate', !total && !d.paused)
  bar.querySelector('i').style.width = total ? Math.min(100, received / total * 100) + '%' : ''
  line.querySelector('.what').textContent = (d.paused ? l('downloadPaused') : l('downloadDownloading')) + ' · ' +
    (total ? l('downloadProgress').replace('%r', sizeString(received)).replace('%t', sizeString(total)) : sizeString(received))
  // Cancel, then Pause at the right end
  let buttons = row.querySelector('.buttons')
  if (!buttons) {
    buttons = document.createElement('span')
    buttons.className = 'buttons'
    buttons.innerHTML = '<button class="cancel" tabindex="-1">' + CANCEL + '</button><button class="pause" tabindex="-1">' + PAUSE_BUTTON + '</button>'
    const cancel = buttons.querySelector('.cancel')
    cancel.title = l('downloadCancel')
    cancel.setAttribute('aria-label', l('downloadCancel'))
    row.appendChild(buttons)
  }
  const pause = buttons.querySelector('.pause')
  const pauseLabel = d.paused ? l('downloadResume') : l('downloadPause')
  pause.classList.toggle('paused', !!d.paused)
  pause.title = pauseLabel
  pause.setAttribute('aria-label', pauseLabel)
}

function fillCompleted (row, d) {
  row.querySelector('.buttons')?.remove()
  row.querySelector('.line').replaceChildren()
  row.draggable = d.status === 'completed' && d.exists
  row.classList.toggle('missing', d.status === 'completed' && !d.exists)
  row.classList.toggle('failed', d.status !== 'completed')
  // a file no longer where it was saved: its outline with a small badge in the corner, as Search's
  row.querySelector('.icon').innerHTML = d.status === 'completed' && !d.exists ? FILE_GONE : FILE
  row.querySelector('.name').textContent = d.name || ''
  const site = hostOf(d.url)
  const when = ago(d.finishedAt || d.startedAt || Date.now())
  row.querySelector('.line').textContent = d.status === 'completed'
    ? (site ? site + ' · ' : '') + when
    : l('downloadStateFailed') + ' · ' + when
  row.title = d.status === 'completed' && !d.exists ? (d.name || '') + ' (' + l('downloadMissing') + ')' : (d.name || '')
  // pointed at: Show in Finder (while the file is there) and Remove, as History's rows have it
  let actions = row.querySelector('.actions')
  if (!actions) {
    actions = document.createElement('span')
    actions.className = 'actions'
    const remove = document.createElement('button')
    remove.className = 'remove'
    remove.tabIndex = -1
    remove.textContent = l('historyRemoveShort')
    actions.appendChild(remove)
    row.appendChild(actions)
  }
  let reveal = actions.querySelector('.reveal')
  if (d.status === 'completed' && d.exists && !reveal) {
    reveal = document.createElement('button')
    reveal.className = 'reveal'
    reveal.tabIndex = -1
    reveal.innerHTML = MAGNIFIER
    reveal.setAttribute('aria-label', l('downloadShowInFinder'))
    reveal.title = l('downloadShowInFinder')
    actions.prepend(reveal)
  } else if (!(d.status === 'completed' && d.exists) && reveal) {
    reveal.remove()
  }
}

function draw () {
  const current = all.filter(d => d.status === 'progressing')
  const done = all.filter(d => d.status !== 'progressing')
  const place = function (list, items, fill) {
    const frag = document.createDocumentFragment()
    items.forEach(function (d) {
      const row = rows[d.path] || makeRow(d)
      // moved from Current to Completed: drawn fresh
      if (fill === fillCompleted) row.querySelector('.line').replaceChildren()
      fill(row, d)
      frag.appendChild(row)
    })
    list.replaceChildren(frag)
  }
  place(currentList, current, fillCurrent)
  place(completedList, done, fillCompleted)
  currentSection.hidden = !current.length
  completedSection.hidden = !done.length
  empty.hidden = all.length > 0
  clear.disabled = !done.length
}

async function load () {
  all = await ask('list')
  Object.keys(rows).forEach(p => { if (!all.some(d => d.path === p)) delete rows[p] })
  draw()
}

const byPath = path => all.find(d => d.path === path)

currentList.addEventListener('click', function (e) {
  const row = e.target.closest('.row')
  const d = row && byPath(row.dataset.path)
  if (!d) return
  if (e.target.closest('.pause')) ask(d.paused ? 'resume' : 'pause', { path: d.path })
  else if (e.target.closest('.cancel')) ask('stop', { path: d.path })
})
completedList.addEventListener('click', function (e) {
  const row = e.target.closest('.row')
  const d = row && byPath(row.dataset.path)
  if (!d) return
  if (e.target.closest('.remove')) return ask('remove', { path: d.path })
  if (d.status !== 'completed' || !d.exists) return
  if (e.target.closest('.reveal')) ask('reveal', { path: d.path })
  else ask('open', { path: d.path })
})
completedList.addEventListener('dragstart', function (e) {
  e.preventDefault()
  const row = e.target.closest('.row')
  const d = row && byPath(row.dataset.path)
  if (d && d.status === 'completed' && d.exists) ask('drag', { path: d.path })
})
document.addEventListener('contextmenu', function (e) {
  const row = e.target.closest('.row')
  if (!row) return
  e.preventDefault()
  const d = byPath(row.dataset.path)
  if (d) ask('menu', { path: d.path, url: d.url, status: d.status, exists: d.exists })
})
clear.addEventListener('click', () => ask('clear'))

// ↑ and ↓ go from row to row; Return opens a finished one
document.addEventListener('keydown', function (e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const list = Array.from(document.querySelectorAll('.row'))
    if (!list.length) return
    e.preventDefault()
    const at = list.indexOf(document.activeElement)
    const next = list[at === -1 ? 0 : Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]
    next.focus()
    next.scrollIntoView({ block: 'nearest' })
  } else if (e.key === 'Enter' && document.activeElement && document.activeElement.dataset.path) {
    const d = byPath(document.activeElement.dataset.path)
    if (d && d.status === 'completed' && d.exists) ask('open', { path: d.path })
  }
})

onPageEvent(event => { if (event === 'changed') load() })
document.addEventListener('visibilitychange', () => { if (!document.hidden) load() })
// "31 sec ago", "19 min ago" move on while the page is open: every few seconds in the first minute, then each minute
setInterval(function () {
  if (document.hidden) return
  const fresh = all.some(d => d.status !== 'progressing' && Date.now() - (d.finishedAt || d.startedAt || 0) < 60000)
  if (fresh || Date.now() % 60000 < 5000) draw()
}, 5000)

document.querySelectorAll('[data-string]').forEach(el => { el.textContent = l(el.getAttribute('data-string')) })
load()
