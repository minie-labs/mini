/*
A window closing with more than one page open in it (its red light, Close Window, ⌘⇧W) asks first, as Chrome
does: "Close all tabs?", how many, and Don't ask me again (Settings > Tabs turns it back on). Not when
quitting, and not once it's been answered. A browser UI that doesn't say how many within a second doesn't
hold the window open.
*/
function closeNeedsAsking (window) {
  return !windows.quitting && !window.closeAnswered && settings.get('askBeforeClosingWindow') !== false
}

function askBeforeClosing (window, contents) {
  const count = Promise.race([
    contents.executeJavaScript('window.openPageCount ? window.openPageCount() : 0').catch(() => 0),
    new Promise(resolve => setTimeout(() => resolve(0), 1000))
  ])
  return count.then(function (n) {
    if (!(n > 1) || window.isDestroyed()) return true
    return miniDialog.show(window, {
      title: l('closeWindowConfirm'),
      detail: l('closeWindowDetail').replace('%n', n),
      buttons: [l('dialogSkipButton'), l('closeWindowButton')],
      defaultId: 1,
      cancelId: 0,
      checkbox: { label: l('dontAskAgain') }
    }).then(function (result) {
      if (result.response !== 1) return false
      if (result.checked) settings.set('askBeforeClosingWindow', false)
      return true
    })
  })
}

const windows = {
  openWindows: [],
  hasEverCreatedWindow: false,
  nextId: 1,
  windowFromContents: function (webContents) {
    return windows.openWindows.find(function (w) {
      // a window whose browser UI has already closed (it closes first: see addWindow) is no match
      const contents = getWindowWebContents(w.win)
      return !!webContents && !!contents && contents.id === webContents.id
    })
  },
  addWindow: function (window) {
    windows.hasEverCreatedWindow = true

    windows.openWindows.push({
      id: windows.nextId.toString(),
      win: window,
      state: {}
    })

    window.on('focus', function () {
      windows.getState(window).lastFocused = Date.now()
    })

    /*
    The browser UI is a view inside the window, and a window closing doesn't unload the page in its views:
    the UI's own goodbye (js/sessionRestore.js: the session saved, the other windows told) never ran, and
    anything done since the last save (every 30 seconds) was lost on quitting. So the UI's page is closed
    first, as a tab's would be (its beforeunload runs), and then the window; a quit asked for meanwhile
    carries on. A page that doesn't answer within a moment and a half doesn't hold the window open.
    */
    window.on('close', function (e) {
      if (window.uiClosed) return
      const contents = getWindowWebContents(window)
      if (!contents || contents.isDestroyed()) {
        window.uiClosed = true
        return
      }
      // more than one page open in it: asked first (askBeforeClosing, below)
      if (!window.uiClosing && closeNeedsAsking(window)) {
        e.preventDefault()
        if (window.closeAsking) return
        window.closeAsking = true
        askBeforeClosing(window, contents).then(function (close) {
          window.closeAsking = false
          if (close && !window.isDestroyed()) {
            window.closeAnswered = true
            window.close()
          }
        })
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation && e.stopImmediatePropagation()
      if (window.uiClosing) return
      window.uiClosing = true
      const quitting = windows.quitting
      let done = false
      const finish = function () {
        if (done) return
        done = true
        window.uiClosed = true
        if (!window.isDestroyed()) window.close()
        if (quitting) app.quit()
      }
      contents.once('destroyed', finish)
      setTimeout(finish, 1500)
      contents.close({ waitForBeforeUnload: true })
    })

    window.on('close', function () {
      if (!window.uiClosed) return
      // detach WebContentsViews to ensure they aren't destroyed when the window is closed
      window.getContentView().children.filter(child => child !== getWindowUIView(window)).forEach(child => window.getContentView().removeChildView(child))
      windows.openWindows.find(w => w.win === window).closed = true
    })

    window.on('closed', function() {
      windows.removeWindow(window)

      // Quit on last window closed (ignoring secondary and hidden windows)
      if (windows.openWindows.length === 0 && process.platform !== 'darwin' && miniSmallWindow.open.length === 0 && !windows.reloadingBrowser) {
        app.quit()
      }
    })
  
    windows.nextId++
  },
  quitting: false,
  removeWindow: function (window) {
    windows.openWindows.splice(windows.openWindows.findIndex(w => w.win === window), 1)

    //unload WebContentsViews when all windows are closed
    if (windows.openWindows.length === 0) {
      destroyAllViews()
    }
  },
  getCurrent: function () {
    const lastFocused = windows.openWindows.filter(w => !w.closed && !w.win.isDestroyed()).sort((a, b) => (b.state.lastFocused || 0) - (a.state.lastFocused || 0))[0]
    if (lastFocused) {
      return lastFocused.win
    } else {
      return null
    }
  },
  // the one window that keeps the session saved (js/sessionRestore.js): the one used last, focused or not
  isSessionSaver: function (contents) {
    const current = windows.getCurrent()
    return !!current && windows.windowFromContents(contents)?.win === current
  },
  getAll: function () {
    return windows.openWindows.filter(w => !w.closed && !w.win.isDestroyed()).map(w => w.win)
  },
  // a window gone (a message from it arriving as it closed): a state of its own, kept nowhere, rather than a throw
  getState: function (window) {
    const found = windows.openWindows.find(w => w.win === window)
    return found ? found.state : {}
  }
}
