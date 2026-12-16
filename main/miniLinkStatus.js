/*
Where a link goes, shown as the pointer rests on it: a small card at the page's lower left corner, as browsers
have it (pages/linkStatus). Pages lie over the browser's UI, so it's a view of its own over the page, just the
card's size and room for its shadow, placed when the page says what's under the pointer (update-target-url,
from main/viewManager.js) and put away when it's nothing.

A view takes the pointer wherever it lies, so the card never lies under it: with the pointer where it would be,
it goes to the lower right instead, as browsers move theirs. Over the page it's for (in Split View, whichever
the pointer is on); not while the browser is over the pages (the address field, a tab carried).
*/
const miniLinkStatus = {
  views: new Map(), // win -> { view, ready, request, shown, hideTimer }
  nextId: 1,
  INSET: 6, // the card's distance from the page's edges

  entry: function (win) {
    return windowOverlay(miniLinkStatus.views, win, 'linkStatus', { request: null, shown: false, hideTimer: null })
  },

  // as it's shown: the address readable (%20 as a space), unless that would show what isn't there
  text: function (url) {
    try {
      const decoded = decodeURI(url)
      // control characters, and those that turn text around or hide in it, kept as they're written
      if (!/[\u0000-\u001f\u007f-\u009f­؜​-‏‪-‮⁠-⁯﻿]/.test(decoded)) return decoded
    } catch (e) {}
    return url
  },

  update: async function (page, url) {
    const win = windows.getAll().find(w => !w.isDestroyed() && w.getContentView().children.includes(page))
    if (!win) return
    // off in Settings › Browsing › Pages (linkStatus): on unless turned off
    if (!url || windows.getState(win).uiRaised || settings.get('linkStatus') === false) {
      miniLinkStatus.hide(win)
      return
    }
    const entry = miniLinkStatus.entry(win)
    clearTimeout(entry.hideTimer)
    const request = { id: miniLinkStatus.nextId++, page }
    entry.request = request
    await entry.ready
    if (entry.request !== request || entry.view.webContents.isDestroyed() || page.webContents.isDestroyed()) return
    const b = page.getBounds()
    entry.view.webContents.send('linkStatusShow', {
      id: request.id,
      text: miniLinkStatus.text(url).slice(0, 2048),
      dark: nativeTheme.shouldUseDarkColors,
      // at most half the page, and never wider than it
      max: Math.max(120, Math.min(Math.round(b.width / 2), b.width - 2 * miniLinkStatus.INSET - 20))
    })
  },

  // the page has measured itself: at the page's lower left, or lower right with the pointer there
  place: function (win, size) {
    const entry = miniLinkStatus.views.get(win)
    const r = entry && entry.request
    if (!r || r.id !== size.id || win.isDestroyed() || r.page.webContents.isDestroyed()) return
    if (!win.getContentView().children.includes(r.page) || windows.getState(win).uiRaised) return
    const b = r.page.getBounds()
    const inset = miniLinkStatus.INSET
    const cardY = b.y + b.height - inset - size.card.height
    let cardX = b.x + inset
    const content = win.getContentBounds()
    const cursor = electron.screen.getCursorScreenPoint()
    const px = cursor.x - content.x
    const py = cursor.y - content.y
    const near = 12
    if (px >= cardX - near && px <= cardX + size.card.width + near && py >= cardY - near && py <= cardY + size.card.height + near) {
      cardX = b.x + b.width - inset - size.card.width
    }
    entry.view.setBounds({
      x: Math.round(cardX - size.card.x),
      y: Math.round(cardY - size.card.y),
      width: size.width,
      height: size.height
    })
    // the topmost: added again, it goes to the top
    win.getContentView().addChildView(entry.view)
    entry.shown = true
    entry.view.webContents.send('linkStatusPlaced')
  },

  hide: function (win) {
    const entry = miniLinkStatus.views.get(win)
    if (!entry) return
    entry.request = null
    if (!entry.shown) return
    if (!entry.view.webContents.isDestroyed()) entry.view.webContents.send('linkStatusHide')
    clearTimeout(entry.hideTimer)
    // once it's faded (pages/linkStatus/linkStatus.css), unless it's wanted again by then
    entry.hideTimer = setTimeout(function () {
      if (entry.request || win.isDestroyed()) return
      entry.shown = false
      try { win.getContentView().removeChildView(entry.view) } catch (e) {}
    }, 140)
  },

  // what's on screen has changed (a tab switched to, the browser over the pages): the card goes, and comes
  // again as the pointer moves on a link
  refresh: function (win) {
    const entry = miniLinkStatus.views.get(win)
    const r = entry && entry.request
    if (!entry || !entry.shown) return
    if (!r || windows.getState(win).uiRaised || !win.getContentView().children.includes(r.page)) {
      miniLinkStatus.hide(win)
    }
  }
}

ipc.on('linkStatusSize', function (e, size) {
  for (const [win, entry] of miniLinkStatus.views) {
    if (entry.view.webContents === e.sender) {
      if (size && size.card) miniLinkStatus.place(win, size)
      return
    }
  }
})
