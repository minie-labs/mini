/*
Tooltips for Mini's own buttons, in its design system (js/util/tooltip.js asks): a view of their own, just
the tip's size, above everything in the window, so a tip beside the column can lie over the page.
Never takes the pointer: the view is placed a few pixels off the button and only while it's shown.
*/
const miniTooltip = {
  views: new Map(), // win -> { view, ready, request }
  nextId: 1,
  entry: function (win) {
    return windowOverlay(miniTooltip.views, win, 'tooltip', { request: null, shown: false })
  },
  show: async function (win, request) {
    if (!win || win.isDestroyed() || !request) return
    const entry = miniTooltip.entry(win)
    request.id = miniTooltip.nextId++
    entry.request = request
    await entry.ready
    if (entry.request !== request || entry.view.webContents.isDestroyed()) return
    entry.view.webContents.send('tooltipShow', { id: request.id, text: request.text, dark: nativeTheme.shouldUseDarkColors })
  },
  // the page has measured itself: placed beside or under the button, kept inside the window
  place: function (win, size) {
    const entry = miniTooltip.views.get(win)
    const r = entry && entry.request
    if (!r || r.id !== size.id || win.isDestroyed()) return
    const bounds = win.getContentBounds()
    const a = r.anchor
    const gap = 6
    let tipX, tipY
    if (r.side === 'right') {
      tipX = a.x + a.width + gap
      tipY = a.y + a.height / 2 - size.tip.height / 2
    } else if (r.side === 'left') {
      tipX = a.x - gap - size.tip.width
      tipY = a.y + a.height / 2 - size.tip.height / 2
    } else {
      tipX = a.x + a.width / 2 - size.tip.width / 2
      tipY = a.y + a.height + gap
    }
    tipX = Math.max(4, Math.min(tipX, bounds.width - size.tip.width - 4))
    tipY = Math.max(4, Math.min(tipY, bounds.height - size.tip.height - 4))
    entry.view.setBounds({
      x: Math.round(tipX - size.tip.x),
      y: Math.round(tipY - size.tip.y),
      width: size.width,
      height: size.height
    })
    win.getContentView().addChildView(entry.view)
    entry.shown = true
    entry.view.webContents.send('tooltipPlaced')
  },
  hide: function (win) {
    const entry = miniTooltip.views.get(win)
    if (!entry) return
    entry.request = null
    if (entry.shown) {
      entry.shown = false
      try { win.getContentView().removeChildView(entry.view) } catch (e) {}
    }
  }
}

ipc.on('tooltipShow', function (e, request) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win && request && typeof request.text === 'string' && request.anchor) {
    miniTooltip.show(win, request)
  }
})
ipc.on('tooltipHide', function (e) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) miniTooltip.hide(win)
})
ipc.on('tooltipSize', function (e, size) {
  for (const [win, entry] of miniTooltip.views) {
    if (entry.view.webContents === e.sender) {
      miniTooltip.place(win, size)
      return
    }
  }
})
