/*
Extensions in the tab bar (Settings > Extensions; main/extensions.js), as Search has them: the ones you've
pinned as their own buttons, then a puzzle-piece button that opens a popover listing every extension (a
click opens its popup; the pin keeps it in the bar), then Chrome Web Store..., Load Unpacked... and
Manage Extensions.... And what an extension asks of Mini's own tabs: to show one, or close it.

Each extension's button state (icon, badge, title) is kept by electron-chrome-extensions'
<browser-action-list>, here hidden; the pinned buttons are its <button is="browser-action"> elements.
*/
const { ipcRenderer } = require('electron')
const browserUI = require('browserUI.js')
const settings = require('util/settings/settings.js')
const motion = require('util/motion.js')
const popoverMotion = require('util/popoverMotion.js')

const extensionsPartition = 'persist:webcontent'

const puzzleIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.83 6C12.94 5.69 13 5.35 13 5C13 3.34 11.66 2 10 2C8.34 2 7 3.34 7 5C7 5.35 7.06 5.69 7.17 6C4.89 6.01 3.67 6.09 2.88 6.88C2.09 7.67 2.01 8.89 2 11.17C2.31 11.06 2.65 11 3 11C4.66 11 6 12.34 6 14C6 15.66 4.66 17 3 17C2.65 17 2.31 16.94 2 16.83C2.01 19.11 2.09 20.33 2.88 21.12C3.67 21.91 4.89 21.99 7.17 22C7.06 21.69 7 21.35 7 21C7 19.34 8.34 18 10 18C11.66 18 13 19.34 13 21C13 21.35 12.94 21.69 12.83 22C15.11 21.99 16.33 21.91 17.12 21.12C17.91 20.33 17.99 19.11 18 16.83C18.31 16.94 18.65 17 19 17C20.66 17 22 15.66 22 14C22 12.34 20.66 11 19 11C18.65 11 18.31 11.06 18 11.17C17.99 8.89 17.91 7.67 17.12 6.88C16.33 6.09 15.11 6.01 12.83 6Z"/></svg>'
const icons = {
  // Search's (Extensions.swift, Tool: the "pin" symbol, filled when pinned): a pushpin, its flared cap, neck and
  // dome drawn as one line, its needle tapering to a point
  pin: '<svg class="pin-glyph" viewBox="92 50 322 476" aria-hidden="true"><path class="pin-head" d="M152 72H354Q382 72 371 94Q346 121 300 136L305 238C362 254 392 292 391 330Q391 343 377 343H129Q115 343 115 330C114 292 144 254 201 238L206 136Q160 121 135 94Q124 72 152 72Z"/><path class="pin-needle" d="M240 360H266V472Q265 500 253 522Q241 500 240 472Z"/></svg>',
  store: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10V15C3.5 17.83 3.5 19.24 4.38 20.12C5.26 21 6.67 21 9.5 21H14.5C17.33 21 18.74 21 19.62 20.12C20.5 19.24 20.5 17.83 20.5 15V10"/><path d="M17 7.5C17 8.88 15.88 10 14.5 10C13.12 10 12 8.88 12 7.5C12 8.88 10.88 10 9.5 10C8.12 10 7 8.88 7 7.5C7 8.88 5.83 10 4.38 10C3.6 10 2.9 9.68 2.42 9.16C1.59 8.28 2.13 6.97 2.81 5.99L3.2 5.46C4.08 4.25 4.52 3.65 5.16 3.32C5.81 3 6.55 3 8.05 3L15.96 3C17.45 3 18.2 3 18.84 3.33C19.48 3.65 19.92 4.25 20.8 5.46L21.19 5.99C21.87 6.98 22.41 8.28 21.58 9.16C21.1 9.68 20.4 10 19.62 10C18.17 10 17 8.88 17 7.5Z"/><path d="M15 17C14.31 17.61 13.22 18 12 18C10.77 18 9.68 17.61 9 17"/></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.67 6.49H16C18.83 6.49 20.24 6.49 21.12 7.37C22 8.25 22 9.67 22 12.49V14.5C22 17.33 22 18.74 21.12 19.62C20.24 20.5 18.83 20.5 16 20.5H8C5.17 20.5 3.76 20.5 2.88 19.62C2 18.74 2 17.33 2 14.5V8.99C2 6.65 2 5.49 2.62 4.68C2.78 4.47 2.97 4.28 3.18 4.12C3.99 3.5 5.15 3.5 7.49 3.5C8.17 3.5 8.5 3.5 8.81 3.6C8.9 3.63 8.98 3.67 9.06 3.71C9.35 3.85 9.59 4.09 10.07 4.56L10.85 5.33C11.43 5.91 11.71 6.19 12.08 6.34C12.45 6.49 12.85 6.49 13.67 6.49Z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7H6"/><path d="M3 17H9"/><path d="M18 17L21 17"/><path d="M15 7L21 7"/><path d="M6 7C6 6.07 6 5.6 6.15 5.23C6.36 4.74 6.74 4.36 7.23 4.15C7.6 4 8.07 4 9 4C9.93 4 10.4 4 10.77 4.15C11.26 4.36 11.64 4.74 11.85 5.23C12 5.6 12 6.07 12 7C12 7.93 12 8.4 11.85 8.77C11.64 9.26 11.26 9.64 10.77 9.85C10.4 10 9.93 10 9 10C8.07 10 7.6 10 7.23 9.85C6.74 9.64 6.36 9.26 6.15 8.77C6 8.4 6 7.93 6 7Z"/><path d="M12 17C12 16.07 12 15.6 12.15 15.23C12.36 14.74 12.74 14.36 13.23 14.15C13.6 14 14.07 14 15 14C15.93 14 16.4 14 16.77 14.15C17.26 14.36 17.64 14.74 17.85 15.23C18 15.6 18 16.07 18 17C18 17.93 18 18.4 17.85 18.77C17.64 19.26 17.26 19.64 16.77 19.85C16.4 20 15.93 20 15 20C14.07 20 13.6 20 13.23 19.85C12.74 19.64 12.36 19.26 12.15 18.77C12 18.4 12 17.93 12 17Z"/></svg>'
}

