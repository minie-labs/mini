/*
The side panel's column, as Brave's: Phantom's panel (chrome.sidePanel; the extensions it's for are listed in
main/extensions.js, sidePanelExtensions) at the window's right,
beside the page, which gives it room. Drawn here: the column, its head (the extension's icon and name, and ×) and
the edge that's dragged to make it wider or narrower (kept in settings). The extension's page goes in it in a
view of its own, put where this says (main/sidePanel.js).
*/
const webviews = require('webviews.js')
const settings = require('util/settings/settings.js')

const HEAD = 40 // the head's height, over the panel's page
const MIN = 300
const MAX = 640
const WIDTH = 360

const sidePanel = {
  shown: false,
  applied: 0, // the room taken from the page, as a right margin (js/webviews.js)
  width: WIDTH,
  el: null,

  clampWidth: function (w) {
    // never more than half the window
    return Math.round(Math.max(MIN, Math.min(MAX, Math.min(w, window.innerWidth / 2))))
  },
  // the space between the page and the column: the card's margin, with the page as a card; else none
  gap: function () {
    return webviews.pageInsets.card || 0
  },

  build: function () {
    const el = document.createElement('div')
    el.id = 'side-panel'
    el.hidden = true
    el.innerHTML = '<div class="side-panel-grip"></div>' +
      '<div class="side-panel-head"><img class="side-panel-icon" alt=""><span class="side-panel-name"></span>' +
      '<button type="button" class="side-panel-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7L17 17"/><path d="M17 7L7 17"/></svg></button></div>' +
      '<div class="side-panel-body"></div>'
    document.body.appendChild(el)
    const close = el.querySelector('.side-panel-close')
    close.title = l('closeSidePanel')
    close.setAttribute('aria-label', l('closeSidePanel'))
    close.addEventListener('click', () => ipc.send('sidePanelClose'))
    sidePanel.grip(el.querySelector('.side-panel-grip'))
    sidePanel.el = el
  },

  // its left edge, dragged: wider or narrower. The pages under the pointer would take it, so the browser goes
  // over them, see-through but for the column, while it's held (as split view's divider: js/splitView.js)
  grip: function (g) {
    g.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return
      e.preventDefault()
      try { g.setPointerCapture(e.pointerId) } catch (err) {}
      const startX = e.clientX
      const startWidth = sidePanel.width
      document.body.classList.add('side-panel-dragging')
      ipc.invoke('raiseBrowserUI', 'sidePanel')
      const move = function (ev) {
        sidePanel.width = sidePanel.clampWidth(startWidth + (startX - ev.clientX))
        sidePanel.place()
      }
      const up = function () {
        g.removeEventListener('pointermove', move)
        g.removeEventListener('pointerup', up)
        g.removeEventListener('pointercancel', up)
        settings.set('sidePanelWidth', sidePanel.width)
        ipc.invoke('lowerBrowserUI', 'sidePanel').then(() => document.body.classList.remove('side-panel-dragging'))
      }
      g.addEventListener('pointermove', move)
      g.addEventListener('pointerup', up)
      g.addEventListener('pointercancel', up)
    })
    // double-click: back to its first width
    g.addEventListener('dblclick', function () {
      sidePanel.width = sidePanel.clampWidth(WIDTH)
      settings.set('sidePanelWidth', sidePanel.width)
      sidePanel.place()
    })
  },

  show: function (info) {
    if (!sidePanel.el) sidePanel.build()
    const icon = sidePanel.el.querySelector('.side-panel-icon')
    icon.hidden = !info.icon
    if (info.icon) icon.src = info.icon
    sidePanel.el.querySelector('.side-panel-name').textContent = info.name || ''
    sidePanel.el.title = ''
    if (!sidePanel.shown) {
      sidePanel.shown = true
      sidePanel.width = sidePanel.clampWidth(Number(settings.get('sidePanelWidth')) || WIDTH)
      sidePanel.el.hidden = false
      document.body.classList.add('side-panel-open')
    }
    sidePanel.place()
  },

  hide: function () {
    if (!sidePanel.shown) return
    sidePanel.shown = false
    sidePanel.el.hidden = true
    document.body.classList.remove('side-panel-open')
    sidePanel.setRoom(0)
  },

  // the room the page gives it (its width and the gap), changed by the difference only
  setRoom: function (room) {
    const change = room - sidePanel.applied
    if (!change) return false
    sidePanel.applied = room
    sidePanel.placing = true
    webviews.adjustMargin([0, change, 0, 0])
    sidePanel.placing = false
    return true
  },

  // the column beside the page, and its page put under its head
  place: function () {
    if (!sidePanel.shown || !sidePanel.el) return
    sidePanel.width = sidePanel.clampWidth(sidePanel.width)
    sidePanel.setRoom(sidePanel.width + sidePanel.gap())
    // a page filling the window: no room for it
    if (webviews.viewFullscreenMap[webviews.selectedId]) {
      sidePanel.el.hidden = true
      ipc.send('sidePanelBounds', null)
      return
    }
    sidePanel.el.hidden = false
    const page = webviews.getViewBounds()
    const box = { x: page.x + page.width + sidePanel.gap(), y: page.y, width: sidePanel.width, height: page.height }
    Object.assign(sidePanel.el.style, { left: box.x + 'px', top: box.y + 'px', width: box.width + 'px', height: box.height + 'px' })
    ipc.send('sidePanelBounds', { x: box.x, y: box.y + HEAD, width: box.width, height: Math.max(0, box.height - HEAD) })
  },

  initialize: function () {
    ipc.on('sidePanelShow', (e, info) => sidePanel.show(info || {}))
    ipc.on('sidePanelHide', () => sidePanel.hide())
    // wherever the page goes (the window resized, the tabs folded, the page as a card or not), the column follows
    const resize = webviews.resize
    webviews.resize = function () {
      const result = resize.apply(this, arguments)
      if (sidePanel.shown && !sidePanel.placing) sidePanel.place()
      return result
    }
    window.addEventListener('resize', () => sidePanel.place())
  }
}

module.exports = sidePanel
