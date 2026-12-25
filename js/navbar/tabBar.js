const EventEmitter = require('events')

const webviews = require('webviews.js')
const readerView = require('readerView.js')
const tabAudio = require('tabAudio.js')
const settings = require('util/settings/settings.js')
const urlParser = require('util/urlParser.js')

const tabEditor = require('navbar/tabEditor.js')
const progressBar = require('navbar/progressBar.js')
const permissionRequests = require('navbar/permissionRequests.js')
const motion = require('util/motion.js')

// the letter shown in place of a favicon: the site's first letter, as Search does
function getTabLetter (tabData) {
  var domain = urlParser.getDomain(tabData.url || '').replace(/^www\./, '')
  var source = (!urlParser.isInternalURL(tabData.url) && domain) || tabData.title || ''
  var match = source.match(/[\p{L}\p{N}]/u)
  return match ? match[0].toUpperCase() : ''
}

const tabBar = {
  navBar: document.getElementById('navbar'),
  container: document.getElementById('tabs'),
  containerInner: document.getElementById('tabs-inner'),
  tabElementMap: {}, // tabId: tab element
  events: new EventEmitter(),
  getTab: function (tabId) {
    return tabBar.tabElementMap[tabId]
  },
  setActiveTab: function (tabId) {
    // (a real tab: never one closing and fading out, removeTab)
    var activeTab = tabBar.containerInner.querySelector('.tab-item.active[data-tab]')

    if (activeTab) {
      activeTab.classList.remove('active')
      activeTab.removeAttribute('aria-selected')
    }

    var el = tabBar.getTab(tabId)
    el.classList.add('active')
    el.setAttribute('aria-selected', 'true')
    // the ground glides there from the tab it was on (js/navbar/tabLens.js)
    require('navbar/tabLens.js').moved(activeTab, el)

    requestAnimationFrame(function () {
      // 'nearest' only scrolls the list when the row is out of sight (across the top, sideways too)
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      // and once more after the tabs have settled to their widths (a tab just added shrinks the others)
      setTimeout(function () {
        if (el.isConnected && el.classList.contains('active')) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }, 260)
    })
  },
  createTab: function (data) {
    var tabEl = document.createElement('div')
    tabEl.className = 'tab-item'
    tabEl.setAttribute('data-tab', data.id)
    tabEl.setAttribute('role', 'tab')

    tabEl.appendChild(progressBar.create())

    // favicon, or the site's first letter

    var mark = document.createElement('span')
    mark.className = 'tab-mark'
    // a click on it is a click on the tab; the site's menu is the right-click's (below)
    tabEl.appendChild(mark)

    // title

    var titleContainer = document.createElement('div')
    titleContainer.className = 'title-container'

    var title = document.createElement('span')
    title.className = 'title'
    titleContainer.appendChild(title)

    tabEl.appendChild(titleContainer)

    // icons, after the title

    var iconArea = document.createElement('span')
    iconArea.className = 'tab-icon-area'

    iconArea.appendChild(readerView.getButton(data.id))
    iconArea.appendChild(tabAudio.getButton(data.id))

    if (data.private) {
      var pbIcon = document.createElement('span')
      pbIcon.className = 'icon-tab-is-private tab-icon tab-info-icon'
      pbIcon.innerHTML = require('util/icons.js').svg('eyeOff')
      pbIcon.title = l('privateTab')
      iconArea.appendChild(pbIcon)
    }

    var closeTabButton = document.createElement('button')
    closeTabButton.className = 'tab-icon tab-close-button'
    closeTabButton.tabIndex = -1
    // drawn fine, like the other controls (css/tabBar.css, .sidebar-button svg)
    closeTabButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 19L5 5"/><path d="M19 5L5 19"/></svg>'

    closeTabButton.addEventListener('click', function (e) {
      tabBar.events.emit('tab-closed', data.id)
      // prevent the searchbar from being opened
      e.stopPropagation()
    })

    iconArea.appendChild(closeTabButton)

    tabEl.appendChild(iconArea)

    /*
    Icons only (css/layouts.css): the close cross, as Search's (SideIcons.swift): a small disc on the
    tile's top-left corner, a little past it, on the tab you're on only, and only once the pointer has
    stayed a moment, so passing over the column, or a click on the tile for its address, can't close it.
    */
    var cornerClose = document.createElement('button')
    cornerClose.className = 'tab-corner-close'
    cornerClose.tabIndex = -1
    cornerClose.setAttribute('aria-label', l('closeTab'))
    cornerClose.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 19L5 5"/><path d="M19 5L5 19"/></svg>'
    cornerClose.addEventListener('click', function (e) {
      e.stopPropagation()
      if (tabEl.classList.contains('cross-ready')) {
        tabBar.events.emit('tab-closed', data.id)
      } else if (tabs.getSelected() !== data.id) {
        tabBar.events.emit('tab-selected', data.id)
      } else {
        tabEditor.show(data.id)
      }
    })
    tabEl.appendChild(cornerClose)
    tabEl.appendChild(tabAudio.getCornerButton(data.id))
    var crossTimer = null
    var dwell = function () {
      clearTimeout(crossTimer)
      tabEl.classList.remove('cross-ready')
      crossTimer = setTimeout(function () {
        if (tabs.getSelected() === data.id && tabEl.matches(':hover')) {
          tabEl.classList.add('cross-ready')
        }
      }, 500)
    }
    tabEl.addEventListener('mouseenter', dwell)
    // picked with this press: the tab now on screen, its cross after the same wait
    tabEl.addEventListener('mousedown', function (e) {
      if (!e.target.closest('.tab-corner-close, .tab-corner-speaker')) dwell()
    })
    tabEl.addEventListener('mouseleave', function () {
      clearTimeout(crossTimer)
      tabEl.classList.remove('cross-ready')
    })

    // click to switch to a tab, or to type a new address in the tab that's already open
    tabEl.addEventListener('click', function (e) {
      // ⌥-click: beside the page on screen, in Split View (js/splitView.js)
      if (e.altKey && require('splitView.js').enabled()) {
        require('splitView.js').optionClick(data.id)
        return
      }
      // ⌘- or ⇧-click: picked, not gone to (js/tabSelection.js); a plain click lets the picked ones go
      if (e.metaKey || e.shiftKey) {
        require('tabSelection.js').click(data.id, e)
        return
      }
      require('tabSelection.js').clear()
      if (tabs.getSelected() !== data.id) {
        tabBar.events.emit('tab-selected', data.id)
      } else {
        tabEditor.show(data.id)
      }
    })

    // a right-click: one menu. On one of several picked tabs, theirs (js/tabSelection.js); otherwise the
    // tab's own, as Search's (its Site Information… opens the site's menu)
    tabEl.addEventListener('contextmenu', function (e) {
      const tab = tabs.get(data.id)
      if (!tab) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      const tabSelection = require('tabSelection.js')
      if (tabSelection.isPicked(data.id) && tabSelection.count() > 1) {
        tabSelection.menu(data.id, e.clientX, e.clientY)
      } else {
        tabSelection.clear()
        require('navbar/tabContextMenu.js').show(data.id, e.clientX, e.clientY)
      }
    })

    tabEl.addEventListener('auxclick', function (e) {
      if (e.button === 1) { // middle click closes the tab
        tabBar.events.emit('tab-closed', data.id)
      }
    })

    tabBar.updateTab(data.id, tabEl)

    return tabEl
  },
  // what a tab wears beside its title (Settings > Tabs > Tabs show), as Search's "Tabs show":
  // 'icons', the site's icon (its letter when it has none); 'letters'; or 'none', the title alone
  markStyle: 'icons',
  updateMark: function (tabData, tabEl) {
    var mark = tabEl.querySelector('.tab-mark')
    var faviconURL = tabBar.markStyle === 'icons' && tabData.favicon && tabData.favicon.url

    if (faviconURL) {
      if (mark.getAttribute('data-favicon') === faviconURL) {
        return
      }
      mark.setAttribute('data-favicon', faviconURL)
      mark.classList.add('has-favicon')
      mark.textContent = ''

      /*
      Mini's own pages (Settings, History...) draw their icon as a line drawing in one grey: in the tab it's
      drawn in the tab's own colour instead, as its title is, so it's as bright in dark mode, and on the tab
      you're on, as Search's
      */
      var url = (tabs.get(tabData.id) || tabData).url || ''
      if (/^data:image\/svg\+xml,/.test(faviconURL) && /^mini:\/\/app\//.test(url)) {
        var glyph = document.createElement('span')
        glyph.className = 'tab-page-icon'
        glyph.style.setProperty('--page-icon', 'url("' + faviconURL.replace(/"/g, '%22') + '")')
        mark.appendChild(glyph)
        mark.classList.toggle('is-empty', false)
        return
      }

      var img = document.createElement('img')
      img.decoding = 'async'
      img.alt = ''
      img.draggable = false
      img.addEventListener('error', function () {
        // fall back to the letter if the icon can't be loaded
        mark.removeAttribute('data-favicon')
        mark.classList.remove('has-favicon')
        mark.textContent = getTabLetter(tabs.get(tabData.id) || tabData)
      })
      img.src = faviconURL
      mark.appendChild(img)
    } else {
      mark.removeAttribute('data-favicon')
      mark.classList.remove('has-favicon')
      mark.textContent = getTabLetter(tabData)
    }

    mark.classList.toggle('is-empty', !mark.classList.contains('has-favicon') && !mark.textContent)
  },
  updateTab: function (tabId, tabEl = tabBar.getTab(tabId)) {
    var tabData = tabs.get(tabId)

    // update tab title
    var tabTitle

    const isNewTab = tabData.url === '' || tabData.url === urlParser.parse('mini://newtab')
    if (isNewTab) {
      tabTitle = l('newTabLabel')
    } else if (tabData.title) {
      tabTitle = tabData.title
    } else if (tabData.loaded || tabData.url) {
      // no title (yet): its address, rather than New Tab, while a page without one loads
      tabTitle = tabData.url
    }

    tabTitle = (tabTitle || l('newTabLabel')).substring(0, 500)

    var titleEl = tabEl.querySelector('.title')
    if (titleEl.textContent !== tabTitle) {
      titleEl.textContent = tabTitle
    }

    var hoverText = tabTitle
    var domain = urlParser.getDomain(tabData.url)
    if (domain && !urlParser.isInternalURL(tabData.url)) {
      hoverText += '\n' + domain.replace(/^www\./, '')
    }
    if (tabData.private) {
      hoverText += ' (' + l('privateTab') + ')'
    }
    tabEl.title = hoverText

    tabEl.classList.toggle('is-new-tab', isNewTab)
    // a site whose page isn't loaded (not opened since Mini started, or put to sleep): its mark faded and
    // greyed, as Search's (css/barOptions.css; Settings › Tabs › Advanced › Dim tabs that aren't loaded)
    tabEl.classList.toggle('not-loaded', !tabData.hasWebContents && !isNewTab && !!tabData.url)

    tabBar.updateMark(tabData, tabEl)

    // update tab audio icon
    tabEl.querySelectorAll('.tab-audio-button, .tab-corner-speaker').forEach(button => tabAudio.updateButton(tabId, button))

    var iconArea = tabEl.querySelector('.tab-icon-area')

    iconArea.querySelectorAll('.permission-request-icon').forEach(el => el.remove())

    permissionRequests.getButtons(tabId).reverse().forEach(function (button) {
      iconArea.insertBefore(button, iconArea.firstChild)
    })

    // not secure: an open lock; a certificate that didn't check out, gone past all the same, in red, as
    // Chrome's "Not secure". Secure, and Mini's own pages (null: js/webviews.js), nothing
    var insecureIcon = iconArea.querySelector('.icon-tab-not-secure')
    if (tabData.secure !== false && insecureIcon) {
      insecureIcon.remove()
    } else if (tabData.secure === false) {
      if (!insecureIcon) {
        insecureIcon = document.createElement('span')
        insecureIcon.className = 'icon-tab-not-secure tab-icon tab-info-icon'
        insecureIcon.innerHTML = require('util/icons.js').svg('unlock')
        iconArea.insertBefore(insecureIcon, iconArea.querySelector('.tab-close-button'))
      }
      insecureIcon.classList.toggle('certificate-error', !!tabData.certificateError)
      insecureIcon.title = tabData.certificateError ? l('certificateNotValid') : l('connectionNotSecure')
    }
  },
  updateAll: function () {
    tabBar.tabElementMap = {}

    // build the list off-document, then swap it in with one layout
    var fragment = document.createDocumentFragment()
    tabs.get().forEach(function (tab) {
      var el = tabBar.createTab(tab)
      fragment.appendChild(el)
      tabBar.tabElementMap[tab.id] = el
    })
    var hadTabs = tabBar.containerInner.childElementCount > 0
    tabBar.containerInner.replaceChildren(fragment)
    tabBar.markSplits()
    require('tabSelection.js').render()

    if (tabs.getSelected()) {
      tabBar.setActiveTab(tabs.getSelected())
    }

    // another task's tabs (or the same ones, laid out again): they come in together, from a little
    // way along the strip, rather than replacing the old ones in one frame
    if (hadTabs && tabBar.moves()) {
      var along = document.body.classList.contains('tabs-top') ? 'translateX(-10px)' : 'translateY(-6px)'
      tabBar.containerInner.animate([{ opacity: 0, transform: along }, { opacity: 1, transform: 'none' }], { duration: 220, easing: motion.ease })
    }
  },
  /*
  A split's pages (js/splitView.js) read as one thing, as Search's (SplitTabItem.swift): one under the
  other in the column (side by side across the top), on a faint ground of their own with an outline
  round them, and a fine line between each two while neither is lit.
  */
  markSplits: function () {
    tabBar.containerInner.querySelectorAll('.split-member').forEach(function (el) {
      el.classList.remove('split-member', 'split-first', 'split-last')
      el.removeAttribute('data-split')
    })
    var splitView = require('splitView.js')
    if (!splitView.enabled()) {
      return
    }
    splitView.all().forEach(function (split) {
      split.tabs.forEach(function (id, i) {
        var el = tabBar.getTab(id)
        if (!el) return
        el.classList.add('split-member')
        el.classList.toggle('split-first', i === 0)
        el.classList.toggle('split-last', i === split.tabs.length - 1)
        el.setAttribute('data-split', split.id)
      })
    })
  },
  // motion is wanted (not reduced) and possible
  moves: function () {
    return !motion.reduced() && !!tabBar.containerInner.animate
  },
  addTab: function (tabId) {
    var tab = tabs.get(tabId)
    var index = tabs.getIndex(tabId)

    var before = tabBar.tabPositions()
    var tabEl = tabBar.createTab(tab)
    tabBar.containerInner.insertBefore(tabEl, tabBar.containerInner.childNodes[index] || null)
    tabBar.tabElementMap[tabId] = tabEl

    // a new tab grows into its place, and the ones after it slide along to make room
    if (tabBar.moves()) {
      tabBar.slideFrom(before, tabEl)
      tabEl.animate([{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: motion.ease })
    }
  },
  removeTab: function (tabId) {
    var tabEl = tabBar.getTab(tabId)
    if (tabEl) {
      // The tab does not have a corresponding .tab-item element.
      // This happens when destroying tabs from other task where this .tab-item is not present
      var before = tabBar.moves() ? tabBar.tabPositions() : null
      var ghost = null
      if (before && tabEl.isConnected) {
        // what it looked like stays where it was, fading out, while the ones after it close the gap
        ghost = tabEl.cloneNode(true)
        ghost.classList.add('tab-leaving')
        ghost.removeAttribute('data-tab')
        // no longer the tab you're on, even if it was: the next one is lit where it is, and the ground
        // doesn't glide over from where this one is fading out
        ghost.classList.remove('active', 'lens-landing')
        ghost.removeAttribute('aria-selected')
        ghost.style.position = 'absolute'
        ghost.style.left = tabEl.offsetLeft + 'px'
        ghost.style.top = tabEl.offsetTop + 'px'
        ghost.style.width = tabEl.offsetWidth + 'px'
        ghost.style.height = tabEl.offsetHeight + 'px'
        ghost.style.margin = '0'
      }
      tabBar.containerInner.removeChild(tabEl)
      delete tabBar.tabElementMap[tabId]
      if (ghost) {
        tabBar.containerInner.appendChild(ghost)
        tabBar.slideFrom(before)
        ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.94)' }], { duration: 160, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }).finished.then(() => ghost.remove(), () => ghost.remove())
      }
    }
  },
  /*
  Tabs moving to new places slide there rather than jump (FLIP): where each one was is noted, the
  order changes, and each is drawn from its old place to its new one with a transform alone, so
  nothing is laid out again frame by frame. Tabs are known by their id, so this works even when the
  list is rebuilt (moving a tab with the keyboard).
  */
  reorderDuration: 180,
  tabPositions: function () {
    var positions = new Map()
    tabBar.containerInner.querySelectorAll('.tab-item').forEach(function (el) {
      positions.set(el.getAttribute('data-tab'), { x: el.offsetLeft, y: el.offsetTop })
    })
    return positions
  },
  /*
  What slides is what a tab draws (its background layer, ::before, and its contents), never the tab's
  own box. Dragging decides where a tab goes by measuring the boxes under the pointer; if the boxes
  moved with the slide, a neighbour sliding away would look like it was back under the pointer, the
  tab would be put back, the neighbour would slide back, and so on: the neighbour shook.
  */
  slideFrom: function (before, skip) {
    if (motion.reduced()) {
      return
    }
    var options = { duration: tabBar.reorderDuration, easing: motion.ease }
    tabBar.containerInner.querySelectorAll('.tab-item').forEach(function (el) {
      var was = before.get(el.getAttribute('data-tab'))
      if (el === skip || !was || !el.animate) {
        return
      }
      var dx = was.x - el.offsetLeft
      var dy = was.y - el.offsetTop
      if (!dx && !dy) {
        return
      }
      var frames = [
        { transform: 'translate(' + dx + 'px, ' + dy + 'px)' },
        { transform: 'none' }
      ]
      Array.from(el.children).forEach(function (child) {
        child.animate(frames, options)
      })
      el.animate(frames, Object.assign({ pseudoElement: '::before' }, options))
    })
  },
  animateReorder: function (change) {
    var before = tabBar.tabPositions()
    change()
    tabBar.slideFrom(before)
  },
  /*
  Reordering tabs by dragging: the tab picked up follows the pointer along the row (or column), and
  goes wherever its own middle is relative to the middles of the others; they slide aside to make
  room (slideFrom). Positions are only ever measured from the tabs' boxes, which never move while
  sliding, so where the tab belongs can't flicker between two places.
  */
  dragDirection: 'vertical',
  setDirection: function (direction) {
    tabBar.dragDirection = direction
  },
  initializeTabDragging: function () {
    var container = tabBar.containerInner
    var drag = null
    var startThreshold = 4
    var horizontal = function () { return tabBar.dragDirection === 'horizontal' }

    function others () {
      return Array.from(container.children).filter(el => el.classList.contains('tab-item') && el !== drag.el)
    }

    /*
    The tab in hand where this page can't draw it, over the pages or out of the window: a copy of it under the
    pointer, in a window of its own (main/miniTabGhost.js)
    */
    function ghost (on) {
      if (!drag || drag.ghost === on) return
      drag.ghost = on
      if (on) {
        var tab = tabs.get(drag.el.getAttribute('data-tab'))
        ipc.send('tabGhostShow', { title: (tab && tab.title) || l('newTabLabel'), width: drag.width, height: drag.height, grabX: drag.grabX, grabY: drag.grabY })
      } else {
        ipc.send('tabGhostHide')
      }
    }

    function outsideWindow (e) {
      return e.clientX < 0 || e.clientY < 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight
    }

    // where the dragged tab's middle is now, along the row or column
    function draggedMiddle (e) {
      return horizontal()
        ? e.clientX - drag.grabX + drag.width / 2
        : e.clientY - drag.grabY + drag.height / 2
    }

    // the tab it should go before: the first whose middle is past the dragged tab's middle
    function placeFor (middle) {
      return others().find(function (el) {
        var r = el.getBoundingClientRect()
        return horizontal() ? (r.left + r.width / 2 > middle) : (r.top + r.height / 2 > middle)
      }) || null
    }

    // follow the pointer, from wherever the tab's place in the list is now
    function follow (e) {
      var box = drag.el.getBoundingClientRect()
      var current = new DOMMatrixReadOnly(getComputedStyle(drag.el).transform)
      if (horizontal()) {
        var layoutLeft = box.left - current.m41
        drag.el.style.transform = 'translateX(' + Math.round(e.clientX - drag.grabX - layoutLeft) + 'px)'
      } else {
        var layoutTop = box.top - current.m42
        drag.el.style.transform = 'translateY(' + Math.round(e.clientY - drag.grabY - layoutTop) + 'px)'
      }
    }

    container.addEventListener('pointerdown', function (e) {
      // not from a button on the tab (close, a permission asked); the marks that only say something (private,
      // not secure) carry it like the rest of the tab
      if (e.button !== 0 || e.target.closest('.tab-close-button, .tab-icon:not(.tab-info-icon), .tab-corner-close, .tab-corner-speaker')) {
        return
      }
      var el = e.target.closest('.tab-item')
      if (!el) {
        return
      }
      var r = el.getBoundingClientRect()
      drag = {
        el: el,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        // where in the tab it was taken hold of
        grabX: e.clientX - r.left,
        grabY: e.clientY - r.top,
        width: r.width,
        height: r.height,
        started: false,
        startIndex: Array.from(container.children).indexOf(el)
      }
    })

    window.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.pointerId) {
        return
      }
      if (!drag.started) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < startThreshold) {
          return
        }
        drag.started = true
        drag.el.classList.add('is-dragging')
        document.body.classList.add('tabs-reordering')
        try { container.setPointerCapture(e.pointerId) } catch (err) {}
        // carried out over a page, it can split it (js/splitDrop.js)
        require('splitDrop.js').begin(drag.el.getAttribute('data-tab'))
      }

      // out of the window (to another, or a window of its own when let go): no split offered, nothing moves here
      if (outsideWindow(e)) {
        require('splitDrop.js').show(null, null)
        drag.el.classList.add('carried-out')
        ghost(true)
        return
      }

      // over the pages: the tab isn't moved a place meanwhile
      if (require('splitDrop.js').move(e.clientX, e.clientY)) {
        drag.el.classList.add('carried-out')
        ghost(true)
        return
      }
      drag.el.classList.remove('carried-out')
      ghost(false)

      var place = placeFor(draggedMiddle(e))
      var next = drag.el.nextElementSibling
      while (next && !next.classList.contains('tab-item')) {
        next = next.nextElementSibling
      }
      if (place !== next) {
        var before = tabBar.tabPositions()
        container.insertBefore(drag.el, place)
        tabBar.slideFrom(before, drag.el)
      }
      follow(e)
    })

    function finish (e) {
      if (!drag || (e && e.pointerId !== drag.pointerId)) {
        return
      }
      var d = drag
      if (d.ghost) ipc.send('tabGhostHide')
      drag = null
      try { container.releasePointerCapture(d.pointerId) } catch (err) {}
      if (!d.started) {
        return
      }

      // let go out of the window (below); over a page (split there, or nothing), or put back with Esc: the
      // column stays as it was
      var splitDrop = require('splitDrop.js')
      var outside = !!e && e.type === 'pointerup' && outsideWindow(e) && !splitDrop.cancelled
      var leftAlone = outside ? (splitDrop.clear(), false) : (splitDrop.finish() || splitDrop.cancelled)
      splitDrop.cancelled = false
      d.el.classList.remove('carried-out')

      // settle into its place
      var from = getComputedStyle(d.el).transform
      d.el.style.transform = ''
      d.el.classList.remove('is-dragging')
      document.body.classList.remove('tabs-reordering')
      if (from && from !== 'none' && d.el.animate && !motion.reduced()) {
        d.el.animate([{ transform: from }, { transform: 'none' }], { duration: 160, easing: motion.ease })
      }

      // the click that ends a drag (it comes straight after the pointer is let go) doesn't also pick the tab
      var swallow = function (ev) {
        ev.stopPropagation()
        ev.preventDefault()
      }
      window.addEventListener('click', swallow, true)
      setTimeout(function () {
        window.removeEventListener('click', swallow, true)
      }, 0)

      if (leftAlone) {
        tabBar.updateAll()
        return
      }

      /*
      Let go outside the window: onto another of Mini's windows, into the task it shows; where there's none,
      a window of its own there (js/navbar/tabContextMenu.js). The row is put back as it was meanwhile.
      */
      if (outside) {
        var outId = d.el.getAttribute('data-tab')
        var dropAt = { x: Math.round(e.screenX), y: Math.round(e.screenY) }
        tabBar.updateAll()
        ipc.invoke('windowAtPoint', dropAt).then(function (windowId) {
          var tabMenu = require('navbar/tabContextMenu.js')
          if (windowId) {
            tabMenu.moveToWindow(outId, windowId)
          } else {
            tabMenu.moveToNewWindow(outId, dropAt)
          }
        })
        return
      }

      // remember the new order
      var tabId = d.el.getAttribute('data-tab')
      var nextTab = d.el.nextElementSibling
      while (nextTab && !nextTab.classList.contains('tab-item')) {
        nextTab = nextTab.nextElementSibling
      }
      // the picked tabs, in their order before the move (js/tabSelection.js)
      var tabSelection = require('tabSelection.js')
      var carried = tabSelection.isPicked(tabId) && tabSelection.count() > 1 ? tabSelection.picked() : null
      var oldTab = tabs.splice(tabs.getIndex(tabId), 1)[0]
      var newIdx = nextTab ? tabs.getIndex(nextTab.getAttribute('data-tab')) : tabs.count()
      tabs.splice(newIdx, 0, oldTab)
      // carried together, as Search carries them: the block, in its order, where the tab was let go, before
      // the first tab after it that isn't one of them
      if (carried) {
        var order = tabs.get().map(t => t.id)
        var at = order.indexOf(tabId)
        var before = order.slice(at + 1).find(id => !carried.includes(id)) || null
        var block = carried.map(id => tabs.splice(tabs.getIndex(id), 1)[0])
        var place = before ? tabs.getIndex(before) : tabs.count()
        block.forEach((t, i) => tabs.splice(place + i, 0, t))
      }
      // a split's pages kept together (js/splitView.js)
      require('splitView.js').afterMove(tabId)
    }
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }
}