let stateList = null // the hidden <browser-action-list>, keeping every extension's button state
let pins = null // the pinned buttons
let button = null // the puzzle piece
let popover = null
let extensions = [] // from main/extensions.js: id, name, icon, enabled...
/*
Main lists the extensions only once every one is loaded, which at startup can take seconds; until then the
popover shows the list as it was last time (names and icons, kept here), and then the real one in its place.
*/
let listed = false
const listKey = 'mini.extensionsList'
let remembered = null
function shownList () {
  if (listed) return extensions
  if (remembered === null) {
    try { remembered = JSON.parse(localStorage.getItem(listKey)) || [] } catch (e) { remembered = [] }
  }
  return remembered
}

function pinned () {
  return settings.get('extensionsPinned') || []
}

/*
How many pinned extensions the bar shows: 2 across the top (beside the tabs) and 3 down the side (in the
column's foot, beside the tasks, bookmarks and settings: more and the last of those were pushed out of the
column). The rest are listed first in the puzzle piece's menu, still pinned. Any number can be pinned; this is
only how many are in the bar at once. Settings › Extensions › Keep the bar to a few pinned extensions, off: all
of them in the bar, in a strip that scrolls (css/tabBar.css, extension-pins-scroll).
*/
function pinCap () {
  if (settings.get('extensionsPinCap') === false) return Infinity
  return document.body.classList.contains('tabs-top') ? 2 : 3
}

// the pinned extensions that are on, in the order they were pinned: those in the bar, and those past the cap
function pinnedSplit () {
  const ids = pinned().filter(id => extensions.some(e => e.id === id && e.enabled))
  const cap = pinCap()
  return { inBar: ids.slice(0, cap), overflow: ids.slice(cap) }
}

function alignment () {
  return document.body.classList.contains('tabs-top') ? 'bottom left' : 'top right'
}

// ---- the bar ----

