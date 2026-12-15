/*
The Bookmarks page: what's in it and everything done in it is asked of the browser UI (js/bookmarksPage.js,
through js/preload/bookmarksPage.js), and drawn again whenever the bookmarks change, here or elsewhere.

The list: the bookmarks at the top, then the folders, each with its own bookmarks and folders indented
under it, folding away with a click (remembered). Typing in the field finds bookmarks by title or address,
wherever they are, as one list. A click opens a bookmark in this tab (⌘-click, in a new one in the
background); a right-click gives its menu; dragging one onto a folder moves it there. ↑ and ↓ go from row
to row, Return opens or folds, ⌘F finds.
*/

const list = document.getElementById('list')
const find = document.getElementById('find')
const count = document.getElementById('count')

/* ---- asking the browser ---- */

let nextRequest = 0
const waiting = {}

function ask (op, arg) {
  const requestId = ++nextRequest
  return new Promise(function (resolve, reject) {
    waiting[requestId] = { resolve, reject }
    window.postMessage({ message: 'bookmarksRequest', requestId, op, arg }, location.href)
  })
}

window.addEventListener('message', function (e) {
  if (e.origin !== location.origin || !e.data || e.data.message !== 'bookmarksEvent') return
  const { event, data } = e.data
  if (event === 'result') {
    const request = waiting[data.requestId]
    if (!request) return
    delete waiting[data.requestId]
    data.error ? request.reject(new Error(data.error)) : request.resolve(data.result)
  } else if (event === 'changed') {
    load()
  } else if (event === 'edit') {
    startEdit(data)
  } else if (event === 'notice') {
    notice(data)
  }
})

/* ---- what's shown ---- */

let state = { bookmarks: [], folders: [], closed: [] }
const icons = {} // url -> data URL, or null (asked, none)
let editing = null // { key, done } while a row is renamed in place
let pendingEdit = null // a row to rename once it's drawn (a new folder)

function hostOf (url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch (e) {
    return ''
  }
}

function svg (markup, className) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  el.setAttribute('viewBox', '0 0 24 24')
  el.setAttribute('aria-hidden', 'true')
  el.setAttribute('class', className)
  el.innerHTML = markup
  return el
}

function markFor (url) {
  const icon = icons[url]
  if (icon) {
    const img = document.createElement('img')
    img.className = 'mark'
    img.src = icon
    img.alt = ''
    // one the page can't draw after all: the letter instead
    img.onerror = function () {
      icons[url] = null
      img.replaceWith(letterFor(url))
    }
    return img
  }
  return letterFor(url)
}

function letterFor (url) {
  const tile = document.createElement('span')
  tile.className = 'mark letter'
  tile.textContent = (hostOf(url) || url).charAt(0) || '·'
  return tile
}

function bookmarkRow (bookmark, depth, where) {
  const row = document.createElement('div')
  row.className = 'row bookmark'
  row.setAttribute('role', 'treeitem')
  row.dataset.url = bookmark.url
  row.dataset.key = 'b:' + bookmark.url
  row.style.setProperty('--depth', depth)
  row.title = bookmark.url
  row.draggable = true
  row.appendChild(markFor(bookmark.url))
  const name = document.createElement('span')
  name.className = 'name'
  name.textContent = bookmark.title || bookmark.url
  row.appendChild(name)
  if (where) {
    const folder = document.createElement('span')
    folder.className = 'where'
    folder.textContent = where
    row.appendChild(folder)
  }
  return row
}

function folderRow (folder, depth, tally) {
  const open = !state.closed.includes(folder.id)
  const row = document.createElement('div')
  row.className = 'row folder' + (open ? '' : ' closed')
  row.setAttribute('role', 'treeitem')
  row.setAttribute('aria-expanded', open)
  row.dataset.folder = folder.id
  row.dataset.key = 'f:' + folder.id
  row.style.setProperty('--depth', depth)
  row.draggable = true
  row.appendChild(svg('<path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9"/>', 'chevron'))
  row.appendChild(svg('<path d="M13.67 6.49H16C18.83 6.49 20.24 6.49 21.12 7.37C22 8.25 22 9.67 22 12.49V14.5C22 17.33 22 18.74 21.12 19.62C20.24 20.5 18.83 20.5 16 20.5H8C5.17 20.5 3.76 20.5 2.88 19.62C2 18.74 2 17.33 2 14.5V8.99C2 6.65 2 5.49 2.62 4.68C2.78 4.47 2.97 4.28 3.18 4.12C3.99 3.5 5.15 3.5 7.49 3.5C8.17 3.5 8.5 3.5 8.81 3.6C8.9 3.63 8.98 3.67 9.06 3.71C9.35 3.85 9.59 4.09 10.07 4.56L10.85 5.33C11.43 5.91 11.71 6.19 12.08 6.34C12.45 6.49 12.85 6.49 13.67 6.49Z"/>', 'folder-mark'))
  const name = document.createElement('span')
  name.className = 'name'
  name.textContent = folder.name
  row.appendChild(name)
  const number = document.createElement('span')
  number.className = 'tally'
  number.textContent = tally
  row.appendChild(number)
  return row
}

