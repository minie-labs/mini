/*
The bookmarks button, at the foot of the column by extensions (across the top, between extensions and
settings), as Search has it: a popover beside the button, its arrow at it, of every bookmark with its site's
icon, in the Bookmarks page's order, in a list of a fixed height that scrolls (its folders at the end, each
with a chevron and how many it holds, opened and closed in place); under the list, Add This Page (or Remove
This Page, when it's one of them) and Manage Bookmarks…, which opens the Bookmarks page (pages/bookmarks),
as a right-click or a double-click on the button does. A bookmark picked opens in the current tab; with ⌘
(or the middle button), in a new tab behind it.

The popover is in the browser UI, which goes above the page while it's open, see-through but for the tabs
and the popover, as the extensions' popover does (js/navbar/extensionActions.js).
*/

const bookmarks = require('bookmarks.js')
const searchbar = require('searchbar/searchbar.js')
const icons = require('util/icons.js')
const popoverMotion = require('util/popoverMotion.js')

// Search's: 280pt across; the list at most 360pt tall, 28pt a row
const listHeight = 360

let popover = null
let list = null
let actions = null
// the folders opened in the popover, for as long as Mini is open (closed at first, as in Search)
const openFolders = new Set()
// the sites' icons already found (url -> data URL, or null for none)
const iconCache = new Map()

function svg (name) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons.drawing(name) + '</svg>'
}

function hostOf (url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch (e) {
    return ''
  }
}

// a site without an icon: its first letter, on a grey tile
function letterFor (url) {
  const tile = document.createElement('span')
  tile.className = 'bookmarks-popover-mark letter'
  tile.textContent = (hostOf(url) || url).charAt(0) || '·'
  return tile
}

function markFor (url) {
  const icon = iconCache.get(url)
  if (!icon) {
    return letterFor(url)
  }
  const img = document.createElement('img')
  img.className = 'bookmarks-popover-mark'
  img.src = icon
  img.onerror = () => img.replaceWith(letterFor(url))
  return img
}

function open (url, inBackground) {
  close()
  if (inBackground) {
    require('browserUI.js').addTab(tabs.add({ url }), { enterEditMode: false, openInBackground: true })
  } else {
    searchbar.openURL(url, null)
  }
}

function bookmarkRow (bookmark, depth) {
  const row = document.createElement('button')
  row.type = 'button'
  row.className = 'bookmarks-popover-row'
  row.style.setProperty('--depth', depth)
  row.dataset.url = bookmark.url
  row.title = bookmark.url
  const title = document.createElement('span')
  title.className = 'bookmarks-popover-title'
  title.textContent = (bookmark.title || '').trim() || bookmark.url
  row.append(markFor(bookmark.url), title)
  row.addEventListener('click', e => open(bookmark.url, e.metaKey || e.ctrlKey))
  row.addEventListener('auxclick', function (e) {
    if (e.button === 1) open(bookmark.url, true)
  })
  return row
}

function folderRow (folder, depth, count) {
  const row = document.createElement('button')
  row.type = 'button'
  row.className = 'bookmarks-popover-row folder' + (openFolders.has(folder.id) ? ' open' : '')
  row.style.setProperty('--depth', depth)
  row.setAttribute('aria-expanded', openFolders.has(folder.id))
  row.dataset.folder = folder.id
  const chevron = document.createElement('span')
  chevron.className = 'bookmarks-popover-chevron'
  chevron.innerHTML = svg('chevronRight')
  const mark = document.createElement('span')
  mark.className = 'bookmarks-popover-mark folder'
  mark.innerHTML = svg('folder')
  const title = document.createElement('span')
  title.className = 'bookmarks-popover-title'
  title.textContent = folder.name
  const number = document.createElement('span')
  number.className = 'bookmarks-popover-count'
  number.textContent = count
  row.append(chevron, mark, title, number)
  row.addEventListener('click', function () {
    const opening = !openFolders.has(folder.id)
    opening ? openFolders.add(folder.id) : openFolders.delete(folder.id)
    draw().then(function () {
      // what it holds brought into view, as far as the list has room, the folder's own row kept in it
      if (!opening) return
      const rows = Array.from(list.children)
      const at = rows.findIndex(r => r.dataset.folder === folder.id)
      if (at === -1) return
      const until = rows.slice(at + 1).find(r => Number(r.style.getPropertyValue('--depth')) <= depth)
      const last = until ? until.previousElementSibling : rows[rows.length - 1]
      const top = rows[at].offsetTop - 5
      const bottom = last.offsetTop + last.offsetHeight + 5
      if (bottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = Math.min(top, bottom - list.clientHeight)
      }
    })
  })
  return row
}

