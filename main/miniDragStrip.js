/*
With the tabs folded away (mod+S) the page runs to the window's top edge, and the window had nothing left
to be dragged by. A thin strip along the top, invisible, stays the window's: drag it to move the window,
double-click it to zoom, as a title bar. Only while the tabs are away, the window isn't full screen and the
browser isn't raised over the page (the tabs peeking hold the drag area then). On macOS only: on Windows and
Linux the window's buttons keep a strip of their own (css/windowControls.css).
*/
const miniDragStrip = {
  HEIGHT: 8, // as deep as the top edge that brings the tabs out (js/sidebar.js, edgeAt)
  views: new Map(), // win -> { view, ready }

  wanted: function (win) {
    const state = windows.getState(win) || {}
    return process.platform === 'darwin' && !!state.tabsFolded && !state.uiRaised && !win.isFullScreen()
  },

  // shown, placed and on top, or taken off, as the window is now
  refresh: function (win) {
    if (!win || win.isDestroyed()) return
    let entry = miniDragStrip.views.get(win)
    if (!miniDragStrip.wanted(win)) {
      if (entry) {
        try { win.getContentView().removeChildView(entry.view) } catch (e) {}
      }
      return
    }
    entry = windowOverlay(miniDragStrip.views, win, 'dragStrip')
    const width = win.getContentBounds().width
    entry.view.setBounds({ x: 0, y: 0, width, height: miniDragStrip.HEIGHT })
    const children = win.getContentView().children
    if (children[children.length - 1] !== entry.view) {
      win.getContentView().addChildView(entry.view)
    }
    // a toast up stays above it (main/miniToast.js)
    miniToast.raise(win)
  },

  watch: function (win) {
    const refresh = () => miniDragStrip.refresh(win)
    win.on('resize', refresh)
    win.on('enter-full-screen', refresh)
    win.on('leave-full-screen', refresh)
  }
}

ipc.on('tabsFolded', function (e) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) miniDragStrip.refresh(win)
})
