/*
The side panel, as Brave's: Phantom's own panel page (chrome.sidePanel; only for the extensions in
miniExtensions.sidePanelExtensions) in a column at the right of the window, beside the page, for as long as
it's open. One a window: another's opening takes its place.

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
  panels: new Map(), // window id -> { view, extensionId, path, bounds }

  windowFor: function (win) {
    return (win && !win.isDestroyed() && win) || miniExtensions.windowForTabs()
  },

  // the extension's panel page, in the window's panel
  open: function (ses, extensionId, path, win) {
    win = miniSidePanel.windowFor(win)
    if (!win) throw new Error('No window to open the side panel in')
    const extension = (ses.extensions || ses).getExtension(extensionId)
    if (!extension) throw new Error('No such extension')
    const page = String(path || '').replace(/^\//, '')
    const url = 'chrome-extension://' + extensionId + '/' + page
    let panel = miniSidePanel.panels.get(win.id)
    if (panel && panel.extensionId === extensionId && panel.path === page && livePage(panel.view)) {
      miniSidePanel.tellUI(win, panel, extension)
      return
    }
    if (panel) miniSidePanel.close(win, { quiet: true })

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
    // the page closing itself (window.close()) closes the panel
    view.webContents.on('destroyed', function () {
      const now = miniSidePanel.panels.get(win.id)
      if (now && now.view === view) miniSidePanel.close(win)
    })
    view.webContents.loadURL(url).catch(e => console.warn('side panel', e.message))
    panel = { view, extensionId, path: page, bounds: null }
    miniSidePanel.panels.set(win.id, panel)
    if (!win.miniSidePanelWatched) {
      win.miniSidePanelWatched = true
      win.once('closed', function () {
        const left = miniSidePanel.panels.get(win.id)
        miniSidePanel.panels.delete(win.id)
        if (left && livePage(left.view)) livePage(left.view).close()
      })
    }
    miniSidePanel.tellUI(win, panel, extension)
  },

  tellUI: function (win, panel, extension) {
    const manifest = extension.manifest || {}
    sendIPCToWindow(win, 'sidePanelShow', {
      extensionId: panel.extensionId,
      name: miniExtensions.localized(extension.path, manifest, manifest.name) || extension.name || '',
      icon: miniExtensions.iconDataURL(extension.path, manifest) || null
    })
  },

  close: function (win, options = {}) {
    win = miniSidePanel.windowFor(win)
    if (!win) return
    const panel = miniSidePanel.panels.get(win.id)
    if (!panel) return
    miniSidePanel.panels.delete(win.id)
    try { win.getContentView().removeChildView(panel.view) } catch (e) {}
    if (livePage(panel.view)) livePage(panel.view).close()
    if (!options.quiet) sendIPCToWindow(win, 'sidePanelHide')
  },

  // an extension's panels, wherever they're open (it's been turned off or removed)
  closeFor: function (extensionId) {
    for (const win of windows.getAll()) {
      const panel = miniSidePanel.panels.get(win.id)
      if (panel && panel.extensionId === extensionId) miniSidePanel.close(win)
    }
  },

  isOpen: function (extensionId, win) {
    win = miniSidePanel.windowFor(win)
    const panel = win && miniSidePanel.panels.get(win.id)
    return !!(panel && (!extensionId || panel.extensionId === extensionId))
  },

  // back on screen where the browser UI said, above the page (and under the browser UI when it's raised)
  refresh: function (win) {
    const panel = win && !win.isDestroyed() && miniSidePanel.panels.get(win.id)
    if (!panel || !livePage(panel.view)) return
    if (!panel.bounds) {
      try { win.getContentView().removeChildView(panel.view) } catch (e) {}
      return
    }
    panel.view.setBounds(panel.bounds)
    if (!win.getContentView().children.includes(panel.view)) addPageView(win, panel.view)
  }
}

// where the browser UI has room for it (null: none, as a page fills the screen)
ipc.on('sidePanelBounds', function (e, bounds) {
  const win = windows.windowFromContents(e.sender)?.win
  const panel = win && miniSidePanel.panels.get(win.id)
  if (!panel) return
  const ok = bounds && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(bounds[k])) && bounds.width > 0 && bounds.height > 0
  panel.bounds = ok ? { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) } : null
  miniSidePanel.refresh(win)
})

// × in its head
ipc.on('sidePanelClose', function (e) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) miniSidePanel.close(win)
})