let drawing = 0
async function draw () {
  const id = ++drawing
  const tab = tabs.get(tabs.getSelected())
  // only a page that can be kept: not Bookmarks, Settings or a new tab (js/bookmarks.js)
  const pageURL = tab && !tab.private ? bookmarks.addressToKeep(tab.url) : null
  const [all, isBookmarked] = await Promise.all([bookmarks.all(), bookmarks.isBookmarked(pageURL)])
  if (id !== drawing || !popover || popover.hidden) return
  const folders = bookmarks.folders()

  // as the Bookmarks page has them: a folder's bookmarks, then the folders inside it
  const rows = document.createDocumentFragment()
  const fill = function (parent, depth) {
    all.filter(b => (b.folder || null) === parent).forEach(b => rows.appendChild(bookmarkRow(b, depth)))
    folders.filter(f => (f.parent || null) === parent).forEach(function (folder) {
      rows.appendChild(folderRow(folder, depth, bookmarks.countIn(all, folder.id)))
      if (openFolders.has(folder.id)) fill(folder.id, depth + 1)
    })
  }
  fill(null, 0)
  const scroll = list.scrollTop
  list.replaceChildren()
  if (rows.childNodes.length) {
    list.appendChild(rows)
  } else {
    const empty = document.createElement('div')
    empty.className = 'bookmarks-popover-empty'
    empty.textContent = l('bookmarksMenuEmpty')
    list.appendChild(empty)
  }
  list.scrollTop = scroll

  actions.replaceChildren(
    action(isBookmarked ? 'bookmarkFilled' : 'bookmark', l(isBookmarked ? 'bookmarksMenuRemove' : 'bookmarksMenuAdd'), !!pageURL, function () {
      isBookmarked ? bookmarks.remove(pageURL) : bookmarks.add(pageURL, tab.title)
    }),
    action(null, l('bookmarksMenuManage'), true, function () {
      require('browserUI.js').openBookmarks()
    })
  )

  /*
  The sites' icons not yet found, put in as they come. Not waited for: the first time, a site never
  visited here is asked for its /favicon.ico over the network, which can take seconds; the popover opens
  at once with letter tiles where those will go. Each asked for on its own, so a slow site holds up no
  other.
  */
  all.map(b => b.url).filter(u => !iconCache.has(u)).forEach(function (url) {
    bookmarks.icons([url]).then(function ([found]) {
      iconCache.set(url, found)
      if (!found || id !== drawing || !popover || popover.hidden) return
      list.querySelectorAll('.bookmarks-popover-row[data-url]').forEach(function (row) {
        if (row.dataset.url === url) row.firstChild.replaceWith(markFor(url))
      })
    })
  })
}

function action (icon, label, enabled, onClick) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'bookmarks-popover-action'
  b.disabled = !enabled
  const mark = document.createElement('span')
  mark.className = 'bookmarks-popover-action-icon'
  if (icon) mark.innerHTML = icon === 'bookmarkFilled' ? svg('bookmark').replace('<svg', '<svg class="filled"') : svg(icon)
  const text = document.createElement('span')
  text.textContent = label
  b.append(mark, text)
  b.addEventListener('click', function () {
    close()
    onClick()
  })
  return b
}

function button () {
  return document.getElementById('bookmarks-menu-button')
}

function close () {
  if (!popover || popover.hidden || popover.dataset.closing === '1') {
    return
  }
  const p = popover
  button().classList.remove('open')
  p.dataset.closing = '1'
  popoverMotion.hide(p).then(function (hidden) {
    // shown again meanwhile: it stays, over the page
    if (!hidden || p.dataset.closing !== '1') return
    delete p.dataset.closing
    ipc.invoke('lowerBrowserUI', 'bookmarks').then(function () {
      if (p.hidden) document.body.classList.remove('bookmarks-live')
    })
  })
}

function make () {
  popover = document.createElement('div')
  popover.id = 'bookmarks-popover'
  popover.hidden = true
  popover.setAttribute('role', 'dialog')
  popover.setAttribute('aria-label', l('bookmarksMenu'))
  list = document.createElement('div')
  list.className = 'bookmarks-popover-list has-thin-scrollbar'
  const rule = document.createElement('div')
  rule.className = 'bookmarks-popover-rule'
  actions = document.createElement('div')
  actions.className = 'bookmarks-popover-actions'
  popover.append(list, rule, actions)
  document.body.appendChild(popover)

  // the keys, while it's open: Escape puts it away; the arrows go from row to row
  list.tabIndex = -1
  document.addEventListener('keydown', function (e) {
    if (popover.hidden || popover.dataset.closing === '1') return
    if (e.key === 'Escape') {
      close()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const all = Array.from(popover.querySelectorAll('button:not(:disabled)'))
      const at = all.indexOf(document.activeElement)
      const next = all[at === -1 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]
      if (next) next.focus()
    }
  })
}

