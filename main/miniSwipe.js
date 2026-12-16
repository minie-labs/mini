/*
The disc a sideways swipe brings in from the edge of the page, as in Search (js/preload/swipe.js reads the
fingers). A view of its own over the page, the disc's size and the room it moves in, at the page's left
edge going back or its right going forward; never takes the pointer. Letting go while it's armed turns the
page: the window's UI is told, so going back skips a redirect as the Back button does (js/webviews.js).
*/
const miniSwipe = {
  views: new Map(), // win -> { view, ready, shown, back, hideTimer, gesture }
  WIDTH: 120,
  HEIGHT: 110,
  entry: function (win) {
    return windowOverlay(miniSwipe.views, win, 'swipe', { shown: false, back: null, hideTimer: null })
  },
  place: function (win, entry, pageView, back) {
    const page = pageView.getBounds()
    entry.view.setBounds({
      x: Math.round(back ? page.x : page.x + page.width - miniSwipe.WIDTH),
      y: Math.round(page.y + page.height / 2 - miniSwipe.HEIGHT / 2),
      width: miniSwipe.WIDTH,
      height: miniSwipe.HEIGHT
    })
    // always the topmost: added again, it goes to the top
    win.getContentView().addChildView(entry.view)
    entry.shown = true
    entry.back = back
  },
  hide: function (win, entry, delay) {
    clearTimeout(entry.hideTimer)
    entry.hideTimer = setTimeout(function () {
      if (entry.shown) {
        entry.shown = false
        entry.back = null
        // ready to come in afresh next time
        if (!entry.view.webContents.isDestroyed()) entry.view.webContents.send('swipePull', null)
        try { win.getContentView().removeChildView(entry.view) } catch (e) {}
      }
    }, delay)
  },
  pull: async function (pageContents, pull) {
    const tabId = getTabIDFromWebContents(pageContents)
    const pageView = tabId && getView(tabId)
    const win = getWindowFromViewContents(pageContents)
    if (!pageView || !win || win.isDestroyed()) return

    let entry = miniSwipe.views.get(win)
    if (!pull) {
      if (entry && entry.shown) {
        entry.view.webContents.send('swipePull', null)
        miniSwipe.hide(win, entry, 200)
      }
      return
    }
    const nav = pageContents.navigationHistory
    // only while the Mac says a sideways scroll may go between pages (System Settings › Trackpad), and
    // only where there is somewhere to go
    if (process.platform === 'darwin' && !electron.systemPreferences.isSwipeTrackingFromScrollEventsEnabled()) return
    if (pull.back ? !nav.canGoBack() : !nav.canGoForward()) return

    entry = miniSwipe.entry(win)
    clearTimeout(entry.hideTimer)
    await entry.ready
    if (entry.view.webContents.isDestroyed() || win.isDestroyed()) return
    if (!entry.shown || entry.back !== pull.back) {
      miniSwipe.place(win, entry, pageView, pull.back)
    }
    entry.view.webContents.send('swipePull', { back: !!pull.back, travel: +pull.travel || 0, armed: !!pull.armed, going: !!pull.going, dark: nativeTheme.shouldUseDarkColors })

    if (pull.going) {
      miniSwipe.hide(win, entry, 260)
      getWindowWebContents(win)?.send('swipeNavigate', { tabId, back: !!pull.back })
    }
  }
}

ipc.on('swipe-pull', function (e, pull) {
  if (pull !== null && (typeof pull !== 'object' || typeof pull.back !== 'boolean')) return
  miniSwipe.pull(e.sender, pull)
})
