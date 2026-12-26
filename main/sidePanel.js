/*
The side panel, as Chrome's: an extension's panel page (chrome.sidePanel, main/extensionTabs.js) in a column at
the right of the window, beside the page.

A panel is for every tab of the window, or for one tab (Claude opens one for each tab it works in): one shows at
a time, the tab on screen's own if it has one, else the one for every tab. Going to another tab puts the panel
for the tab left aside, as it is, and shows the next one's; coming back finds it as it was. × closes the one
showing.

The browser UI draws the column (js/sidePanel.js): its head, with the extension's icon and name and ×, and the
room taken from the page; it says where the page goes, and the page is put there here, in a view of its own in
the extensions' session. It stays as tabs change (setView takes every other view off: refresh puts it back).
*/
// a view's page, if it's still there (once destroyed, a view's webContents is null)
function livePage (view) {
  const contents = view && view.webContents
  return contents && !contents.isDestroyed() ? contents : null
}

const miniSidePanel = {
  windows: new Map(), // window id -> { win, entries: [{ view, extensionId, path, tabId }], shown, bounds }

  windowFor: function (win) {
    return (win && !win.isDestroyed() && win) || miniExtensions.windowForTabs()
  },
  stateOf: function (win) {
    let state = miniSidePanel.windows.get(win.id)
    if (!state) {
      state = { win, entries: [], shown: null, bounds: null }
      miniSidePanel.windows.set(win.id, state)
      win.once('closed', function () {
        miniSidePanel.windows.delete(win.id)
        for (const entry of state.entries) if (livePage(entry.view)) livePage(entry.view).close()
      })
    }
    return state
  },
  // the tab on screen in the window (its page's id, as extensions know tabs)
  currentTab: function (win) {
    const contents = extensionTabs.activeContents(win)
    return contents ? contents.id : null
  },

  // the extension's panel page, for a tab (tabId) or for every tab (null), in the window's panel
  open: function (ses, extensionId, path, win, tabId = null) {
    win = miniSidePanel.windowFor(win)
    if (!win) throw new Error('No window to open the side panel in')
    const extension = (ses.extensions || ses).getExtension(extensionId)
    if (!extension) throw new Error('No such extension')
    const page = String(path || '').replace(/^\//, '')
    const url = 'chrome-extension://' + extensionId + '/' + page
    const state = miniSidePanel.stateOf(win)
    let entry = state.entries.find(e => e.extensionId === extensionId && e.tabId === tabId)
    if (entry && livePage(entry.view) && entry.path !== page) {
      // another page for the same place: shown in its view
      entry.path = page
      livePage(entry.view).loadURL(url).catch(e => console.warn('side panel', e.message))
    }
    if (!entry || !livePage(entry.view)) {
      if (entry) state.entries.splice(state.entries.indexOf(entry), 1)
      const view = new WebContentsView({
        webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false }
      })
      view.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#1c1c1c' : '#ffffff')
      try { view.setBorderRadius(9) } catch (e) {}
      // links it opens go to tabs, not windows of their own
      view.webContents.setWindowOpenHandler(function (details) {
        if (/^(https?|chrome-extension):/.test(details.url)) miniExtensions.createTab({ url: details.url }).catch(() => {})
        return { action: 'deny' }
      })
      entry = { view, extensionId, path: page, tabId }
      // the page closing itself (window.close()) closes the panel
      view.webContents.on('destroyed', function () {
        miniSidePanel.forget(win, entry)
      })
      view.webContents.loadURL(url).catch(e => console.warn('side panel', e.message))
      state.entries.push(entry)
      extensionAPI.emit(extensionId, 'sidePanel.onOpened', [{ path: page, windowId: win.id, tabId: tabId === null ? undefined : tabId }])
    } else {
      // the most recently opened first, among those for the same place
      state.entries.splice(state.entries.indexOf(entry), 1)
      state.entries.push(entry)
    }
    miniSidePanel.update(win)
  },

  // which panel the window shows now: the tab on screen's own, else the one for every tab (the latest opened)
  choose: function (state) {
    const tab = miniSidePanel.currentTab(state.win)
    const live = state.entries.filter(e => livePage(e.view))
    for (let i = live.length - 1; i >= 0; i--) if (live[i].tabId !== null && live[i].tabId === tab) return live[i]
    for (let i = live.length - 1; i >= 0; i--) if (live[i].tabId === null) return live[i]
    return null
  },
  update: function (win) {
    const state = win && !win.isDestroyed() && miniSidePanel.windows.get(win.id)
    if (!state) return
    const next = miniSidePanel.choose(state)
    if (state.shown && state.shown !== next) {
      try { win.getContentView().removeChildView(state.shown.view) } catch (e) {}
    }
    state.shown = next
    if (!next) {
      sendIPCToWindow(win, 'sidePanelHide')
      return
    }
    const ses = livePage(next.view).session
    const extension = (ses.extensions || ses).getExtension(next.extensionId)
    const manifest = (extension && extension.manifest) || {}
    sendIPCToWindow(win, 'sidePanelShow', {
      extensionId: next.extensionId,
      name: (extension && (miniExtensions.localized(extension.path, manifest, manifest.name) || extension.name)) || '',
      icon: (extension && miniExtensions.iconDataURL(extension.path, manifest)) || null
    })
    miniSidePanel.refresh(win)
  },
  // a panel gone (closed, or its page closed itself)
  forget: function (win, entry) {
    const state = miniSidePanel.windows.get(win.id)
    if (!state) return
    const i = state.entries.indexOf(entry)
    if (i === -1) return
    state.entries.splice(i, 1)
    try { win.getContentView().removeChildView(entry.view) } catch (e) {}
    if (livePage(entry.view)) livePage(entry.view).close()
    extensionAPI.emit(entry.extensionId, 'sidePanel.onClosed', [{ path: entry.path, windowId: win.id, tabId: entry.tabId === null ? undefined : entry.tabId }])
    if (state.shown === entry) state.shown = null
    miniSidePanel.update(win)
  },

  // × in its head: the panel showing
  close: function (win) {
    win = miniSidePanel.windowFor(win)
    const state = win && miniSidePanel.windows.get(win.id)
    if (state && state.shown) miniSidePanel.forget(win, state.shown)
  },
  // sidePanel.close: the extension's panels in the window (all of its, for every tab and for each)
  closeExtension: function (extensionId, win) {
    win = miniSidePanel.windowFor(win)
    const state = win && miniSidePanel.windows.get(win.id)
    if (!state) return
    for (const entry of state.entries.filter(e => e.extensionId === extensionId)) miniSidePanel.forget(win, entry)
  },
  // an extension's panels, wherever they're open (it's been turned off or removed)
  closeFor: function (extensionId) {
    for (const state of Array.from(miniSidePanel.windows.values())) {
      for (const entry of state.entries.filter(e => e.extensionId === extensionId)) miniSidePanel.forget(state.win, entry)
    }
  },
  // its options changed (setOptions): a panel turned off for where it is goes
  optionsChanged: function (ses, extension) {
    for (const state of Array.from(miniSidePanel.windows.values())) {
      for (const entry of state.entries.filter(e => e.extensionId === extension.id)) {
        if (!extensionTabs.panelFor(extension, entry.tabId)) miniSidePanel.forget(state.win, entry)
      }
    }
  },
  // the panels open, as runtime.getContexts describes them
  contexts: function (extensionId) {
    const found = []
    for (const state of miniSidePanel.windows.values()) {
      for (const entry of state.entries) {
        const contents = livePage(entry.view)
        if (!contents || entry.extensionId !== extensionId) continue
        found.push({
          contextType: 'SIDE_PANEL',
          contextId: 'mini-side-panel-' + contents.id,
          tabId: entry.tabId === null ? -1 : entry.tabId,
          windowId: state.win.id,
          frameId: 0,
          documentUrl: contents.getURL() || ('chrome-extension://' + extensionId + '/' + entry.path),
          documentOrigin: 'chrome-extension://' + extensionId,
          incognito: false
        })
      }
    }
    return found
  },

  isOpen: function (extensionId, win) {
    win = miniSidePanel.windowFor(win)
    const state = win && miniSidePanel.windows.get(win.id)
    return !!(state && state.shown && (!extensionId || state.shown.extensionId === extensionId))
  },
  // the toolbar button of an extension that opens its panel on a click (openPanelOnActionClick): shown, or
  // put away if it's the one showing
  toggle: function (ses, extension, win) {
    win = miniSidePanel.windowFor(win)
    if (!win) return
    if (miniSidePanel.isOpen(extension.id, win)) {
      miniSidePanel.closeExtension(extension.id, win)
      return
    }
    const shown = extensionTabs.panelFor(extension, miniSidePanel.currentTab(win))
    if (shown) miniSidePanel.open(ses, extension.id, shown.path, win, shown.tabId)
  },

  // back on screen where the browser UI said, above the page (and under the browser UI when it's raised)
  refresh: function (win) {
    const state = win && !win.isDestroyed() && miniSidePanel.windows.get(win.id)
    if (!state) return
    const entry = state.shown
    if (!entry || !livePage(entry.view)) return
    if (!state.bounds) {
      try { win.getContentView().removeChildView(entry.view) } catch (e) {}
      return
    }
    entry.view.setBounds(state.bounds)
    if (!win.getContentView().children.includes(entry.view)) addPageView(win, entry.view)
  }
}

// where the browser UI has room for it (null: none, as a page fills the screen)
ipc.on('sidePanelBounds', function (e, bounds) {
  const win = windows.windowFromContents(e.sender)?.win
  const state = win && miniSidePanel.windows.get(win.id)
  if (!state) return
  const ok = bounds && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(bounds[k])) && bounds.width > 0 && bounds.height > 0
  state.bounds = ok ? { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) } : null
  miniSidePanel.refresh(win)
})

// × in its head
ipc.on('sidePanelClose', function (e) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) miniSidePanel.close(win)
})
