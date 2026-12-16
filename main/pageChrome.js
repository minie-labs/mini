/*
What's around the page, drawn in the main process (Settings > Appearance > Window):

- The page as a card: its view's corners rounded (the margin round it is left by js/webviews.js).
- Its bounds eased to a new place when the margins change, rather than jumping (setBounds, animate).
- The loading line: a thin line along the page's top while it loads, in a view of its own above
  the page (the browser UI is under the page, so it can't draw there); js/navbar/loadingLine.js says
  where and how far.
*/
const pageChrome = {
  cornerRadius: 0,
  /*
  The card's corners, Apple's continuous curve (as css/squircle.css draws the fields), same radius. A native
  view's corners can only be circular, so the page carries the squircle itself: a style put into it, a
  layer fixed over its viewport that lets every click through and paints the frame's colour outside the
  curve, and a hairline inside it, so the edge shows on a page of the frame's own colour. It moves and resizes with the page, so nothing has to follow it. The native corner stays,
  a little tighter (9px, inside the squircle everywhere: it never shows), for a page the style can't reach.
  */
  corners: function (view) {
    if (view && view.setBorderRadius) {
      try {
        view.setBorderRadius(pageChrome.cornerRadius ? Math.min(pageChrome.cornerRadius, 9) : 0)
      } catch (e) {}
    }
    pageChrome.mask(view)
  },
  // the card's edge: a faint line, dark on a light page, light on a dark one
  edgeColor: function () {
    // a little firmer with the frame in the page's own colour (Settings › Appearance › Advanced › Column in the
    // page's colour), where the edge is all that sets the card apart (css/barOptions.css has the same)
    if (settings.get('columnPageColor') === true) {
      return nativeTheme.shouldUseDarkColors ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.16)'
    }
    return nativeTheme.shouldUseDarkColors ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'
  },
  maskCSS: function (view) {
    // a page in a small window isn't a card (main/miniSmallWindow.js)
    if (!pageChrome.cornerRadius || view.small) return null
    // in the page's own pixels: its zoom scales them, so they're scaled back
    let zoom = 1
    try { zoom = view.webContents.getZoomFactor() || 1 } catch (e) {}
    const px = v => (Math.round(v / zoom * 100) / 100) + 'px'
    return 'html::after{content:"" !important;display:block !important;position:fixed !important;' +
      'left:0 !important;top:0 !important;right:auto !important;bottom:auto !important;' +
      'width:100vw !important;height:100vh !important;margin:0 !important;padding:0 !important;' +
      'border:0 !important;background:none !important;transform:none !important;filter:none !important;' +
      'opacity:1 !important;animation:none !important;transition:none !important;' +
      'pointer-events:none !important;z-index:2147483647 !important;' +
      // 1.25 x the corner, at superellipse(1.4): Apple's curve (css/squircle.css)
      'border-radius:' + px(pageChrome.cornerRadius * 1.25) + ' !important;corner-shape:superellipse(1.4) !important;' +
      // the frame's colour outside the curve, and a hairline just inside it: the card's edge, seen even where
      // the page is the frame's own colour (as Search's card has it)
      'box-shadow:0 0 0 ' + px(24) + ' ' + windowFrameColor() + ',inset 0 0 0 ' + px(1) + ' ' + pageChrome.edgeColor() + ' !important}'
  },
  mask: function (view) {
    if (!view || !view.webContents || view.webContents.isDestroyed()) return
    const contents = view.webContents
    const css = pageChrome.maskCSS(view)
    if (view.cornerCSS === css) return
    if (view.cornerKey) {
      const old = view.cornerKey
      old.then(key => key && !contents.isDestroyed() && contents.removeInsertedCSS(key)).catch(() => {})
    }
    view.cornerCSS = css
    view.cornerKey = css ? contents.insertCSS(css, { cssOrigin: 'user' }).catch(() => null) : null
  },
  // each page's mask again: the theme or a zoom changed
  remaskAll: function () {
    Object.values(viewMap).forEach(view => pageChrome.mask(view))
  },
  tweens: new Map(),
  // from where the view is to the new bounds, easing out over a moment
  animateBounds: function (view, to, duration = 220) {
    clearInterval(pageChrome.tweens.get(view))
    const from = view.getBounds()
    const start = Date.now()
    const ease = t => 1 - Math.pow(1 - t, 3)
    const step = function () {
      // the page gone (a destroyed view has no webContents left at all): stopped, not moved
      if (!view.webContents || view.webContents.isDestroyed()) {
        clearInterval(timer)
        pageChrome.tweens.delete(view)
        return
      }
      const t = Math.min(1, (Date.now() - start) / duration)
      const k = ease(t)
      view.setBounds({
        x: Math.round(from.x + (to.x - from.x) * k),
        y: Math.round(from.y + (to.y - from.y) * k),
        width: Math.round(from.width + (to.width - from.width) * k),
        height: Math.round(from.height + (to.height - from.height) * k)
      })
      if (t >= 1) {
        clearInterval(timer)
        pageChrome.tweens.delete(view)
      }
    }
    const timer = setInterval(step, 1000 / 60)
    pageChrome.tweens.set(view, timer)
    step()
  },
  lines: new Map() // window -> its loading line view
}

ipc.on('setPageCorners', function (e, radius) {
  pageChrome.cornerRadius = Math.max(0, Number(radius) || 0)
  Object.values(viewMap).forEach(view => pageChrome.corners(view))
})

ipc.on('loadingLine', function (e, data) {
  const win = windows.windowFromContents(e.sender)?.win
  if (!win) {
    return
  }
  let line = pageChrome.lines.get(win)
  if (!data || !data.bounds) {
    if (line) {
      try { win.getContentView().removeChildView(line) } catch (err) {}
    }
    return
  }
  const color = /^#[0-9a-f]{6}$/i.test(data.color || '') ? data.color : '#0a84ff'
  if (!line) {
    // a tiny page of one colour (a plain View's colour isn't drawn on macOS), made once and reused
    line = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, javascript: false } })
    line.webContents.on('will-navigate', e => e.preventDefault())
    pageChrome.lines.set(win, line)
    win.once('closed', () => {
      pageChrome.lines.delete(win)
      if (!line.webContents.isDestroyed()) line.webContents.close()
    })
  }
  // the page is all one colour (its own background, which paints over the view's)
  if (line.lineColor !== color) {
    line.lineColor = color
    line.setBackgroundColor(color)
    line.webContents.loadURL('data:text/html,' + encodeURIComponent('<html style="background:' + color + ';color-scheme:light"><body style="margin:0"></body></html>')).catch(() => {})
  }
  // on top: a page shown after it (a new tab, another tab) goes above it, and switching tabs takes every view
  // but the browser UI off the window; adding it again puts it back on top
  const children = win.getContentView().children
  if (children[children.length - 1] !== line) {
    win.getContentView().addChildView(line)
  }
  line.setBounds(data.bounds)
})

app.whenReady().then(function () {
  nativeTheme.on('updated', () => pageChrome.remaskAll())
})
