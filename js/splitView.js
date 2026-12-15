/*
Split View, as Search has it (Sources/Search/Split.swift, SplitView.swift, PaneStage.swift, Browser.swift).

Two to four pages side by side, sharing one place among the tabs. A split is kept with its task:
{ id, tabs: [tab ids, in the order shown], sizes: [each page's share, adding up to 1], focused }.
Its pages stand next to each other in the tab list, the first one's place being the split's.

On screen (the stage): the pages in a row, a 7px gutter between each two holding the divider. Narrower
than 250px a page is no use: the split then shows the page with the keys alone until there's room
again, and stays a split. A click in a page gives it the keys. The divider: dragged, the two pages
either side of it share their room between them (it settles at even when it comes within 15px, and
lets go 20px past); double-clicked, they're made even; right-clicked, Swap Pages, Even Out, Separate,
Close Both (Close All, of three or four).
*/

const webviews = require('webviews.js')
const settings = require('util/settings/settings.js')

const MOST = 4 // the most pages one split holds, as Arc's
const GUTTER = 7 // between the pages: room for the divider
const NARROWEST = 250 // narrower than this, a page is no use
const SNAP = 15 // how close to even the divider comes to settle there
const UNSNAP = 20 // and how far past it the pointer goes before it lets go
// the divider's pill: 4px wide, 28px long at rest and 40px lit (css/tabBar.css), as Search's Grip

function newId () {
  return 'split-' + Math.round(Math.random() * 1e15)
}

function even (count) {
  return Array.from({ length: Math.max(1, count) }, () => 1 / Math.max(1, count))
}

// the narrowest share a page has: a fifth for two, a tenth for three or four
function least (count) {
  return count <= 2 ? 0.2 : 0.1
}

// no page narrower than its least share; shares that add up to 1
function clamp (sizes) {
  if (sizes.length === 2) {
    const first = Math.min(0.8, Math.max(0.2, isFinite(sizes[0]) ? sizes[0] : 0.5))
    return [first, 1 - first]
  }
  const finite = sizes.map(s => (isFinite(s) && s > 0) ? s : 1)
  const total = finite.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return even(sizes.length)
  let shares = finite.map(s => s / total)
  if (shares.length <= 2) return shares
  // any page under its least share raised, the difference taken from the others in proportion
  const l = least(shares.length)
  const short = shares.reduce((a, s) => a + Math.max(0, l - s), 0)
  if (!(short > 0)) return shares
  const spare = shares.reduce((a, s) => a + Math.max(0, s - l), 0)
  shares = shares.map(s => s < l ? l : s - (s - l) / spare * short)
  return shares
}

