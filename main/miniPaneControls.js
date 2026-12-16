/*
Over the page of a split under the pointer, as Search's SplitPaneControls (SplitControls.swift): a small
capsule at the page's top with what's otherwise in the divider's menu and the tab's: move the page left or
right, take it out of the split, or close it. Settings › Tabs › Controls over a page in Split View.

A view of its own over the pages (they lie over the browser's UI), just the capsule's size, at the top
middle of the page under the pointer. The page says when the pointer comes and goes (js/preload/default.js);
the capsule says when it's on it, so moving from the page onto it doesn't take it away.
*/
const miniPaneControls = {
  views: new Map(), // win -> { view, ready, shown, hovered, onControls, hideTimer }
  WIDTH: 150,
  HEIGHT: 50,
  entry: function (win) {
    return windowOverlay(miniPaneControls.views, win, 'paneControls', { shown: false, hovered: null, onControls: false, hideTimer: null })
  },
  enabled: function () {
    return settings.get('splitControls') !== false && settings.get('splitView') !== false
  },
  // the page under the pointer, or null; `delay`: wait a moment before taking it away, for the pointer
  // on its way onto the capsule
  hover: function (win, id, on) {
    const entry = miniPaneControls.entry(win)
    if (on) {
      clearTimeout(entry.hideTimer)
      entry.hovered = id
      miniPaneControls.refresh(win)
    } else if (entry.hovered === id) {
      // left this page: another may already have the pointer, and the capsule may be about to
      clearTimeout(entry.hideTimer)
      entry.hideTimer = setTimeout(function () {
        if (entry.hovered === id && !entry.onControls) {
          entry.hovered = null
          miniPaneControls.refresh(win)
        }
      }, 150)
    }
  },
  controlsHover: function (win, on) {
    const entry = miniPaneControls.views.get(win)
    if (!entry) return
    clearTimeout(entry.hideTimer)
    entry.onControls = on
    if (!on) {
      entry.hideTimer = setTimeout(function () {
        entry.hovered = null
        miniPaneControls.refresh(win)
      }, 150)
    }
  },
  // shown, placed, or put away, from what's on screen now
  refresh: async function (win) {
    // a window gone (a timer of its own running out after it closed): nothing over it to refresh
    if (!win || win.isDestroyed()) return
    // the site names on the other pages follow the same changes (main/miniPaneLabels.js)
    miniPaneLabels.refresh(win)
    // and the questions a page has asked, over that page (main/miniPaneQuestions.js)
    miniPaneQuestions.refresh(win)
    // and Find in Page's card, over the page with the keys (main/miniFindBar.js)
    miniFindBar.refresh(win)
    // and the card of the link under the pointer (main/miniLinkStatus.js)
    miniLinkStatus.refresh(win)
    const entry = miniPaneControls.views.get(win)
    if (!entry || win.isDestroyed()) return
    const state = windows.getState(win)
    const panes = state.paneViews || []
    const id = entry.hovered
    const pageView = id && getView(id)
    // not while the browser is over the pages (the address field, a tab carried, the task list)
    const wanted = miniPaneControls.enabled() && !state.uiRaised && panes.length > 1 && panes.includes(id) &&
      pageView && win.getContentView().children.includes(pageView)
    if (!wanted) {
      if (entry.shown && !entry.onControls) {
        entry.shown = false
        if (!entry.view.webContents.isDestroyed()) entry.view.webContents.send('paneControlsHide')
        setTimeout(function () {
          if (!entry.shown && !win.isDestroyed()) {
            try { win.getContentView().removeChildView(entry.view) } catch (e) {}
          }
        }, 160)
      }
      return
    }
    await entry.ready
    if (entry.view.webContents.isDestroyed() || win.isDestroyed()) return
    const page = pageView.getBounds()
    entry.view.setBounds({
      x: Math.round(page.x + page.width / 2 - miniPaneControls.WIDTH / 2),
      y: Math.round(page.y),
      width: miniPaneControls.WIDTH,
      height: miniPaneControls.HEIGHT
    })
    // always the topmost: added again, it goes to the top
    win.getContentView().addChildView(entry.view)
    entry.shown = true
    entry.view.webContents.send('paneControlsShow', {
      id,
      index: panes.indexOf(id),
      count: panes.length,
      dark: nativeTheme.shouldUseDarkColors,
      labels: {
        left: l('splitMoveLeft'),
        right: l('splitMoveRight'),
        remove: l('splitRemoveFrom'),
        close: l('closeTab')
      }
    })
  }
}

ipc.on('paneControlsHover', function (e, on) {
  const win = windows.windowFromContents(e.sender)?.win ||
    windows.getAll().find(w => miniPaneControls.views.get(w)?.view.webContents === e.sender)
  if (win) miniPaneControls.controlsHover(win, !!on)
})

// a button: told to the window's UI, which does it as the menus do (js/splitView.js)
ipc.on('paneControlsAction', function (e, data) {
  const win = windows.getAll().find(w => miniPaneControls.views.get(w)?.view.webContents === e.sender)
  if (!win || !data || typeof data.id !== 'string' || !['left', 'right', 'remove', 'close'].includes(data.action)) return
  getWindowWebContents(win)?.send('paneControl', { id: data.id, action: data.action })
})

settings.listen('splitControls', function () {
  windows.getAll().forEach(win => miniPaneControls.refresh(win))
})