// how many bookmarks a folder holds, the folders inside it counted in
function tallyOf (id) {
  const inside = [id]
  for (let i = 0; i < inside.length; i++) {
    state.folders.forEach(f => { if (f.parent === inside[i]) inside.push(f.id) })
  }
  return state.bookmarks.filter(b => inside.includes(b.folder)).length
}

function draw () {
  const selectedKey = (list.querySelector('.row.selected') || {}).dataset?.key
  const scroll = list.scrollTop
  list.textContent = ''
  const text = find.value.trim().toLowerCase()

  if (state.bookmarks.length === 0 && state.folders.length === 0) {
    list.innerHTML = '<div class="empty"><strong></strong><span></span></div>'
    list.querySelector('strong').textContent = l('bookmarksEmpty')
    list.querySelector('span').textContent = l('bookmarksEmptySub')
  } else if (text) {
    // found anywhere, as one list, with the folder each is in
    const words = text.split(/\s+/)
    const found = state.bookmarks.filter(b => words.every(w => (b.title + ' ' + b.url).toLowerCase().includes(w)))
    if (found.length === 0) {
      list.innerHTML = '<div class="empty"></div>'
      list.firstChild.textContent = l('bookmarksNoMatch')
    }
    found.forEach(function (b) {
      const folder = state.folders.find(f => f.id === b.folder)
      list.appendChild(bookmarkRow(b, 0, folder ? folder.name : ''))
    })
  } else {
    const drawIn = function (parent, depth) {
      state.bookmarks.filter(b => (b.folder || null) === parent).forEach(b => list.appendChild(bookmarkRow(b, depth)))
      state.folders.filter(f => (f.parent || null) === parent).forEach(function (f) {
        list.appendChild(folderRow(f, depth, tallyOf(f.id)))
        if (!state.closed.includes(f.id)) drawIn(f.id, depth + 1)
      })
    }
    drawIn(null, 0)
  }

  const n = state.bookmarks.length
  count.textContent = noticeText || (n === 1 ? l('bookmarksCountOne') : l('bookmarksCount').replace('%n', n))
  list.scrollTop = scroll
  if (selectedKey) select(list.querySelector('.row[data-key="' + CSS.escape(selectedKey) + '"]'), false)
  if (pendingEdit) {
    const edit = pendingEdit
    pendingEdit = null
    startEdit(edit)
  }
  fetchIcons()
}

// asked again whenever anything changes; while a row is being renamed, only once that's done (drawn now,
// it would take the field away mid-word)
let staleWhileEditing = false
async function load () {
  if (editing) {
    staleWhileEditing = true
    return
  }
  let fresh
  try {
    fresh = await ask('list')
  } catch (e) {
    return
  }
  state = fresh
  if (editing) {
    staleWhileEditing = true
    return
  }
  draw()
}

// the sites' icons, a few at a time, for the bookmarks that haven't one yet
let fetchingIcons = false
async function fetchIcons () {
  if (fetchingIcons) return
  fetchingIcons = true
  try {
    let wanted
    while ((wanted = state.bookmarks.map(b => b.url).filter(u => !(u in icons)).slice(0, 40)).length > 0) {
      const found = await ask('icons', wanted)
      wanted.forEach((u, i) => { icons[u] = found[i] || null })
      // the rows with a new icon
      wanted.forEach(function (u) {
        if (!icons[u]) return
        list.querySelectorAll('.row.bookmark').forEach(function (row) {
          if (row.dataset.url === u) {
            const mark = row.querySelector('.mark')
            if (mark && mark.classList.contains('letter')) mark.replaceWith(markFor(u))
          }
        })
      })
    }
  } catch (e) {} finally {
    fetchingIcons = false
  }
}

/* ---- choosing, opening, folding ---- */

function rows () {
  return Array.from(list.querySelectorAll('.row'))
}

function select (row, scroll = true) {
  list.querySelectorAll('.row.selected').forEach(r => r.classList.remove('selected'))
  if (!row) return
  row.classList.add('selected')
  if (scroll) row.scrollIntoView({ block: 'nearest' })
}

function toggle (row) {
  const id = row.dataset.folder
  const open = state.closed.includes(id)
  state.closed = open ? state.closed.filter(f => f !== id) : state.closed.concat(id)
  ask('setOpen', { id, open })
  draw()
}

function activate (row, e) {
  if (row.classList.contains('folder')) {
    toggle(row)
  } else {
    ask('open', { url: row.dataset.url, how: e && (e.metaKey || e.ctrlKey) ? 'background' : 'here' })
  }
}

list.addEventListener('click', function (e) {
  const row = e.target.closest('.row')
  if (!row || e.target.tagName === 'INPUT') return
  select(row, false)
  activate(row, e)
})