/*
Tab loading and progress bar status. A page in another task goes on loading too (its row isn't drawn,
and it isn't among this task's tabs): kept in its own task, so it isn't thought still loading on coming back
*/
function setLoaded (tabId, loaded) {
  const task = tasks.getTaskContainingTab(tabId)
  if (task) task.tabs.update(tabId, { loaded })
  const el = tabBar.getTab(tabId)
  if (el) progressBar.update(el.querySelector('.progress-bar'), loaded ? 'finish' : 'start')
  return !!el
}

webviews.bindEvent('did-start-loading', function (tabId) {
  setLoaded(tabId, false)
})

webviews.bindEvent('did-stop-loading', function (tabId) {
  if (setLoaded(tabId, true)) tabBar.updateTab(tabId)
})

settings.listen('tabMark', function (value) {
  tabBar.markStyle = (value === 'letters' || value === 'none') ? value : 'icons'
  document.body.classList.toggle('tab-mark-none', tabBar.markStyle === 'none')
  for (var id in tabBar.tabElementMap) {
    if (tabs.get(id)) {
      tabBar.updateMark(tabs.get(id), tabBar.tabElementMap[id])
    }
  }
})

tasks.on('tab-updated', function (id, key) {
  var updateKeys = ['title', 'secure', 'url', 'muted', 'hasAudio', 'favicon', 'hasWebContents']
  // a tab drawn here (one in another task, whose page goes on loading, isn't)
  if (updateKeys.includes(key) && tabBar.getTab(id)) {
    tabBar.updateTab(id)
  }
})