const splitView = {
  MOST,

  enabled: function () {
    return settings.get('splitView') !== false
  },

  task: function () {
    return tasks.getSelected()
  },
  all: function (task = splitView.task()) {
    return (task && task.splits) || []
  },
  // kept with the task (and so in the session, and in every window)
  save: function (list, task = splitView.task()) {
    if (task) {
      tasks.update(task.id, { splits: list.map(s => Object.assign({}, s, { tabs: s.tabs.slice(), sizes: s.sizes.slice() })) })
    }
  },
  // one split saved with changes (changes(split) gives them, or they're given as they are)
  patch: function (id, changes) {
    splitView.save(splitView.all().map(s => s.id === id ? Object.assign({}, s, typeof changes === 'function' ? changes(s) : changes) : s))
  },
  // one split gone (its pages stay as tabs)
  drop: function (id) {
    splitView.save(splitView.all().filter(s => s.id !== id))
  },
  // the tabs' marks and the pages on screen, after a change
  redraw: function () {
    splitView.refreshTabs()
    splitView.show()
  },
  splitFor: function (tabId, task) {
    if (!splitView.enabled() || !tabId) return null
    return splitView.all(task).find(s => s.tabs.includes(String(tabId))) || null
  },
  active: function () {
    return splitView.splitFor(tabs.getSelected())
  },

  /* ---- the tab list: a split's pages next to each other, in its order ---- */

  // its pages put together where the first of them is, in the split's order
  gather: function (split) {
    if (!split || !split.tabs.every(id => tabs.has(id))) return
    const start = Math.min(...split.tabs.map(id => tabs.getIndex(id)))
    // already so: nothing moves
    if (split.tabs.every((id, i) => tabs.getIndex(id) === start + i)) return
    const members = split.tabs.map(id => tabs.splice(tabs.getIndex(id), 1)[0])
    const at = Math.min(start, tabs.count())
    members.forEach((tab, i) => tabs.splice(at + i, 0, tab))
  },

  // a tab taken out of the list and put back at `index` (the list's own object, not a copy)
  moveTab: function (tabId, index) {
    const tab = tabs.splice(tabs.getIndex(tabId), 1)[0]
    tabs.splice(Math.min(index, tabs.count()), 0, tab)
  },

  // what's kept made sound again: pages that have gone leave, a split of one is no split
  tidy: function (task = splitView.task()) {
    if (!task) return
    const list = splitView.all(task)
    const kept = list.map(s => Object.assign({}, s, { tabs: s.tabs.filter(id => task.tabs.has(id)) }))
      .filter(s => s.tabs.length >= 2)
      .map(s => Object.assign(s, { sizes: s.sizes.length === s.tabs.length ? clamp(s.sizes) : even(s.tabs.length) }))
    if (JSON.stringify(kept) !== JSON.stringify(list)) {
      splitView.save(kept, task)
    }
  },

  // a tab dragged to a new place in the list: a page taken away from its split leaves it; a tab put
  // down among a split's pages goes after them
  afterMove: function (tabId) {
    const own = splitView.splitFor(tabId)
    const apart = s => {
      const at = s.tabs.map(id => tabs.getIndex(id)).sort((a, b) => a - b)
      return at.some((v, i) => i > 0 && v !== at[i - 1] + 1)
    }
    if (own && apart(own)) {
      splitView.leave(tabId, { quiet: true })
    }
    splitView.all().forEach(function (s) {
      if (s.tabs.includes(String(tabId))) {
        splitView.gather(s)
      } else if (apart(s)) {
        const last = Math.max(...s.tabs.map(id => tabs.getIndex(id)))
        splitView.moveTab(tabId, last)
      }
    })
    splitView.redraw()
  },

  refreshTabs: function () {
    require('navbar/tabBar.js').updateAll()
  },

  /* ---- what can be done ---- */

  // Tabs › Split View (⌥⌘N): on one page, an empty page beside it; on a split, the split taken apart,
  // every page staying as a tab of its own. The key that made the split puts it away.
  splitKey: function () {
    // two to four tabs picked in the column: those side by side (js/tabSelection.js)
    const tabSelection = require('tabSelection.js')
    if (tabSelection.splittable()) {
      return tabSelection.openInSplit()
    }
    if (splitView.active()) {
      return splitView.detach(tabs.getSelected())
    }
    splitView.start()
  },

  // an empty page beside the one on screen, its field open to say where it goes
  start: function () {
    if (!splitView.enabled()) return
    const current = tabs.getSelected()
    const split = splitView.active()
    if (split) {
      // on a split already: to its last page
      return splitView.focusPane(split.tabs[split.tabs.length - 1])
    }
    const currentTab = tabs.get(current)
    if (!currentTab) return
    // a new tab goes beside the one selected
    const right = tabs.add({ private: currentTab.private }, { besideSelected: true })
    const list = splitView.all().concat([{ id: newId(), tabs: [String(current), String(right)], sizes: even(2), focused: String(right) }])
    splitView.save(list)
    splitView.openBlank(right)
  },

  openBlank: function (tabId) {
    const browserUI = require('browserUI.js')
    const tabBar = require('navbar/tabBar.js')
    tabBar.updateAll()
    webviews.add(tabId)
    browserUI.switchToTab(tabId, { focusWebview: false })
    require('navbar/tabEditor.js').show(tabId)
  },

  // nothing open in it yet: no address, or Mini's own empty page (a private tab starts on it)
  isBlank: function (tab) {
    return !!tab && (!tab.url || /^mini:\/\/(app\/pages\/)?newtab/.test(tab.url))
  },

  /*
  An empty page of a split given an open tab, from the list it shows (js/searchbar/splitOpenTabsPlugin.js),
  as Search's fill: the tab takes the empty page's place, in the split and in the list, leaving any split
  it was in; the empty page goes, and the tab has the keys.
  */
  fill: function (blankId, tabId) {
    blankId = String(blankId)
    tabId = String(tabId)
    const split = splitView.splitFor(blankId)
    const blank = tabs.get(blankId)
    const tab = tabs.get(tabId)
    if (!split || !blank || !tab || !splitView.isBlank(blank) || split.tabs.includes(tabId) || !!blank.private !== !!tab.private) return
    splitView.leave(tabId, { quiet: true })
    // in the list, where the empty page is
    const moved = tabs.splice(tabs.getIndex(tabId), 1)[0]
    tabs.splice(tabs.getIndex(blankId), 0, moved)
    // in the split, in its place, with its share
    splitView.patch(split.id, s => ({ tabs: s.tabs.map(id => id === blankId ? tabId : id), focused: tabId }))
    const browserUI = require('browserUI.js')
    browserUI.switchToTab(tabId)
    browserUI.destroyTab(blankId)
    splitView.redraw()
  },

  // a page put in a split beside `neighbour`, after it or before it; the pages made even
  insert: function (split, tabId, neighbour, before) {
    const list = splitView.all().map(s => {
      if (s.id !== split.id) return s
      const ids = s.tabs.slice()
      let at = ids.indexOf(String(neighbour))
      at = at === -1 ? ids.length : (before ? at : at + 1)
      ids.splice(at, 0, String(tabId))
      return Object.assign({}, s, { tabs: ids, sizes: even(ids.length), focused: String(tabId) })
    })
    splitView.save(list)
  },

  canJoin: function (tabId, target) {
    if (!splitView.enabled() || String(tabId) === String(target)) return false
    const a = tabs.get(tabId)
    const b = tabs.get(target)
    if (!a || !b || !!a.private !== !!b.private) return false
    const there = splitView.splitFor(target)
    return !there || there.tabs.includes(String(tabId)) || there.tabs.length < MOST
  },

  // `dragged` beside `target`, on its left or right: into target's split while it has room, or as a pair
  pair: function (dragged, target, onLeft) {
    if (!splitView.canJoin(dragged, target)) return
    dragged = String(dragged)
    target = String(target)
    splitView.leave(dragged, { quiet: true })
    // next to it in the tab list
    const tab = tabs.splice(tabs.getIndex(dragged), 1)[0]
    tabs.splice(tabs.getIndex(target) + (onLeft ? 0 : 1), 0, tab)
    const there = splitView.splitFor(target)
    if (there) {
      splitView.insert(there, dragged, target, onLeft)
    } else {
      const ids = onLeft ? [dragged, target] : [target, dragged]
      splitView.save(splitView.all().concat([{ id: newId(), tabs: ids, sizes: even(2), focused: dragged }]))
    }
    splitView.gather(splitView.splitFor(dragged))
    splitView.refreshTabs()
    splitView.focusPane(dragged)
  },

  // a tab's menu › Open in Split View: that tab beside the page on screen. Asked of the page on screen
  // itself, an empty page beside it.
  openInSplit: function (tabId) {
    const current = tabs.getSelected()
    if (String(tabId) === String(current)) return splitView.start()
    const split = splitView.splitFor(tabId)
    if (split && split.tabs.includes(String(current))) return splitView.focusPane(tabId)
    if (!splitView.canJoin(tabId, current)) return
    splitView.pair(tabId, current, false)
  },

  // ⌥-click on a tab: beside the page on screen; on a page of the split on screen, out of it, the other
  // page left on screen; anything that can't go beside it is chosen as a plain click chooses it
  optionClick: function (tabId) {
    const browserUI = require('browserUI.js')
    const current = tabs.getSelected()
    const split = splitView.active()
    if (split && split.tabs.includes(String(tabId))) {
      const other = splitView.partner(split, tabId)
      splitView.leave(tabId)
      if (other) browserUI.switchToTab(other)
      return
    }
    if (String(tabId) !== String(current) && !splitView.canJoin(tabId, current)) {
      return browserUI.switchToTab(tabId)
    }
    splitView.openInSplit(tabId)
  },

  // the page beside this one: the next to its right, or for the last, the one to its left
  partner: function (split, tabId) {
    const at = split.tabs.indexOf(String(tabId))
    if (at === -1 || split.tabs.length < 2) return null
    return at + 1 < split.tabs.length ? split.tabs[at + 1] : split.tabs[at - 1]
  },

  // the whole split taken apart: every page stays, as a tab of its own
  detach: function (tabId) {
    const split = splitView.splitFor(tabId)
    if (!split) return
    splitView.drop(split.id)
    splitView.redraw()
  },

  // one page out of its split, the others staying together; a split left with one page is no split
  leave: function (tabId, options = {}) {
    const split = splitView.splitFor(tabId)
    if (!split) return
    const index = split.tabs.indexOf(String(tabId))
    const ids = split.tabs.filter(id => id !== String(tabId))
    let list
    if (ids.length >= 2) {
      let sizes = split.sizes.slice()
      sizes.splice(index, 1)
      if (sizes.length !== ids.length) sizes = even(ids.length)
      const total = sizes.reduce((a, b) => a + b, 0)
      sizes = clamp(sizes.map(s => s / total))
      const focused = split.focused === String(tabId) ? null : split.focused
      list = splitView.all().map(s => s.id === split.id ? Object.assign({}, s, { tabs: ids, sizes, focused }) : s)
    } else {
      list = splitView.all().filter(s => s.id !== split.id)
    }
    splitView.save(list)
    if (!options.quiet) {
      // out of the run of its pages, after them
      if (ids.length >= 2 && tabs.has(String(tabId))) {
        const tab = tabs.splice(tabs.getIndex(String(tabId)), 1)[0]
        tabs.splice(tabs.getIndex(ids[ids.length - 1]) + 1, 0, tab)
      }
      splitView.redraw()
    }
  },

  // the divider's menu › Swap Pages; of three or four, the order turned round
  swap: function () {
    const split = splitView.active()
    if (!split) return
    splitView.patch(split.id, s => ({ tabs: s.tabs.slice().reverse(), sizes: s.sizes.slice().reverse() }))
    splitView.gather(splitView.active())
    splitView.redraw()
  },

  // a page one place left or right in its split, its share going with it
  moveInSplit: function (tabId, step) {
    const split = splitView.splitFor(tabId)
    if (!split) return
    const at = split.tabs.indexOf(String(tabId))
    const to = at + step
    if (to < 0 || to >= split.tabs.length) return
    const ids = split.tabs.slice()
    const sizes = split.sizes.slice();
    [ids[at], ids[to]] = [ids[to], ids[at]];
    [sizes[at], sizes[to]] = [sizes[to], sizes[at]]
    splitView.patch(split.id, { tabs: ids, sizes })
    splitView.gather(splitView.splitFor(tabId))
    splitView.redraw()
  },

  // the divider's menu › Even Out, or a double-click on it
  evenOut: function () {
    const split = splitView.active()
    if (split) splitView.setSizes(split.id, even(split.tabs.length))
  },

  setSizes: function (id, sizes) {
    const split = splitView.all().find(s => s.id === id)
    if (!split || sizes.length !== split.tabs.length || !sizes.every(isFinite)) return
    sizes = clamp(sizes)
    if (JSON.stringify(sizes) === JSON.stringify(split.sizes)) return
    splitView.patch(id, { sizes })
    splitView.show()
  },

  // the divider's menu › Close Both (Close All)
  closeSplit: function () {
    const split = splitView.active()
    if (!split) return
    const browserUI = require('browserUI.js')
    const ids = split.tabs.slice()
    splitView.drop(split.id)
    ids.forEach(id => { if (tabs.get(id)) browserUI.closeTab(id) })
  },

  // the keys to one page of the split on screen; anything else is chosen as a tab is
  focusPane: function (tabId) {
    require('browserUI.js').switchToTab(String(tabId))
  },

  // ⌃⌘← and ⌃⌘→: the page next to it on that side, none past the ends
  focusSide: function (onLeft) {
    const split = splitView.active()
    if (!split) return
    const at = split.tabs.indexOf(String(tabs.getSelected()))
    const next = Math.min(Math.max(0, at + (onLeft ? -1 : 1)), split.tabs.length - 1)
    if (next !== at) splitView.focusPane(split.tabs[next])
  },

  // a tab closing: out of its split first, and the page beside it gets the keys
  closing: function (tabId) {
    const split = splitView.splitFor(tabId)
    if (!split) return null
    const other = splitView.partner(split, tabId)
    splitView.leave(tabId, { quiet: true })
    return other
  },

  /* ---- the stage ---- */

  dividers: [],
  shownSplit: null,
  live: null, // each page's share while a divider is held

  // room for `count` pages side by side, none narrower than NARROWEST
  fits: function (width, count) {
    return width - Math.max(0, count - 1) * GUTTER >= count * NARROWEST
  },

  shares: function (split) {
    if (splitView.live && splitView.live.length === split.tabs.length) return splitView.live
    if (split.sizes && split.sizes.length === split.tabs.length) return split.sizes
    return even(split.tabs.length)
  },

  // each page's width from its share, none narrower than NARROWEST
  widths: function (split, room) {
    const shares = splitView.shares(split)
    if (shares.length === 2) {
      const left = Math.min(Math.max(room * shares[0], NARROWEST), room - NARROWEST)
      return [left, room - left]
    }
    let widths = shares.map(s => room * s)
    const short = widths.reduce((a, w) => a + Math.max(0, NARROWEST - w), 0)
    if (!(short > 0)) return widths
    const spare = widths.reduce((a, w) => a + Math.max(0, w - NARROWEST), 0)
    if (!(spare > 0)) return widths.map(() => room / widths.length)
    widths = widths.map(w => w < NARROWEST ? NARROWEST : w - (w - NARROWEST) / spare * short)
    return widths
  },

  // where each page goes, in the window
  frames: function (split, area) {
    const room = area.width - (split.tabs.length - 1) * GUTTER
    const widths = splitView.widths(split, room)
    let x = area.x
    return split.tabs.map(function (id, i) {
      // whole pixels, each page ending where the next gutter starts, the last at the stage's edge
      const start = Math.round(x)
      const end = i === split.tabs.length - 1 ? area.x + area.width : Math.round(x + widths[i])
      x += widths[i] + GUTTER
      return { id, bounds: { x: start, y: area.y, width: end - start, height: area.height } }
    })
  },

  /*
  Put the selected tab's split on screen, or say there's none (webviews.setSelected then shows the one
  page as always). `focus`: give the page with the keys the keyboard.
  */
  stage: function (selectedId, focus) {
    const split = splitView.splitFor(selectedId)
    if (!split || webviews.viewFullscreenMap[selectedId]) {
      splitView.hideDividers()
      splitView.shownSplit = null
      webviews.splitShowsPage = false
      return false
    }
    const area = webviews.getViewBounds()
    // the others' pages made, as the selected one's is
    split.tabs.forEach(function (id) {
      if (!webviews.hasViewForTab(id)) webviews.add(id)
    })
    let panes
    if (splitView.fits(area.width, split.tabs.length)) {
      panes = splitView.frames(split, area)
      splitView.placeDividers(split, panes, area)
    } else {
      // too narrow for all: the page with the keys alone, until there's room again
      panes = [{ id: String(selectedId), bounds: area }]
      splitView.hideDividers()
    }
    splitView.placeGrounds(panes)
    splitView.shownSplit = split.id
    ipc.send('setPaneViews', { panes, focused: String(selectedId), focus: !!focus })
    // the page to come back to, when the split is chosen again
    if (split.focused !== String(selectedId)) {
      split.focused = String(selectedId)
      splitView.patch(split.id, { focused: String(selectedId) })
    }
    document.body.classList.toggle('split-on', panes.length > 1)
    // the address field over the page with the keys (css/tabEditor.css), as Search fits it to its page
    const mine = panes.find(p => p.id === String(selectedId)) || panes[0]
    document.body.style.setProperty('--pane-center', (mine.bounds.x + mine.bounds.width / 2) + 'px')
    document.body.style.setProperty('--pane-width', mine.bounds.width + 'px')
    webviews.splitShowsPage = panes.length > 1 && panes.some(p => p.id !== String(selectedId) && tabs.get(p.id) && tabs.get(p.id).url)
    if (webviews.backdropShown) webviews.setBackdrop(selectedId)
    return true
  },

  // the stage drawn again as it is (after a change to the split)
  show: function () {
    const selected = tabs.getSelected()
    if (!selected) return
    if (!splitView.stage(selected, false)) {
      // no longer a split: the one page, as always
      webviews.setSelected(selected, { focus: false })
    }
  },

  /* ---- the dividers ---- */

  layer: null,
  ensureLayer: function () {
    if (!splitView.layer) {
      splitView.layer = document.createElement('div')
      splitView.layer.id = 'split-dividers'
      document.body.appendChild(splitView.layer)
    }
    return splitView.layer
  },

  hideDividers: function () {
    document.body.classList.remove('split-on')
    splitView.dividers.forEach(d => { d.hidden = true })
    splitView.placeGrounds([])
  },

  // under a page of the split with nothing in it yet: the browser's own ground, as an empty tab has
  grounds: [],
  placeGrounds: function (panes) {
    const layer = splitView.ensureLayer()
    const empty = panes.length > 1 ? panes.filter(p => !(tabs.get(p.id) && tabs.get(p.id).url)) : []
    while (splitView.grounds.length < empty.length) {
      const g = document.createElement('div')
      g.className = 'split-ground'
      layer.insertBefore(g, layer.firstChild)
      splitView.grounds.push(g)
    }
    splitView.grounds.forEach(function (g, i) {
      const pane = empty[i]
      g.hidden = !pane
      if (pane) {
        Object.assign(g.style, { left: pane.bounds.x + 'px', top: pane.bounds.y + 'px', width: pane.bounds.width + 'px', height: pane.bounds.height + 'px' })
      }
    })
  },

  placeDividers: function (split, panes, area) {
    const layer = splitView.ensureLayer()
    while (splitView.dividers.length < MOST - 1) {
      splitView.dividers.push(splitView.makeDivider(splitView.dividers.length, layer))
    }
    splitView.dividers.forEach(function (d, i) {
      if (i < panes.length - 1) {
        const left = panes[i].bounds
        d.hidden = false
        d.style.left = (left.x + left.width) + 'px'
        d.style.top = area.y + 'px'
        d.style.width = GUTTER + 'px'
        d.style.height = area.height + 'px'
      } else {
        d.hidden = true
      }
    })
  },

  makeDivider: function (index, layer) {
    const d = document.createElement('div')
    d.className = 'split-divider'
    d.setAttribute('role', 'separator')
    d.setAttribute('aria-label', l('splitDivider'))
    d.hidden = true
    const pill = document.createElement('div')
    pill.className = 'split-grip'
    d.appendChild(pill)
    layer.appendChild(d)

    // a moment's rest first, so passing over it doesn't flicker
    let dwell = null
    d.addEventListener('mouseenter', function () {
      clearTimeout(dwell)
      dwell = setTimeout(() => d.classList.add('lit'), 100)
    })
    d.addEventListener('mouseleave', function () {
      clearTimeout(dwell)
      if (!d.classList.contains('held')) d.classList.remove('lit')
    })

    d.addEventListener('dblclick', function () {
      splitView.evenAt(index)
    })

    d.addEventListener('contextmenu', function (e) {
      e.preventDefault()
      splitView.dividerMenu(e.clientX, e.clientY)
    })

    d.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.detail > 1) return
      const split = splitView.active()
      if (!split || index + 1 >= split.tabs.length) return
      e.preventDefault()
      d.classList.add('held', 'lit')
      d.setPointerCapture(e.pointerId)
      splitView.dividerBegan(split, index)
      // the pages under the pointer would take it: the browser goes over them, see-through, while it's held
      document.body.classList.add('split-dragging')
      ipc.invoke('raiseBrowserUI', 'split')
      const move = ev => splitView.dividerMoved(split, ev.clientX)
      const up = function (ev) {
        d.removeEventListener('pointermove', move)
        d.removeEventListener('pointerup', up)
        d.removeEventListener('pointercancel', up)
        d.classList.remove('held')
        if (!d.matches(':hover')) d.classList.remove('lit')
        splitView.dividerEnded(split)
        ipc.invoke('lowerBrowserUI', 'split').then(() => document.body.classList.remove('split-dragging'))
      }
      d.addEventListener('pointermove', move)
      d.addEventListener('pointerup', up)
      d.addEventListener('pointercancel', up)
    })
    return d
  },

  drag: null,
  dividerBegan: function (split, index) {
    const area = webviews.getViewBounds()
    const room = area.width - (split.tabs.length - 1) * GUTTER
    // of three or four, as drawn, so the pages don't jump when the hand first moves; of two, as kept
    splitView.live = split.tabs.length > 2 && room > 0
      ? splitView.widths(split, room).map(w => w / room)
      : splitView.shares(split).slice()
    const pair = splitView.live[index] + splitView.live[index + 1]
    splitView.drag = { index, area, room, snapped: Math.abs(splitView.live[index] - pair / 2) < 0.0001 }
  },

  dividerMoved: function (split, x) {
    const drag = splitView.drag
    const shares = splitView.live
    if (!drag || !shares) return
    const { index, area, room } = drag
    // the two pages either side of it share their room between them; the others stay as they are
    const start = shares.slice(0, index).reduce((a, b) => a + b, 0) * room + index * GUTTER
    const both = (shares[index] + shares[index + 1]) * room
    let left = Math.min(Math.max(x - area.x - GUTTER / 2 - start, NARROWEST), both - NARROWEST)
    const half = both / 2
    if (drag.snapped) {
      if (Math.abs(left - half) > UNSNAP) drag.snapped = false
      else left = half
    } else if (Math.abs(left - half) <= SNAP) {
      drag.snapped = true
      left = half
    }
    const first = left / room
    if (first === shares[index]) return
    const next = shares.slice()
    next[index] = first
    next[index + 1] = split.tabs.length === 2 ? 1 - first : (both - left) / room
    splitView.live = next
    // the pages keep up with the hand
    const panes = splitView.frames(split, area)
    splitView.placeDividers(split, panes, area)
    splitView.placeGrounds(panes)
    ipc.send('setPaneBounds', panes)
  },

  dividerEnded: function (split) {
    const shares = splitView.live
    splitView.live = null
    splitView.drag = null
    if (shares) splitView.setSizes(split.id, shares)
  },

  // the two pages either side of divider `index` made even; of two, the whole stage
  evenAt: function (index) {
    const split = splitView.active()
    if (!split || index + 1 >= split.tabs.length) return
    const shares = splitView.shares(split).slice()
    const both = shares[index] + shares[index + 1]
    shares[index] = both / 2
    shares[index + 1] = both / 2
    splitView.setSizes(split.id, shares)
  },

  dividerMenu: function (x, y) {
    const split = splitView.active()
    if (!split) return
    require('remoteMenuRenderer.js').open([
      [
        { label: l('splitSwapPages'), click: () => splitView.swap() },
        { label: l('splitEvenOut'), click: () => splitView.evenOut() }
      ],
      [
        { label: l('splitSeparate'), click: () => splitView.detach(tabs.getSelected()) },
        { label: l(split.tabs.length > 2 ? 'splitCloseAll' : 'splitCloseBoth'), click: () => splitView.closeSplit() }
      ]
    ], Math.round(x), Math.round(y))
  },

  /* ---- a tab's menu ---- */

  menuItems: function (tabId) {
    if (!splitView.enabled()) return []
    const split = splitView.splitFor(tabId)
    const items = []
    if (split) {
      items.push({ label: l('splitRemoveFrom'), click: () => splitView.leave(tabId) })
      if (split.tabs.length > 2) {
        items.push({ label: l('splitSeparateAll'), click: () => splitView.detach(tabId) })
      }
    } else {
      const current = tabs.getSelected()
      const same = String(tabId) === String(current)
      if (same || splitView.canJoin(tabId, current)) {
        items.push({ label: l('splitOpenIn'), click: () => splitView.openInSplit(tabId) })
      }
    }
    return items
  },

  initialize: function () {
    webviews.stage = splitView.stage

    // the controls over a page (main/miniPaneControls.js): each does what its menu item does
    ipc.on('paneControl', function (e, { id, action }) {
      if (!tabs.get(id)) return
      if (action === 'left') splitView.moveInSplit(id, -1)
      else if (action === 'right') splitView.moveInSplit(id, 1)
      else if (action === 'remove') splitView.leave(id)
      else if (action === 'close') require('browserUI.js').closeTab(id)
    })

    // a page of the split clicked into: the keys are its
    ipc.on('paneFocused', function (e, id) {
      const split = splitView.active()
      if (split && split.tabs.includes(String(id)) && String(tabs.getSelected()) !== String(id)) {
        // and the keyboard with them, whichever way the press came
        require('browserUI.js').switchToTab(String(id))
      }
    })

    // a tab opened from a page of a split goes after the split's last page, not between its pages (a new
    // tab goes beside the selected one), as Search keeps a split in one place in the row
    tasks.on('tab-added', function (tabId, tab, options, taskId) {
      const task = tasks.get(taskId)
      if (!task || !task.tabs.has(tabId)) return
      const at = task.tabs.getIndex(tabId)
      splitView.all(task).forEach(function (split) {
        if (split.tabs.includes(String(tabId))) return
        const places = split.tabs.map(id => task.tabs.getIndex(id)).filter(i => i > -1)
        const last = Math.max(...places)
        if (at > Math.min(...places) && at < last) {
          const moved = task.tabs.splice(at, 1)[0]
          task.tabs.splice(last, 0, moved)
          if (task === tasks.getSelected()) splitView.refreshTabs()
        }
      })
    })

    // tabs gone (closed, moved to another task): their splits made sound again
    tasks.on('tab-destroyed', function () {
      splitView.tidy()
    })
    tasks.on('task-selected', function () {
      splitView.tidy()
    })
    // the column marks each split's pages afresh whenever they change (here, or in another window)
    tasks.on('task-updated', function (id, key) {
      if (key === 'splits' && tasks.getSelected() && id === tasks.getSelected().id) {
        require('navbar/tabBar.js').markSplits()
      }
    })
    // an empty page of the split on screen given somewhere to go: its ground gives way to it
    tasks.on('tab-updated', function (id, key) {
      if (key !== 'url') return
      const split = splitView.active()
      if (split && split.tabs.includes(String(id))) {
        splitView.stage(tabs.getSelected(), false)
      }
    })

    // turned off or on: the column and the page drawn again (told once at the start, before any tabs: nothing to do)
    settings.listen('splitView', function () {
      if (!window.tabs || !tasks.getSelected()) return
      splitView.refreshTabs()
      if (tabs.getSelected()) splitView.show()
    })
  }
}

module.exports = splitView