// the strip's ends fading where there's more to scroll to
function markPinsEnds () {
  if (!pins) return
  const across = !document.body.classList.contains('tabs-icons')
  const at = across ? pins.scrollLeft : pins.scrollTop
  const room = across ? pins.scrollWidth - pins.clientWidth : pins.scrollHeight - pins.clientHeight
  pins.classList.toggle('more-before', room > 1 && at > 1)
  pins.classList.toggle('more-after', room > 1 && at < room - 1)
}

function renderPins () {
  document.body.classList.toggle('extension-pins-scroll', pinCap() === Infinity)
  requestAnimationFrame(markPinsEnds)
  const ids = pinnedSplit().inBar
  const shown = Array.from(pins.children).map(b => b.id)
  if (ids.join() === shown.join()) {
    Array.from(pins.children).forEach(b => b.getAttribute('alignment') !== alignment() && b.setAttribute('alignment', alignment()))
    return
  }
  pins.replaceChildren()
  ids.forEach(function (id) {
    const b = document.createElement('button', { is: 'browser-action' })
    b.className = 'extension-pin'
    b.setAttribute('partition', extensionsPartition)
    b.setAttribute('alignment', alignment())
    b.id = id
    pins.appendChild(b)
    if (!motion.reduced()) {
      b.animate([{ opacity: 0, transform: 'scale(0.7)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: motion.ease })
    }
  })
}

// an extension's popup (or its click), as if its own button had been pressed, from the anchor
function activate (id, anchor) {
  const r = anchor.getBoundingClientRect()
  ipcRenderer.invoke('crx-msg-remote', extensionsPartition, 'browserAction.activate', {
    eventType: 'click',
    extensionId: id,
    tabId: -1,
    alignment: alignment(),
    anchorRect: { x: r.left, y: r.top, width: r.width, height: r.height }
  }).catch(e => console.warn('extension not opened', e))
}

// ---- the popover ----

function closePopover () {
  if (!popover || popover.hidden || popover.dataset.closing === '1') {
    return
  }
  const p = popover
  button.classList.remove('open')
  p.dataset.closing = '1'
  popoverMotion.hide(p).then(function (hidden) {
    // shown again meanwhile: it stays, over the page
    if (!hidden || p.dataset.closing !== '1') return
    delete p.dataset.closing
    ipcRenderer.invoke('lowerBrowserUI', 'extensions').then(function () {
      if (p.hidden) document.body.classList.remove('extensions-live')
    })
  })
}

function item (icon, label, action) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'extensions-popover-item'
  b.innerHTML = '<span class="extensions-popover-icon">' + icon + '</span>'
  const text = document.createElement('span')
  text.textContent = label
  b.appendChild(text)
  b.addEventListener('click', function () {
    closePopover()
    action()
  })
  return b
}

// the extensions' rows and the rule under them (none when there are none)
function extensionRows () {
  // each extension: its icon and name (a click opens it), and its pin
  const list = document.createElement('div')
  list.className = 'extensions-popover-list'
  // pinned ones past the bar's cap first, so they're at hand, then the rest as they come
  const overflow = pinnedSplit().overflow
  const rows = shownList().filter(e => e.enabled)
  rows.sort((a, b) => (overflow.includes(a.id) ? overflow.indexOf(a.id) : Infinity) - (overflow.includes(b.id) ? overflow.indexOf(b.id) : Infinity))
  rows.forEach(function (ext) {
    const row = document.createElement('div')
    row.className = 'extensions-popover-row'
    const open = document.createElement('button')
    open.type = 'button'
    open.className = 'extensions-popover-ext'
    const img = document.createElement(ext.icon ? 'img' : 'span')
    img.className = 'extensions-popover-ext-icon'
    if (ext.icon) img.src = ext.icon
    else img.textContent = ext.name.charAt(0)
    const name = document.createElement('span')
    name.textContent = ext.name
    open.append(img, name)
    open.addEventListener('click', function () {
      closePopover()
      activate(ext.id, button)
    })
    const pin = document.createElement('button')
    pin.type = 'button'
    const isPinned = pinned().includes(ext.id)
    pin.className = 'extensions-popover-pin' + (isPinned ? ' pinned' : '')
    pin.innerHTML = icons.pin
    pin.title = isPinned ? l('extensionsUnpin') : l('extensionsPin')
    pin.addEventListener('click', function () {
      const now = pinned()
      const next = now.includes(ext.id) ? now.filter(id => id !== ext.id) : now.concat(ext.id)
      settings.set('extensionsPinned', next)
      pin.classList.toggle('pinned', next.includes(ext.id))
      pin.title = next.includes(ext.id) ? l('extensionsUnpin') : l('extensionsPin')
      renderPins()
    })
    row.append(open, pin)
    list.appendChild(row)
  })
  if (!list.childElementCount) return []
  const rule = document.createElement('div')
  rule.className = 'extensions-popover-rule'
  return [list, rule]
}

function placePopover () {
  // its arrow pointing at the button: out to the side of a column (into the page: right of a left column,
  // left of a right one), its foot level with the button's; below it across the top
  const a = require('util/anchorRect.js')(button)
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
    left = side === 'right' ? a.right + 12 : a.left - w - 12
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
    top = Math.max(8, Math.min(a.bottom + 8 - h, window.innerHeight - h - 8))
    popover.style.setProperty('--arrow-y', Math.round(a.top + a.height / 2 - top) + 'px')
  }
  popover.style.left = left + 'px'
  popover.style.top = top + 'px'
  popover.classList.remove('below', 'right', 'left')
  popover.classList.add(side)
}

function openPopover () {
  if (!popover) {
    popover = document.createElement('div')
    popover.id = 'extensions-popover'
    popover.hidden = true
    document.body.appendChild(popover)
    popover.addEventListener('keydown', e => { if (e.key === 'Escape') closePopover() })
  }
  if (!popover.hidden && popover.dataset.closing !== '1') {
    closePopover()
    return
  }
  delete popover.dataset.closing
  popover.replaceChildren(...extensionRows())
  popover.appendChild(item(icons.store, l('extensionsStore'), function () {
    browserUI.addTab(tabs.add({ url: 'https://chromewebstore.google.com/category/extensions' }), { enterEditMode: false })
  }))
  popover.appendChild(item(icons.folder, l('extensionsLoadUnpacked'), function () {
    ipcRenderer.invoke('miniExtensionsBar', 'loadUnpacked').catch(e => console.warn(e))
  }))
  popover.appendChild(item(icons.settings, l('extensionsManage'), function () {
    browserUI.openSettings('extensions')
  }))

  // the bookmarks' popover put away first (js/navbar/bookmarksMenu.js)
  document.dispatchEvent(new CustomEvent('mini-popover-open', { detail: 'extensions' }))
  // over the page: the browser above it meanwhile, see-through but for the tabs and this (as the icon picker);
  // laid out unseen until the browser is above the page, or the part of it over the page would come in late
  document.body.classList.add('extensions-live')
  button.classList.add('open')
  popover.style.visibility = 'hidden'
  popover.hidden = false
  const raised = ipcRenderer.invoke('raiseBrowserUI', 'extensions')

  placePopover()
  raised.then(function () {
    if (popover.dataset.closing === '1' || !button.classList.contains('open')) return
    popover.style.visibility = ''
    popoverMotion.show(popover)
  })
}

function update (list) {
  extensions = list || []
  listed = true
  try {
    localStorage.setItem(listKey, JSON.stringify(extensions.filter(e => e.enabled).map(e => ({ id: e.id, name: e.name, icon: e.icon, enabled: true }))))
  } catch (e) {}
  // open meanwhile: its rows as they are now, and placed again for its new height
  if (popover && !popover.hidden && popover.dataset.closing !== '1') {
    popover.querySelectorAll(':scope > .extensions-popover-list, :scope > .extensions-popover-rule').forEach(el => el.remove())
    popover.prepend(...extensionRows())
    placePopover()
  }
  // a pin left from an extension now gone is dropped
  const known = new Set(extensions.map(e => e.id))
  const kept = pinned().filter(id => known.has(id))
  if (kept.length !== pinned().length) {
    settings.set('extensionsPinned', kept)
  }
  renderPins()
}

function initialize () {
  try {
    // loaded at run time with the page's own Node require, not bundled: bundled, its require('electron')
    // would be the npm installer package rather than Electron itself
    window.require('electron-chrome-extensions/browser-action').injectBrowserAction()
  } catch (e) {
    console.warn('extension buttons unavailable', e)
    return
  }
  const footer = document.getElementById('sidebar-footer')
  const settingsButton = document.getElementById('settings-button')

  stateList = document.createElement('browser-action-list')
  stateList.id = 'extension-actions'
  stateList.setAttribute('partition', extensionsPartition)
  stateList.hidden = true

  pins = document.createElement('div')
  pins.id = 'extension-pins'
  // a mouse's wheel (up and down) scrolls the strip along; a trackpad's sideways swipe does by itself
  pins.addEventListener('wheel', function (e) {
    const across = !document.body.classList.contains('tabs-icons')
    if (!across || pins.scrollWidth <= pins.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
    e.preventDefault()
    pins.scrollLeft += e.deltaY
  }, { passive: false })
  pins.addEventListener('scroll', markPinsEnds, { passive: true })
  // the strip given more or less room (the window, the column dragged wider or narrower)
  new ResizeObserver(function () { markPinsEnds() }).observe(pins)

  button = document.createElement('button')
  button.id = 'extensions-button'
  button.className = 'sidebar-button'
  button.tabIndex = -1
  button.setAttribute('aria-haspopup', 'menu')
  button.setAttribute('aria-label', l('ssExtensions'))
  button.title = l('ssExtensions')
  button.innerHTML = puzzleIcon
  button.addEventListener('click', function (e) {
    e.stopPropagation()
    openPopover()
  })

  // before the bookmarks button and settings, at the end of the foot (or of the bar across the top)
  const after = document.getElementById('bookmarks-menu-button') || settingsButton
  footer.insertBefore(stateList, after)
  footer.insertBefore(pins, after)
  footer.insertBefore(button, after)

  // the pinned buttons follow their extension's state (icon, badge) as the list fetches it
  process.on('-actions-update', function () {
    Array.from(pins.children).forEach(b => b.update && b.update())
  })
  // the layout changing moves where popups open, and how many pins the bar has room for
  new MutationObserver(renderPins).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  settings.listen('extensionsPinCap', function () { renderPins() })

  // a click anywhere else puts the popover away
  document.addEventListener('mousedown', function (e) {
    if (popover && !popover.hidden && !popover.contains(e.target) && e.target !== button && !button.contains(e.target)) {
      closePopover()
    }
  }, true)
  window.addEventListener('blur', closePopover)
  document.addEventListener('mini-popover-open', e => { if (e.detail !== 'extensions') closePopover() })

  ipcRenderer.on('extensionsChanged', (e, list) => update(list))
  ipcRenderer.invoke('miniExtensionsBar', 'list').then(update, () => {})

  // an extension showing one of Mini's tabs (chrome.tabs.update, active): one in this task only, as tasks keep
  // to themselves (another task's isn't brought up)
  ipcRenderer.on('extensionSelectTab', function (e, tabId) {
    const task = tasks.getTaskContainingTab(tabId)
    // already the tab on screen: nothing to do (and nothing to set off again)
    if (!task || task.id !== tasks.getSelected().id || tabs.getSelected() === tabId) return
    browserUI.switchToTab(tabId)
  })
  // and closing one (chrome.tabs.remove)
  ipcRenderer.on('extensionCloseTab', function (e, tabId) {
    const task = tasks.getTaskContainingTab(tabId)
    if (!task) return
    if (task.id === tasks.getSelected().id) {
      browserUI.closeTab(tabId)
    } else {
      task.tabs.destroy(tabId)
      require('webviews.js').destroy(tabId)
    }
  })
}

module.exports = { initialize, open: () => button && openPopover() }