list.addEventListener('contextmenu', function (e) {
  const row = e.target.closest('.row')
  if (!row || e.target.tagName === 'INPUT') return
  e.preventDefault()
  select(row, false)
  if (row.classList.contains('folder')) {
    ask('folderMenu', { id: row.dataset.folder })
  } else {
    const bookmark = state.bookmarks.find(b => b.url === row.dataset.url)
    ask('bookmarkMenu', { url: row.dataset.url, folder: bookmark ? bookmark.folder : null })
  }
})

document.addEventListener('keydown', function (e) {
  if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
    e.preventDefault()
    find.focus()
    find.select()
    return
  }
  if (editing) return
  const all = rows()
  const current = list.querySelector('.row.selected')
  const at = all.indexOf(current)
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const next = all[Math.max(0, Math.min(all.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]
    select(next)
  } else if (e.key === 'Enter' && current) {
    e.preventDefault()
    activate(current, e)
  } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && current && current.classList.contains('folder') && document.activeElement !== find) {
    const closed = current.classList.contains('closed')
    if ((e.key === 'ArrowRight') === closed) toggle(current)
  } else if (e.key === 'Escape' && find.value) {
    find.value = ''
    draw()
  }
})

find.addEventListener('input', function () {
  draw()
  select(rows()[0], false)
})

/* ---- renaming in place ---- */

function startEdit ({ url, field, folder }) {
  const key = folder ? 'f:' + folder : 'b:' + url
  const row = list.querySelector('.row[data-key="' + CSS.escape(key) + '"]')
  if (!row) {
    if (folder) pendingEdit = { folder }
    return
  }
  const name = row.querySelector('.name')
  const input = document.createElement('input')
  input.spellcheck = false
  const bookmark = !folder && state.bookmarks.find(b => b.url === url)
  input.value = folder ? (state.folders.find(f => f.id === folder) || {}).name || '' : field === 'url' ? url : (bookmark && bookmark.title) || ''
  name.replaceWith(input)
  row.draggable = false
  select(row)
  input.focus()
  input.select()
  let finished = false
  const done = async function (save) {
    if (finished) return
    finished = true
    const value = input.value.trim()
    if (save && value) {
      if (folder) await ask('renameFolder', { id: folder, name: value })
      else if (field === 'url') await ask('editAddress', { url, newURL: value })
      else await ask('rename', { url, title: value })
    }
    editing = null
    staleWhileEditing = false
    load()
  }
  editing = { key, done }
  input.addEventListener('keydown', function (e) {
    e.stopPropagation()
    if (e.key === 'Enter') done(true)
    if (e.key === 'Escape') done(false)
  })
  input.addEventListener('blur', () => done(true))
}

/* ---- moving by dragging ---- */

let dragged = null
list.addEventListener('dragstart', function (e) {
  const row = e.target.closest('.row')
  if (!row) return
  dragged = row.dataset.folder ? { folder: row.dataset.folder } : { url: row.dataset.url }
  e.dataTransfer.effectAllowed = 'move'
  if (dragged.url) e.dataTransfer.setData('text/uri-list', dragged.url)
})
list.addEventListener('dragend', function () {
  dragged = null
  list.querySelectorAll('.drop-target').forEach(r => r.classList.remove('drop-target'))
})
list.addEventListener('dragover', function (e) {
  if (!dragged) return
  e.preventDefault()
  const target = e.target.closest('.row.folder')
  list.querySelectorAll('.drop-target').forEach(r => { if (r !== target) r.classList.remove('drop-target') })
  if (target && target.dataset.folder !== dragged.folder) target.classList.add('drop-target')
})
list.addEventListener('drop', function (e) {
  if (!dragged) return
  e.preventDefault()
  const target = e.target.closest('.row.folder')
  // onto a folder: into it; anywhere else in the list: out to the top
  const into = target ? target.dataset.folder : null
  if (dragged.url) ask('move', { url: dragged.url, folder: into })
  else if (dragged.folder !== into) ask('moveFolder', { id: dragged.folder, parent: into })
  dragged = null
})

/* ---- the foot ---- */

document.getElementById('bring-in').addEventListener('click', () => ask('bringInMenu'))
document.getElementById('from-file').addEventListener('click', () => ask('file'))
document.getElementById('export').addEventListener('click', () => ask('export'))
document.getElementById('new-folder').addEventListener('click', async function () {
  find.value = ''
  const id = await ask('newFolder')
  pendingEdit = { folder: id }
  load()
})

// a word on what was brought in, where the count is, for a few seconds (whatever is drawn meanwhile)
let noticeTimer = null
let noticeText = ''
function notice (text) {
  clearTimeout(noticeTimer)
  noticeText = text
  count.textContent = text
  noticeTimer = setTimeout(function () {
    noticeText = ''
    draw()
  }, 5000)
}

/* ---- starting ---- */

document.title = l('bookmarksPageTitle')
document.querySelectorAll('[data-string]').forEach(el => { el.textContent = l(el.getAttribute('data-string')) })
find.placeholder = l('bookmarksSearch')
// changes made elsewhere (the star, the bookmarks button) are seen on coming back
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) load()
})
window.addEventListener('focus', load)
load()