function place () {
  const b = button()
  const a = require('util/anchorRect.js')(b)
  // the list as tall as Search's at most, less where the window hasn't the room
  const room = window.innerHeight - 16 - actions.offsetHeight - 11 - 12
  list.style.maxHeight = Math.max(84, Math.min(listHeight, room)) + 'px'
  const w = popover.offsetWidth
  const h = popover.offsetHeight
  let side = 'right'
  if (document.body.classList.contains('tabs-top')) side = 'below'
  else if (document.body.classList.contains('tabs-right')) side = 'left'
  let left, top
  if (side === 'below') {
    left = Math.max(8, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - 8))
    top = a.bottom + 10
    popover.style.setProperty('--arrow-x', Math.round(a.left + a.width / 2 - left) + 'px')
  } else {
    // out to the side of the column, its foot level with the button's (as far down as the window lets it)
    left = side === 'right' ? a.right + 12 : a.left - w - 12
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
    top = Math.max(8, Math.min(a.bottom + 8 - h, window.innerHeight - h - 8))
    popover.style.setProperty('--arrow-y', Math.round(a.top + a.height / 2 - top) + 'px')
  }
  popover.style.left = Math.round(left) + 'px'
  popover.style.top = Math.round(top) + 'px'
  popover.classList.remove('below', 'right', 'left')
  popover.classList.add(side)
  return side
}

async function show () {
  if (!popover) make()
  if (!popover.hidden && popover.dataset.closing !== '1') {
    close()
    return
  }
  const again = popover.dataset.closing === '1'
  delete popover.dataset.closing
  // the other popover (the extensions') put away first
  document.dispatchEvent(new CustomEvent('mini-popover-open', { detail: 'bookmarks' }))
  button().classList.add('open')
  if (again) {
    // shown again while it was going: back from where it had got to, as it was
    popoverMotion.show(popover)
    return
  }
  /*
  Nothing shows until all is ready: the browser above the page (or the part of the popover over the page
  would come in late), the list drawn and the popover placed by it. Meanwhile it's laid out unseen.
  */
  document.body.classList.add('bookmarks-live')
  popover.style.visibility = 'hidden'
  popover.hidden = false
  list.scrollTop = 0
  await Promise.all([ipc.invoke('raiseBrowserUI', 'bookmarks'), draw()])
  if (popover.dataset.closing === '1' || !button().classList.contains('open')) {
    popover.style.visibility = ''
    return
  }
  place()
  popover.style.visibility = ''
  // the keys to it (Escape, the arrows), not to the page under it
  list.focus({ preventScroll: true })
  popoverMotion.show(popover)
}

/*
The button itself filled while the page in the current tab is one of the bookmarks, as the popover's Remove
This Page is: following the tab you're on, where it goes, and bookmarks added or removed anywhere.
*/
let marking = 0
async function markButton () {
  const b = button()
  if (!b) return
  const id = ++marking
  // (between tasks, a moment with no tab list: a tab moved to a new window, the task it leaves closing)
  if (typeof tabs === 'undefined' || !tabs) return
  const tab = tabs.get(tabs.getSelected())
  const pageURL = tab && !tab.private ? bookmarks.addressToKeep(tab.url) : null
  const kept = pageURL ? await bookmarks.isBookmarked(pageURL).catch(() => false) : false
  if (id !== marking) return
  const drawing = b.querySelector('svg')
  if (drawing) drawing.classList.toggle('filled', kept)
  b.classList.toggle('bookmarked', kept)
}

const bookmarksMenu = {
  open: show,
  close: close,
  initialize: function () {
    const b = button()
    if (!b) {
      return
    }
    // a click: the popover; a right-click or a double-click: the Bookmarks page, as in Search
    b.addEventListener('click', function (e) {
      e.stopPropagation()
      if (e.detail > 1) return
      show()
    })
    b.addEventListener('contextmenu', function (e) {
      e.preventDefault()
      close()
      require('browserUI.js').openBookmarks()
    })
    b.addEventListener('dblclick', function () {
      close()
      require('browserUI.js').openBookmarks()
    })

    // a click anywhere else, the window going to the back, or the other popover opening, puts it away
    document.addEventListener('mousedown', function (e) {
      if (popover && !popover.hidden && !popover.contains(e.target) && !b.contains(e.target)) close()
    }, true)
    window.addEventListener('blur', close)
    document.addEventListener('mini-popover-open', e => { if (e.detail !== 'bookmarks') close() })
    window.addEventListener('resize', function () {
      if (popover && !popover.hidden) place()
    })
    // a bookmark added, moved or removed (here, or on the Bookmarks page) shows at once
    bookmarks.onChange(function () {
      if (popover && !popover.hidden && popover.dataset.closing !== '1') draw().then(place)
      markButton()
    })

    // filled for a bookmarked page
    tasks.on('tab-selected', markButton)
    tasks.on('tab-updated', function (id, key) {
      if (key === 'url' && id === tabs.getSelected()) markButton()
    })
    markButton()
  }
}

module.exports = bookmarksMenu
