/*
Open in Small Window, as Search has it (Little.swift): a tab's page in a window of its own, with nothing round it
but a thin bar, the site's name and Open in Mini, which puts it back in the row it came from, where it was. The
page itself moves, live, both ways: nothing loads again, a video plays on, a form keeps what's typed in it.

The tab leaves its row (js/smallWindow.js) and is kept with its task meanwhile (task.small), so a quit, or a
crash, puts it back in the row next time, as Search writes a lifted tab back. Closing the window closes the
tab (Reopen Closed Tab brings it back, in the row). A page it opens as a pop-up (a sign-in) opens in another
small window; a link it opens in a new tab goes to Mini's window.

Its page is no longer any window's tab while it's here: viewMap doesn't list it (main/viewManager.js), and what
it says goes here rather than to a browser window, whose tabs it isn't among. ⌘W closes it, ⌘O puts it back,
⌘R reloads, ⌘[ ⌘] go back and forward, ⌘+ ⌘- ⌘0 zoom; the app menu's other commands are the browser window's.
*/
const miniSmallWindow = {
  BAR: 36, // the bar's height
  open: [], // { win, bar, view, id, tab: { id, url, title, ... }, taskId, index, partition, parent, popup, off: [] }

  of: function (viewOrContents) {
    return miniSmallWindow.open.find(e => e.view === viewOrContents || e.view.webContents === viewOrContents) || null
  },
  ofWindow: function (win) {
    return miniSmallWindow.open.find(e => e.win === win) || null
  },
  ids: function () {
    return miniSmallWindow.open.filter(e => !e.popup).map(e => e.id)
  },

  // the site, as the bar shows it: its name; an error page, the page it stands for; plain http, said so
  site: function (url) {
    try {
      let u = new URL(url)
      if (u.protocol === 'mini:') {
        const source = u.searchParams.get('url')
        if (!source) return ''
        u = new URL(source)
      }
      const name = u.hostname.replace(/^www\./, '')
      if (u.protocol === 'http:') return l('smallWindowNotSecure').replace('%s', name)
      return u.protocol === 'https:' ? name : u.protocol.replace(':', '')
    } catch (e) {
      return ''
    }
  },

  /*
  Where a new one goes: always Mini's own default size (defaultWindowSize, main/main.js), however the window it
  came from has been resized, in the middle of that window's screen (another already open there, a step down
  from it); a pop-up, at the size its page asked for, in the middle of that window. Kept on the screen.
  */
  place: function (parent, size) {
    const from = parent && !parent.isDestroyed() ? parent.getBounds() : null
    const area = (from ? electron.screen.getDisplayMatching(from) : electron.screen.getPrimaryDisplay()).workArea
    const wanted = size || defaultWindowSize
    const r = {
      width: Math.min(area.width, Math.max(420, Math.round(wanted.width))),
      height: Math.min(area.height, Math.max(320, Math.round(wanted.height)))
    }
    const around = size && from ? from : area
    r.x = Math.round(around.x + (around.width - r.width) / 2)
    r.y = Math.round(around.y + (around.height - r.height) / 2)
    const last = miniSmallWindow.open[miniSmallWindow.open.length - 1]
    if (last && !last.win.isDestroyed() && last.win.isVisible()) {
      const b = last.win.getBounds()
      if (Math.abs(b.x - r.x) < 26 && Math.abs(b.y - r.y) < 26) {
        r.x = b.x + 26
        r.y = b.y + 26
      }
    }
    r.x = Math.max(area.x, Math.min(r.x, area.x + area.width - r.width))
    r.y = Math.max(area.y, Math.min(r.y, area.y + area.height - r.height))
    return r
  },

  // its page and its bar, at the window's size (the page alone, filling it, while a video is full screen)
  fit: function (entry) {
    if (entry.win.isDestroyed() || !viewAlive(entry.view) || !viewAlive(entry.bar)) return
    const b = entry.win.getContentBounds()
    const bar = entry.fullscreen ? 0 : miniSmallWindow.BAR
    entry.bar.setBounds({ x: 0, y: 0, width: b.width, height: miniSmallWindow.BAR })
    entry.view.setBounds({ x: 0, y: bar, width: b.width, height: Math.max(0, b.height - bar) })
  },

  // what the bar says
  say: function (entry) {
    if (entry.win.isDestroyed() || !viewAlive(entry.bar)) return
    const site = miniSmallWindow.site(entry.tab.url)
    entry.win.setTitle(entry.tab.title || site || 'Mini')
    entry.bar.webContents.send('smallWindowShow', {
      site: site,
      title: entry.tab.title || '',
      keep: l('smallWindowReturn'),
      keepTip: l('smallWindowReturn') + '  ' + (process.platform === 'darwin' ? '⌘O' : 'Ctrl+O'),
      mac: process.platform === 'darwin',
      dark: nativeTheme.shouldUseDarkColors
    })
  },

  // the page's address and title changed: the bar says so, and the tab kept with its task is told (a moment
  // later, once, however many changes there were)
  changed: function (entry) {
    miniSmallWindow.say(entry)
    if (entry.popup) return
    clearTimeout(entry.telling)
    entry.telling = setTimeout(function () {
      const to = miniSmallWindow.browserWindow(entry)
      if (to) sendIPCToWindow(to, 'smallWindowUpdate', { id: entry.id, taskId: entry.taskId, url: entry.tab.url, title: entry.tab.title })
    }, 300)
  },

  // the browser window it belongs with: the one it came from while that's open, else the one used last
  browserWindow: function (entry) {
    if (entry.parent && !entry.parent.isDestroyed() && windows.getAll().includes(entry.parent)) return entry.parent
    return windows.getCurrent()
  },

  /*
  A tab's page, taken from its window into a small one of its own (asked by js/smallWindow.js, which has taken
  the tab out of its row). Set back behind the address field just then, its blur comes off.
  */
  take: function (parent, data) {
    const id = String(data.id)
    const view = viewMap[id]
    if (!viewAlive(view)) return
    // at once, before its tab's closing asks for the page to go (destroyView finds nothing then)
    delete viewMap[id]
    const blurred = backdropCSS.get(id)
    if (blurred) {
      backdropCSS.delete(id)
      blurred.wanted = false
      blurred.queue.catch(() => {}).then(function () {
        ;[blurred.blur, blurred.ease].forEach(key => key && !view.webContents.isDestroyed() && view.webContents.removeInsertedCSS(key).catch(() => {}))
      })
    }
    windows.getAll().forEach(function (win) {
      const state = windows.getState(win)
      if (win.getContentView().children.includes(view)) win.getContentView().removeChildView(view)
      if (state.selectedView === id) state.selectedView = null
      if (state.paneViews) state.paneViews = state.paneViews.filter(p => p !== id)
    })
    miniSmallWindow.make(view, {
      id: id,
      tab: Object.assign({}, data.tab, { url: view.webContents.getURL() || data.tab.url, title: view.webContents.getTitle() || data.tab.title }),
      taskId: data.taskId,
      index: data.index,
      partition: data.partition,
      parent: parent,
      popup: false
    })
  },

  make: function (view, options) {
    const mac = process.platform === 'darwin'
    const r = miniSmallWindow.place(options.parent, options.size)
    const win = new BaseWindow({
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      minWidth: 420,
      minHeight: 320,
      show: false,
      titleBarStyle: mac ? 'hidden' : 'default',
      trafficLightPosition: { x: 13, y: 11 }, // centred in the bar
      icon: appIconPath(),
      alwaysOnTop: !!settings.get('windowAlwaysOnTop'),
      backgroundColor: windowFrameColor()
    })
    if (!mac) win.setMenuBarVisibility(false)
    const bar = overlayView('smallWindow')
    bar.view.setBackgroundColor(windowFrameColor())
    // its "browser UI", as getWindowWebContents finds it: the bar, which ignores what's sent to a browser window
    win.minUIView = bar.view

    const entry = Object.assign({ win, bar: bar.view, view, off: [], fullscreen: false, leaving: false }, options)
    miniSmallWindow.open.push(entry)
    view.small = true
    // no card here: no corners, no margin (main/pageChrome.js)
    clearInterval(pageChrome.tweens.get(view))
    try { view.setBorderRadius(0) } catch (e) {}
    pageChrome.mask(view)

    win.contentView.addChildView(bar.view)
    win.contentView.addChildView(view)
    miniSmallWindow.fit(entry)
    miniSmallWindow.listen(entry)
    bar.ready.then(() => miniSmallWindow.say(entry))

    win.on('resize', () => setTimeout(() => miniSmallWindow.fit(entry), 0))
    win.on('focus', () => !view.webContents.isDestroyed() && view.webContents.focus())
    win.on('closed', () => miniSmallWindow.closed(entry))

    win.show()
    win.focus()
    view.webContents.focus()
    return entry
  },

  // what the page says while it's here, heard here
  listen: function (entry) {
    const contents = entry.view.webContents
    const on = function (event, fn) {
      contents.on(event, fn)
      entry.off.push([event, fn])
    }
    on('page-title-updated', function (e, title) {
      entry.tab.title = title
      miniSmallWindow.changed(entry)
    })
    on('did-navigate', function (e, url) {
      entry.tab.url = url
      miniSmallWindow.changed(entry)
    })
    on('did-navigate-in-page', function (e, url, isMainFrame) {
      if (!isMainFrame) return
      entry.tab.url = url
      miniSmallWindow.changed(entry)
    })
    // a page that didn't come: Mini's page that says so, as in a tab
    on('did-fail-load', function (e, code, description, url, isMainFrame) {
      if (code && code !== -3 && isMainFrame && url) {
        contents.loadURL('mini://app/pages/error/index.html?ec=' + encodeURIComponent(code) + '&url=' + encodeURIComponent(url))
      }
    })
    on('render-process-gone', function (e, details) {
      if (details && details.reason === 'clean-exit') return
      contents.loadURL('mini://app/pages/error/index.html?ec=crash&url=' + encodeURIComponent(entry.tab.url))
    })
    on('enter-html-full-screen', function () {
      entry.fullscreen = true
      if (!entry.win.isFullScreen()) {
        entry.madeFullScreen = true
        entry.win.setFullScreen(true)
      }
      miniSmallWindow.fit(entry)
    })
    on('leave-html-full-screen', function () {
      entry.fullscreen = false
      if (entry.madeFullScreen) {
        entry.madeFullScreen = false
        entry.win.setFullScreen(false)
      }
      miniSmallWindow.fit(entry)
    })
    on('before-input-event', (e, input) => miniSmallWindow.keys(entry, e, input))
    on('context-menu', (e, params) => miniSmallWindow.menu(entry, params))
    // the page closed itself (window.close())
    on('destroyed', function () {
      if (!entry.leaving && !entry.win.isDestroyed()) entry.win.close()
    })
    entry.bar.webContents.on('before-input-event', (e, input) => miniSmallWindow.keys(entry, e, input))
  },

  // the window's own keys; anything else is the page's
  keys: function (entry, e, input) {
    if (input.type !== 'keyDown') return
    const mac = process.platform === 'darwin'
    const mod = mac ? input.meta && !input.control : input.control && !input.meta
    if (!mod || input.alt) return
    const key = (input.key || '').toLowerCase()
    const contents = entry.view.webContents
    const history = contents.navigationHistory
    const zoom = function (by) {
      contents.setZoomLevel(by === 0 ? 0 : Math.max(-8, Math.min(9, contents.getZoomLevel() + by)))
    }
    const actions = {
      w: () => entry.win.close(),
      o: () => miniSmallWindow.giveBack(entry),
      r: () => (input.shift ? contents.reloadIgnoringCache() : contents.reload()),
      '[': () => history.canGoBack() && history.goBack(),
      ']': () => history.canGoForward() && history.goForward(),
      '=': () => zoom(0.5),
      '+': () => zoom(0.5),
      '-': () => zoom(-0.5),
      0: () => zoom(0),
      // a new tab: in Mini's window, which comes forward for it
      t: () => miniSmallWindow.toBrowser(entry, 'addTab')
    }
    if (input.shift && key !== 'r' && key !== '+') return
    const act = actions[key]
    if (act) {
      e.preventDefault()
      act()
    }
  },

  /*
  The app menu, while a small window is in front (main/main.js, sendIPCToWindow): what's for the page is done to
  this page (back and forward, zoom, the inspector, printing); anything else is Mini's window's, which comes
  forward for it. Settled here: true.
  */
  menuAction: function (win, action) {
    const entry = miniSmallWindow.ofWindow(win)
    if (!entry) return false
    const contents = entry.view.webContents
    const history = contents.navigationHistory
    const page = {
      goBack: () => history.canGoBack() && history.goBack(),
      goForward: () => history.canGoForward() && history.goForward(),
      zoomIn: () => contents.setZoomLevel(Math.min(9, contents.getZoomLevel() + 0.5)),
      zoomOut: () => contents.setZoomLevel(Math.max(-8, contents.getZoomLevel() - 0.5)),
      zoomReset: () => contents.setZoomLevel(0),
      inspectPage: () => contents.openDevTools({ mode: 'detach' }),
      print: () => contents.print(),
      // a tab's own: none here
      findInPage: () => {},
      saveCurrentPage: () => {},
      toggleSidebar: () => {}
    }
    if (page[action]) {
      page[action]()
    } else {
      miniSmallWindow.toBrowser(entry, action)
    }
    return true
  },

  // something for Mini's window (a new tab, a link): to it, and it comes forward
  toBrowser: function (entry, action, data) {
    const to = miniSmallWindow.browserWindow(entry)
    sendIPCToWindow(to || null, action, data)
    if (to) bringForward(to)
  },

  // a right-click on the page: what's for the link, the selection or the field under it, then the page's own
  menu: function (entry, params) {
    const contents = entry.view.webContents
    const history = contents.navigationHistory
    const sections = []
    // Look Up: macOS's dictionary panel for the selection
    if (process.platform === 'darwin' && params.selectionText && params.selectionText.trim()) {
      const one = params.selectionText.trim().replace(/\s+/g, ' ')
      const shown = one.length > 22 ? one.slice(0, 21).trimEnd() + '…' : one
      sections.push([{ label: l('lookUp').replace('%s', shown), click: () => contents.showDefinitionForSelection() }])
    }
    if (params.linkURL && /^(https?|file|mailto):/i.test(params.linkURL)) {
      sections.push([
        { label: l('smallWindowOpenLink'), click: () => miniSmallWindow.toBrowser(entry, 'addTab', { url: params.linkURL }) },
        { label: l('copyLink'), click: () => clipboard.writeText(params.linkURL) }
      ])
    }
    if (params.isEditable) {
      sections.push([
        { label: l('cut'), role: 'cut', enabled: params.editFlags.canCut },
        { label: l('copy'), role: 'copy', enabled: params.editFlags.canCopy },
        { label: l('paste'), role: 'paste', enabled: params.editFlags.canPaste },
        { label: l('selectAll'), role: 'selectAll' }
      ])
    } else if (params.selectionText) {
      sections.push([{ label: l('copy'), role: 'copy' }])
    }
    sections.push([
      { label: l('goBack'), enabled: history.canGoBack(), click: () => history.goBack() },
      { label: l('goForward'), enabled: history.canGoForward(), click: () => history.goForward() },
      { label: l('tabMenuReload'), click: () => contents.reload() }
    ], [
      { label: l('siteMenuCopyAddress'), click: () => clipboard.writeText(entry.tab.url || '') },
      { label: l('smallWindowReturn'), click: () => miniSmallWindow.giveBack(entry) }
    ])
    const template = []
    sections.forEach(function (section, i) {
      if (i) template.push({ type: 'separator' })
      template.push(...section)
    })
    Menu.buildFromTemplate(template).popup({ window: entry.win })
  },

  // what the page sends, as a tab's would go to its window: only what has a meaning here
  message: function (entry, channel, data) {
    if (channel === 'close-window') {
      entry.win.close()
    } else if (channel === 'pageData' && !entry.popup) {
      // its visit, in history, as a tab's (js/places/places.js)
      const to = miniSmallWindow.browserWindow(entry)
      if (to) sendIPCToWindow(to, 'smallWindowPage', { url: entry.tab.url, title: entry.tab.title, text: data && data[0] && data[0].extractedText })
    }
  },

  // a site asking for the camera, microphone, location or notifications: asked in its window, as a tab's toast asks
  askPermission: function (entry, host, kinds) {
    if (!entry || !kinds.length) return Promise.resolve(false)
    const names = kinds.map(kind => l('sitePermission_' + kind).toLowerCase())
    const what = names.length > 1 ? names.slice(0, -1).join(', ') + ' ' + l('sitePermissionAnd') + ' ' + names[names.length - 1] : names[0]
    return miniDialog.show(entry.win, {
      kind: 'question',
      title: l('sitePermissionWants').replace('%s', host).replace('%p', what),
      buttons: [l('sitePermissionDontAllow'), l('sitePermissionAllow')],
      defaultId: 1,
      cancelId: 0
    }).then(result => result.response === 1)
  },

  // a link it opens in a new tab: Mini's window's
  newTab: function (entry, url, foreground) {
    const to = miniSmallWindow.browserWindow(entry)
    sendIPCToWindow(to || null, 'addTab', { url: url })
    if (to && foreground) bringForward(to)
  },

  // a pop-up it opens (a sign-in, a share sheet): another small window, its size as the page asked
  popup: function (opener, popupId, url, setup, size) {
    const id = String(Math.round(Math.random() * 100000000000000000))
    const view = createView(popupId, id, setup.webPreferences, setup.boundsString, setup.events)
    delete viewMap[id]
    const entry = miniSmallWindow.make(view, {
      id: id,
      tab: { id: id, url: url || '', title: '' },
      taskId: opener.taskId,
      parent: opener.parent,
      popup: true,
      size: size && size.width && size.height ? { width: size.width, height: size.height + miniSmallWindow.BAR } : null
    })
    miniExtensions.addTab(view.webContents, entry.win)
  },

  // Open in Mini: the page goes back to its row, where it was, and Mini's window comes forward with it
  giveBack: function (entry) {
    if (entry.leaving || entry.win.isDestroyed()) return
    entry.leaving = true
    const view = entry.view
    entry.off.forEach(([event, fn]) => view.webContents.removeListener(event, fn))
    entry.off = []
    clearTimeout(entry.telling)
    if (entry.fullscreen) {
      // (a promise: a page already gone rejects it, rather than throwing)
      view.webContents.executeJavaScript('document.exitFullscreen && document.exitFullscreen()', true).catch(() => {})
    }
    try { entry.win.contentView.removeChildView(view) } catch (e) {}
    delete view.small
    viewMap[entry.id] = view
    const tab = Object.assign({}, entry.tab, {
      url: view.webContents.getURL() || entry.tab.url,
      title: view.webContents.getTitle() || entry.tab.title
    })
    // whether it's still loading: the tab's reload button and mark show so, and its loading's end, still to come,
    // is heard by the tab again from here on
    const message = { tab: tab, taskId: entry.taskId, index: entry.index, partition: entry.partition, popup: !!entry.popup, loading: view.webContents.isLoading() }
    let to = miniSmallWindow.browserWindow(entry)
    if (to) {
      sendIPCToWindow(to, 'smallWindowReturn', message)
    } else {
      // no window of Mini's open: one, for it
      to = createWindow({ opening: true })
      getWindowWebContents(to)?.once('did-finish-load', () => getWindowWebContents(to)?.send('smallWindowReturn', message))
    }
    bringForward(to)
    entry.win.close()
  },

  closed: function (entry) {
    miniSmallWindow.open = miniSmallWindow.open.filter(e => e !== entry)
    clearTimeout(entry.telling)
    try { entry.bar.webContents.close() } catch (e) {}
    if (!entry.leaving) {
      // closed: its tab is closed, and Reopen Closed Tab can bring it back (not while Mini quits: it's kept
      // with its task, and comes back in its row)
      if (!windows.quitting && !entry.popup) {
        const to = miniSmallWindow.browserWindow(entry)
        if (to) sendIPCToWindow(to, 'smallWindowClosed', { id: entry.id, taskId: entry.taskId, tab: Object.assign({}, entry.tab) })
      }
      delete viewStateMap[entry.id]
      if (!entry.view.webContents.isDestroyed()) entry.view.webContents.destroy()
    }
    // the last of Mini's windows gone (on Windows and Linux, Mini quits then)
    if (process.platform !== 'darwin' && !windows.quitting && windows.getAll().length === 0 && miniSmallWindow.open.length === 0) {
      app.quit()
    }
  }
}

ipc.on('openSmallWindow', function (e, data) {
  const parent = windows.windowFromContents(e.sender)?.win
  if (!parent || !data || !data.tab || !data.id) return
  miniSmallWindow.take(parent, data)
})

// which tabs are in small windows now: a window restoring the session leaves them out of their rows
ipc.on('smallWindowsOpen', function (e) {
  e.returnValue = miniSmallWindow.ids()
})

ipc.on('smallWindowKeep', function (e) {
  const entry = miniSmallWindow.open.find(x => x.bar.webContents === e.sender)
  if (entry) miniSmallWindow.giveBack(entry)
})

app.whenReady().then(function () {
  nativeTheme.on('updated', function () {
    miniSmallWindow.open.forEach(function (entry) {
      if (entry.win.isDestroyed()) return
      entry.win.setBackgroundColor(windowFrameColor())
      entry.bar.setBackgroundColor(windowFrameColor())
      miniSmallWindow.say(entry)
    })
  })
})