permissionRequests.onChange(function (tabId) {
  if (tabs.get(tabId)) {
    tabBar.updateTab(tabId)
  }
})

tabBar.initializeTabDragging()

/*
Across the top, the row scrolls sideways: a trackpad's sideways swipe does that by itself; a mouse wheel
(up and down only) is turned sideways here. A wheel's notches glide, one easing toward the last target
rather than a jump per notch; a trackpad's fine steps (already smooth) are followed as they come.
*/
;(function () {
  const row = tabBar.containerInner
  let target = null
  let frame = null
  function glide () {
    const max = row.scrollWidth - row.clientWidth
    target = Math.max(0, Math.min(max, target))
    const step = (target - row.scrollLeft) * 0.28
    if (Math.abs(target - row.scrollLeft) < 1) {
      row.scrollLeft = target
      target = null
      frame = null
      return
    }
    row.scrollLeft += step
    frame = requestAnimationFrame(glide)
  }
  row.addEventListener('wheel', function (e) {
    if (!document.body.classList.contains('tabs-top') || e.ctrlKey) return
    if (row.scrollWidth <= row.clientWidth) return
    // sideways already (a trackpad): the browser scrolls it
    if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) {
      if (frame) { cancelAnimationFrame(frame); frame = null; target = null }
      return
    }
    e.preventDefault()
    const lines = e.deltaMode === 1 ? 40 : (e.deltaMode === 2 ? row.clientWidth : 1)
    const delta = e.deltaY * lines
    // a wheel's notch: big and whole; a trackpad's: small steps, many of them
    const notch = e.deltaMode !== 0 || (e.wheelDeltaY && e.wheelDeltaY % 120 === 0) || Math.abs(delta) >= 50
    if (!notch) {
      if (frame) { cancelAnimationFrame(frame); frame = null; target = null }
      row.scrollLeft += delta
      return
    }
    target = (target === null ? row.scrollLeft : target) + delta
    if (!frame) frame = requestAnimationFrame(glide)
  }, { passive: false })
})()

tabBar.container.addEventListener('dragover', e => e.preventDefault())

tabBar.container.addEventListener('drop', e => {
  e.preventDefault()
  var data = e.dataTransfer
  var path = data.files[0] ? 'file://' + electron.webUtils.getPathForFile(data.files[0]) : data.getData('text')
  if (!path) {
    return
  }
  if (tabEditor.isShown || tabs.isEmpty()) {
    webviews.update(tabs.getSelected(), path)
    tabEditor.hide()
  } else {
    require('browserUI.js').addTab(tabs.add({
      url: path,
      private: tabs.get(tabs.getSelected()).private
    }), { enterEditMode: false, openInBackground: !settings.get('openTabsInForeground') })
  }
})

module.exports = tabBar
