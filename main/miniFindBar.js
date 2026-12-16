/*
Find in Page (⌘F), as a card floating over the page at its top right, so the page keeps all of its height:
a view of its own over the page (pages lie over the browser's UI, so nothing in the UI can float over them),
the card's size and a little more for its shadow. What it finds and how is the window's UI's to do
(js/findinpage.js): the card says what's typed and pressed, and is told the count.

Over the page you're on (in Split View, the one with the keys), and moved with it; put away while the
browser is over the pages (the address field, a tab carried), and back after.
*/
const miniFindBar = {
  views: new Map(), // win -> { view, ready, open, shown, options }
  // the card (368 x 42) and room round it for its shadow: 10px above (the page's top edge, so nothing
  // covers the toolbar), 16px right, 24px left, 34px below; it sits 10px down and 16px in from the page's corner
  WIDTH: 408,
  HEIGHT: 86,

  entry: function (win) {
    return windowOverlay(miniFindBar.views, win, 'findBar', { open: false, shown: false, options: null })
  },

  // the page it's over: the one with the keys
  pageOf: function (win) {
    const state = windows.getState(win)
    const id = state.selectedView
    const view = id && getView(id)
    return view && win.getContentView().children.includes(view) ? view : null
  },

  open: async function (win, options) {
    const entry = miniFindBar.entry(win)
    entry.open = true
    entry.options = options
    await entry.ready
    miniFindBar.refresh(win, true)
  },

  close: function (win) {
    const entry = miniFindBar.views.get(win)
    if (!entry || !entry.open) return
    entry.open = false
    miniFindBar.refresh(win)
  },

  // shown and placed, or put away, from what's on screen now; focus: give it the keys
  refresh: function (win, focus) {
    const entry = miniFindBar.views.get(win)
    if (!entry || win.isDestroyed() || entry.view.webContents.isDestroyed()) return
    const page = entry.open && miniFindBar.pageOf(win)
    const wanted = !!page && !windows.getState(win).uiRaised
    if (!wanted) {
      if (entry.shown) {
        entry.shown = false
        if (!entry.view.webContents.isDestroyed()) entry.view.webContents.send('findBarHide')
        setTimeout(function () {
          if (!entry.shown && !win.isDestroyed()) {
            try { win.getContentView().removeChildView(entry.view) } catch (e) {}
          }
        }, 220) // once it's gone back up (pages/findBar/findBar.css)
      }
      return
    }
    miniFindBar.place(win)
    // always the topmost: added again, it goes to the top
    win.getContentView().addChildView(entry.view)
    if (!entry.shown || focus) {
      entry.view.webContents.send('findBarShow', Object.assign({ dark: nativeTheme.shouldUseDarkColors, select: !!focus }, entry.options))
    }
    entry.shown = true
    if (focus) {
      entry.view.webContents.focus()
    }
  },

  // at the page's top right, kept inside it when the page is narrow
  place: function (win) {
    const entry = miniFindBar.views.get(win)
    const page = entry && entry.open && miniFindBar.pageOf(win)
    if (!page) return
    const b = page.getBounds()
    const width = Math.min(miniFindBar.WIDTH, b.width)
    entry.view.setBounds({
      x: Math.round(b.x + b.width - width),
      y: Math.round(b.y),
      width,
      height: miniFindBar.HEIGHT
    })
  }
}

function findBarWindow (sender) {
  return windows.getAll().find(w => miniFindBar.views.get(w)?.view.webContents === sender)
}

// from the window's UI (js/findinpage.js)
ipc.on('findBarOpen', function (e, options) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) miniFindBar.open(win, options || {})
})
ipc.on('findBarClose', function (e) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) miniFindBar.close(win)
})
ipc.on('findBarCount', function (e, data) {
  const win = windows.windowFromContents(e.sender)?.win
  const entry = win && miniFindBar.views.get(win)
  if (entry && !entry.view.webContents.isDestroyed()) entry.view.webContents.send('findBarCount', data)
})

// from the card: told to the window's UI, which finds
ipc.on('findBarEvent', function (e, data) {
  const win = findBarWindow(e.sender)
  if (!win || !data || !['input', 'step', 'close', 'follow'].includes(data.type)) return
  getWindowWebContents(win)?.send('findBarEvent', {
    type: data.type,
    text: typeof data.text === 'string' ? data.text : '',
    forward: data.forward !== false
  })
})

nativeTheme.on('updated', function () {
  miniFindBar.views.forEach(function (entry) {
    if (entry.shown && !entry.view.webContents.isDestroyed()) {
      entry.view.webContents.send('findBarTheme', nativeTheme.shouldUseDarkColors)
    }
  })
})
