/*
Google Meet's picture-in-picture, as Chrome's Document Picture-in-Picture window: the call in a small window
that floats over every other, on every Space and over full-screen apps, at the screen's lower right. The page
asks for it through js/preload/default.js (documentPictureInPicture.requestWindow), which opens an empty
pop-up of its own by this name; it's made here as that window instead of a tab (main/viewManager.js,
setWindowOpenHandler). Meet then moves its call into it, and back when it closes.

It goes when the call's tab does: closed, or gone to another page. Meet only, as the preload is.
*/
const miniDocumentPip = {
  frameName: 'mini-document-pip',
  margin: 16,

  // the page's own pop-up for it, from Meet
  asks: function (contents, details) {
    if (details.frameName !== miniDocumentPip.frameName || details.url !== 'about:blank') return false
    try {
      return new URL(contents.getURL()).origin === 'https://meet.google.com'
    } catch (e) {
      return false
    }
  },

  // what setWindowOpenHandler returns for it: a window of its own, sized as asked, within the screen
  open: function (contents, details) {
    const asked = function (name) {
      const match = new RegExp('(?:^|,)\\s*' + name + '\\s*=\\s*(\\d+)').exec(details.features || '')
      return match ? parseInt(match[1], 10) : 0
    }
    const owner = getWindowFromViewContents(contents) || windows.getCurrent()
    const display = owner ? electron.screen.getDisplayMatching(owner.getBounds()) : electron.screen.getPrimaryDisplay()
    const area = display.workArea
    const width = Math.min(Math.max(asked('width') || 400, 240), Math.round(area.width * 0.8))
    const height = Math.min(Math.max(asked('height') || 300, 160), Math.round(area.height * 0.8))

    const created = function (win, made) {
      if (made.frameName !== miniDocumentPip.frameName) return
      contents.removeListener('did-create-window', created)
      miniDocumentPip.float(win, contents)
    }
    contents.on('did-create-window', created)

    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        x: area.x + area.width - width - miniDocumentPip.margin,
        y: area.y + area.height - height - miniDocumentPip.margin,
        width,
        height,
        minWidth: 240,
        minHeight: 160,
        alwaysOnTop: true,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        backgroundColor: '#202124',
        title: 'meet.google.com'
      }
    }
  },

  float: function (win, contents) {
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

    const close = function () {
      if (!win.isDestroyed()) win.close()
    }
    // the call's tab gone to another page (not a change within Meet's own page)
    const navigated = function (details) {
      if (details.isMainFrame && !details.isSameDocument) close()
    }
    contents.on('did-start-navigation', navigated)
    contents.once('destroyed', close)
    win.once('closed', function () {
      if (!contents.isDestroyed()) {
        contents.removeListener('did-start-navigation', navigated)
        contents.removeListener('destroyed', close)
      }
    })
  }
}
