/*
Chrome's tab APIs that electron-chrome-extensions hasn't, for extensions (main/extensionAPI.js):
- tabs: captureVisibleTab, move, duplicate, discard, highlight, group, ungroup, detectLanguage; a tab's place
  (index), whether it's highlighted, and its group, filled in for every tab the library describes
  (assignTabDetails); onMoved and onHighlighted.
- tabGroups: groups of tabs (Claude puts the tabs it works in into one), kept here, and shown on Mini's tabs
  as a thin line in the group's colour.
- sidePanel: an extension's page in a column at the window's right (main/sidePanel.js), for every tab or
  for one; openPanelOnActionClick.
- debugger: Chrome's DevTools protocol on a tab, through Electron's own (webContents.debugger).
- sessions: the tabs closed lately, to bring back.
- pageCapture (a tab as MHTML), tabCapture (a tab's stream, by id), desktopCapture (macOS's own picker, as
  for a site sharing the screen: main/screenShare.js).

Mini's tabs belong to its window's browser UI: what's done to one (moved, duplicated, put to sleep, muted)
is asked of it (extensionTabs.request, answered in js/extensionTabs.js), and it says where its tabs are
(extensionTabsState).
*/
const extensionTabs = {
  // Mini tab id -> { win, index, highlighted, selected }: from each window's browser UI
  places: new Map(),
  requests: new Map(),
  lastRequest: 0,

  // ---- Mini's tabs and the library's (a tab's id there is its page's webContents id) ----

  contentsOf: function (tabId) {
    const contents = Number.isInteger(tabId) ? webContents.fromId(tabId) : null
    return contents && !contents.isDestroyed() && getTabIDFromWebContents(contents) ? contents : null
  },
  miniIdOf: function (tabId) {
    const contents = extensionTabs.contentsOf(tabId)
    return contents ? getTabIDFromWebContents(contents) : null
  },
  tabIdOf: function (miniId) {
    const view = getView(miniId)
    return view && view.webContents && !view.webContents.isDestroyed() ? view.webContents.id : null
  },
  windowOf: function (tabId) {
    const contents = extensionTabs.contentsOf(tabId)
    return (contents && getWindowFromViewContents(contents)) || null
  },
  // a window by the library's id for it (its BaseWindow's), or the one tabs go to
  windowById: function (windowId) {
    if (Number.isInteger(windowId) && windowId >= 0) {
      const found = windows.getAll().find(w => w.id === windowId)
      if (found) return found
    }
    return miniExtensions.windowForTabs()
  },
  // the tab on screen in a window (its page)
  activeContents: function (win) {
    const id = win && !win.isDestroyed() ? windows.getState(win).selectedView : null
    const view = id ? getView(id) : null
    const contents = view && view.webContents
    return contents && !contents.isDestroyed() ? contents : null
  },
  details: function (tabId) {
    const contents = extensionTabs.contentsOf(tabId)
    if (!contents || !miniExtensions.api) return null
    try {
      return miniExtensions.api.api.tabs.createTabDetails(contents)
    } catch (e) {
      return null
    }
  },
  // the library told a tab has changed (its group, its place): tabs.onUpdated for what did
  changed: function (tabId) {
    try {
      if (miniExtensions.api) miniExtensions.api.api.tabs.onUpdated(tabId)
    } catch (e) {}
  },
  assignTabDetails: function (details, contents) {
    const miniId = getTabIDFromWebContents(contents)
    const place = miniId && extensionTabs.places.get(miniId)
    if (place) {
      details.index = place.index
      details.highlighted = place.highlighted || details.active
      details.selected = details.highlighted
    }
    const group = extensionTabs.groupOfTab.get(contents.id)
    details.groupId = group === undefined ? -1 : group
  },

  // something done to a tab by its window's browser UI (js/extensionTabs.js)
  request: function (win, action, data = {}) {
    return new Promise(function (resolve, reject) {
      if (!win || win.isDestroyed()) return reject(new Error('No window'))
      const requestId = ++extensionTabs.lastRequest
      const timer = setTimeout(function () {
        extensionTabs.requests.delete(requestId)
        reject(new Error('The browser didn\'t answer'))
      }, 5000)
      extensionTabs.requests.set(requestId, function (result) {
        clearTimeout(timer)
        extensionTabs.requests.delete(requestId)
        if (result && result.error) reject(new Error(result.error))
        else resolve(result)
      })
      sendIPCToWindow(win, 'extensionTabAction', Object.assign({ requestId, action }, data))
    })
  },

  // ---- tab groups ----

  groups: new Map(), // group id -> { id, title, color, collapsed, windowId, tabs: Set of tab ids }
  groupOfTab: new Map(), // tab id -> group id
  lastGroup: 0,
  colors: ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'],

  groupDetails: function (group) {
    return { id: group.id, title: group.title, color: group.color, collapsed: group.collapsed, windowId: group.windowId, shared: false }
  },
  groupOrThrow: function (groupId) {
    const group = extensionTabs.groups.get(groupId)
    if (!group) throw new Error('No group with id: ' + groupId + '.')
    return group
  },
  // the group's colour on its tabs, in every window
  showGroups: function () {
    const shown = {}
    for (const [tabId, groupId] of extensionTabs.groupOfTab) {
      const miniId = extensionTabs.miniIdOf(tabId)
      const group = extensionTabs.groups.get(groupId)
      if (miniId && group) shown[miniId] = { color: group.color, title: group.title }
    }
    for (const win of windows.getAll()) sendIPCToWindow(win, 'extensionTabGroups', shown)
  },
  ungroupTab: function (tabId) {
    const groupId = extensionTabs.groupOfTab.get(tabId)
    if (groupId === undefined) return
    extensionTabs.groupOfTab.delete(tabId)
    const group = extensionTabs.groups.get(groupId)
    if (!group) return
    group.tabs.delete(tabId)
    if (group.tabs.size === 0) {
      extensionTabs.groups.delete(groupId)
      extensionAPI.emitAll('tabGroups.onRemoved', [extensionTabs.groupDetails(group)], 'tabGroups')
    }
  },
  group: function (ctx, options = {}) {
    const tabIds = [].concat(options.tabIds || [])
    if (!tabIds.length) throw new Error('No tabs given')
    for (const tabId of tabIds) {
      if (!extensionTabs.contentsOf(tabId)) throw new Error('No tab with id: ' + tabId + '.')
    }
    let group
    if (options.groupId !== undefined && options.groupId !== -1) {
      group = extensionTabs.groupOrThrow(options.groupId)
    } else {
      const win = options.createProperties && Number.isInteger(options.createProperties.windowId)
        ? extensionTabs.windowById(options.createProperties.windowId)
        : extensionTabs.windowOf(tabIds[0])
      const used = new Set(Array.from(extensionTabs.groups.values()).map(g => g.color))
      group = {
        id: ++extensionTabs.lastGroup,
        title: '',
        color: extensionTabs.colors.find(c => !used.has(c)) || 'grey',
        collapsed: false,
        windowId: win ? win.id : -1,
        tabs: new Set()
      }
      extensionTabs.groups.set(group.id, group)
      extensionAPI.emitAll('tabGroups.onCreated', [extensionTabs.groupDetails(group)], 'tabGroups')
    }
    for (const tabId of tabIds) {
      if (extensionTabs.groupOfTab.get(tabId) === group.id) continue
      extensionTabs.ungroupTab(tabId)
      group.tabs.add(tabId)
      extensionTabs.groupOfTab.set(tabId, group.id)
      extensionTabs.changed(tabId)
    }
    extensionTabs.showGroups()
    return group.id
  },
  ungroup: function (ctx, tabIds) {
    for (const tabId of [].concat(tabIds || [])) {
      if (extensionTabs.groupOfTab.has(tabId)) {
        extensionTabs.ungroupTab(tabId)
        extensionTabs.changed(tabId)
      }
    }
    extensionTabs.showGroups()
  },
  // a tab closed: out of its group
  tabGone: function (tabId) {
    if (extensionTabs.groupOfTab.has(tabId)) {
      extensionTabs.ungroupTab(tabId)
      extensionTabs.showGroups()
    }
  },

  // ---- the side panel (main/sidePanel.js shows it) ----

  panelOptions: new Map(), // extension id -> { global: { path, enabled }, tabs: Map(tabId -> { path, enabled }), openOnClick }
  panelOf: function (extension) {
    const id = extension.id
    if (!extensionTabs.panelOptions.has(id)) {
      const manifest = extension.manifest || {}
      const path = (manifest.side_panel && manifest.side_panel.default_path) || ''
      extensionTabs.panelOptions.set(id, { global: { path, enabled: true }, tabs: new Map(), openOnClick: false })
    }
    return extensionTabs.panelOptions.get(id)
  },
  // what the panel shows for a tab: its own options, else every tab's
  panelFor: function (extension, tabId) {
    const options = extensionTabs.panelOf(extension)
    const own = Number.isInteger(tabId) ? options.tabs.get(tabId) : null
    if (own && own.enabled !== false && own.path) return { path: own.path, tabId }
    if (own && own.enabled === false) return null
    if (options.global.enabled === false || !options.global.path) return null
    return { path: options.global.path, tabId: null }
  },
  checkPath: function (path) {
    const page = String(path || '').replace(/^\//, '')
    if (!page || /^[a-z][a-z0-9+.-]*:/i.test(page) || page.includes('..')) throw new Error('Invalid path.')
    return page
  },

  // ---- debugger ----

  attached: new Map(), // extension id + ':' + tab id -> { contents, onMessage, onDetach, onGone }
  targetOf: function (target) {
    if (!target || typeof target !== 'object') throw new Error('No target given')
    let tabId = target.tabId
    if (!Number.isInteger(tabId) && typeof target.targetId === 'string') {
      const m = /^mini-tab-(\d+)$/.exec(target.targetId)
      tabId = m ? Number(m[1]) : NaN
    }
    if (target.extensionId) throw new Error('Cannot attach to the target with given id')
    const contents = extensionTabs.contentsOf(tabId)
    if (!contents) throw new Error('No tab with given id ' + (target.tabId !== undefined ? target.tabId : target.targetId) + '.')
    // never Mini's own pages, as Chrome never its chrome:// ones
    const url = contents.getURL()
    if (/^(mini|min|chrome|devtools):/.test(url)) throw new Error('Cannot access a mini:// URL')
    return { tabId, contents }
  },
  detachAll: function (id) {
    for (const [key, entry] of extensionTabs.attached) {
      if (key.startsWith(id + ':')) entry.detach('canceled_by_user')
    }
  }
}

// ---- tabs ----

extensionAPI.define('tabs', null, {
  captureVisibleTab: async function (ctx, windowId, options) {
    if (windowId && typeof windowId === 'object') {
      options = windowId
      windowId = undefined
    }
    const permissions = extensionAPI.permissions(ctx.extension)
    const hosts = [].concat((ctx.extension.manifest || {}).host_permissions || [], (ctx.extension.manifest || {}).permissions || [])
    if (!permissions.has('activeTab') && !hosts.some(h => h === '<all_urls>' || /^\*:\/\/\*\/\*$/.test(h))) {
      throw new Error('Either the \'<all_urls>\' or \'activeTab\' permission is required.')
    }
    const target = extensionTabs.activeContents(extensionTabs.windowById(windowId))
    if (!target) throw new Error('No active tab')
    const image = await target.capturePage()
    const format = options && options.format === 'png' ? 'png' : 'jpeg'
    if (format === 'png') return 'data:image/png;base64,' + image.toPNG().toString('base64')
    const quality = options && Number.isFinite(options.quality) ? Math.max(0, Math.min(100, options.quality)) : 92
    return 'data:image/jpeg;base64,' + image.toJPEG(quality).toString('base64')
  },
  move: async function (ctx, tabIds, properties = {}) {
    const list = [].concat(tabIds)
    const moved = []
    let index = Number.isInteger(properties.index) ? properties.index : -1
    for (const tabId of list) {
      const miniId = extensionTabs.miniIdOf(tabId)
      if (!miniId) throw new Error('No tab with id: ' + tabId + '.')
      const win = extensionTabs.windowOf(tabId)
      const to = Number.isInteger(properties.windowId) ? extensionTabs.windowById(properties.windowId) : win
      await extensionTabs.request(win, 'move', { tabId: miniId, index, toWindow: to && to !== win ? to.id : null })
      if (index !== -1) index++
      moved.push(extensionTabs.details(tabId))
    }
    return Array.isArray(tabIds) ? moved : moved[0]
  },
  duplicate: async function (ctx, tabId) {
    const miniId = extensionTabs.miniIdOf(tabId)
    if (!miniId) throw new Error('No tab with id: ' + tabId + '.')
    const before = new Set(Object.keys(viewMap))
    await extensionTabs.request(extensionTabs.windowOf(tabId), 'duplicate', { tabId: miniId })
    const contents = await miniExtensions.waitForNewView(before)
    return contents ? extensionTabs.details(contents.id) : undefined
  },
  discard: async function (ctx, tabId) {
    if (tabId === undefined) throw new Error('A tab id is needed')
    const miniId = extensionTabs.miniIdOf(tabId)
    if (!miniId) throw new Error('No tab with id: ' + tabId + '.')
    const details = extensionTabs.details(tabId)
    const result = await extensionTabs.request(extensionTabs.windowOf(tabId), 'discard', { tabId: miniId })
    if (!result || !result.done) throw new Error('Cannot discard tab with id: ' + tabId + '.')
    return details ? Object.assign(details, { discarded: true, status: 'unloaded' }) : undefined
  },
  highlight: async function (ctx, info = {}) {
    const win = extensionTabs.windowById(info.windowId)
    const indices = [].concat(info.tabs)
    await extensionTabs.request(win, 'highlight', { indices })
    return miniExtensions.api ? miniExtensions.api.api.windows.createWindowDetails(win) : { id: win.id }
  },
  group: function (ctx, options) {
    if (!extensionAPI.permitted(ctx.extension, 'tabGroups')) throw new Error('This extension hasn\'t the tabGroups permission')
    return extensionTabs.group(ctx, options)
  },
  ungroup: function (ctx, tabIds) {
    if (!extensionAPI.permitted(ctx.extension, 'tabGroups')) throw new Error('This extension hasn\'t the tabGroups permission')
    return extensionTabs.ungroup(ctx, tabIds)
  },
  detectLanguage: async function (ctx, tabId) {
    const contents = Number.isInteger(tabId) ? extensionTabs.contentsOf(tabId) : extensionTabs.activeContents(miniExtensions.windowForTabs())
    if (!contents) throw new Error('No tab with id: ' + tabId + '.')
    const lang = await contents.executeJavaScript('(document.documentElement.lang || "").trim()', false).catch(() => '')
    return lang ? lang.split(/[-_]/)[0].toLowerCase() : 'und'
  }
})

// ---- tabGroups ----

extensionAPI.define('tabGroups', 'tabGroups', {
  get: function (ctx, groupId) {
    return extensionTabs.groupDetails(extensionTabs.groupOrThrow(groupId))
  },
  query: function (ctx, info = {}) {
    return Array.from(extensionTabs.groups.values()).filter(function (g) {
      return (info.collapsed === undefined || g.collapsed === info.collapsed) &&
        (info.color === undefined || g.color === info.color) &&
        (info.title === undefined || g.title === info.title) &&
        (info.windowId === undefined || info.windowId === -2 || g.windowId === info.windowId)
    }).map(extensionTabs.groupDetails)
  },
  update: function (ctx, groupId, properties = {}) {
    const group = extensionTabs.groupOrThrow(groupId)
    if (typeof properties.title === 'string') group.title = properties.title
    if (typeof properties.color === 'string' && extensionTabs.colors.includes(properties.color)) group.color = properties.color
    if (typeof properties.collapsed === 'boolean') group.collapsed = properties.collapsed
    extensionAPI.emitAll('tabGroups.onUpdated', [extensionTabs.groupDetails(group)], 'tabGroups')
    extensionTabs.showGroups()
    return extensionTabs.groupDetails(group)
  },
  move: async function (ctx, groupId, properties = {}) {
    const group = extensionTabs.groupOrThrow(groupId)
    let index = Number.isInteger(properties.index) ? properties.index : -1
    for (const tabId of group.tabs) {
      const miniId = extensionTabs.miniIdOf(tabId)
      if (!miniId) continue
      await extensionTabs.request(extensionTabs.windowOf(tabId), 'move', { tabId: miniId, index })
      if (index !== -1) index++
    }
    extensionAPI.emitAll('tabGroups.onMoved', [extensionTabs.groupDetails(group)], 'tabGroups')
    return extensionTabs.groupDetails(group)
  }
})

// ---- sidePanel ----

extensionAPI.define('sidePanel', 'sidePanel', {
  setOptions: function (ctx, options = {}) {
    const panel = extensionTabs.panelOf(ctx.extension)
    const target = Number.isInteger(options.tabId) ? (panel.tabs.get(options.tabId) || {}) : panel.global
    if (options.path !== undefined) target.path = extensionTabs.checkPath(options.path)
    if (options.enabled !== undefined) target.enabled = options.enabled !== false
    if (Number.isInteger(options.tabId)) panel.tabs.set(options.tabId, target)
    // turned off for where it's showing: it goes
    miniSidePanel.optionsChanged(ctx.ses, ctx.extension)
  },
  getOptions: function (ctx, options = {}) {
    const panel = extensionTabs.panelOf(ctx.extension)
    const own = Number.isInteger(options.tabId) ? panel.tabs.get(options.tabId) : null
    const from = own || panel.global
    return { path: from.path || undefined, enabled: from.enabled !== false, tabId: own ? options.tabId : undefined }
  },
  setPanelBehavior: function (ctx, behavior = {}) {
    if (typeof behavior.openPanelOnActionClick === 'boolean') extensionTabs.panelOf(ctx.extension).openOnClick = behavior.openPanelOnActionClick
  },
  getPanelBehavior: function (ctx) {
    return { openPanelOnActionClick: extensionTabs.panelOf(ctx.extension).openOnClick }
  },
  open: function (ctx, options = {}) {
    let tabId = Number.isInteger(options.tabId) ? options.tabId : null
    const win = tabId !== null ? extensionTabs.windowOf(tabId) : extensionTabs.windowById(options.windowId)
    if (!win) throw new Error('No window to open the side panel in')
    if (tabId === null) {
      const active = extensionTabs.activeContents(win)
      tabId = active ? active.id : null
    }
    const shown = extensionTabs.panelFor(ctx.extension, tabId)
    if (!shown) throw new Error('No active side panel for windowId: ' + win.id)
    miniSidePanel.open(ctx.ses, ctx.id, shown.path, win, shown.tabId)
  },
  close: function (ctx, options = {}) {
    const win = Number.isInteger(options.tabId) ? extensionTabs.windowOf(options.tabId) : extensionTabs.windowById(options.windowId)
    miniSidePanel.closeExtension(ctx.id, win)
  },
  // the panels open, for runtime.getContexts (js/preload/extensionStandIns.js)
  contexts: function (ctx) {
    return miniSidePanel.contexts(ctx.id)
  }
})

// ---- debugger ----

extensionAPI.define('debugger', 'debugger', {
  attach: function (ctx, target, version) {
    const { tabId, contents } = extensionTabs.targetOf(target)
    if (version && !/^1\.\d+$/.test(version)) throw new Error('Requested protocol version is not supported: ' + version + '.')
    const key = ctx.id + ':' + tabId
    if (extensionTabs.attached.has(key)) throw new Error('Another debugger is already attached to the tab with id: ' + tabId + '.')
    try {
      contents.debugger.attach(version || '1.3')
    } catch (e) {
      if (!/already attached/i.test(e.message)) throw new Error('Cannot attach to the target with given id')
    }
    const source = { tabId }
    const entry = {
      contents,
      onMessage: (e, method, params, sessionId) => extensionAPI.emit(ctx.id, 'debugger.onEvent', [sessionId ? Object.assign({ sessionId }, source) : source, method, params]),
      onDetach: (e, reason) => entry.detach(reason === 'target closed' ? 'target_closed' : 'canceled_by_user', true),
      onGone: () => entry.detach('target_closed', true),
      detach: function (reason, already) {
        if (!extensionTabs.attached.has(key)) return
        extensionTabs.attached.delete(key)
        if (!contents.isDestroyed()) {
          contents.debugger.removeListener('message', entry.onMessage)
          contents.debugger.removeListener('detach', entry.onDetach)
          contents.removeListener('destroyed', entry.onGone)
          if (!already && ![...extensionTabs.attached.values()].some(o => o.contents === contents)) {
            try { contents.debugger.detach() } catch (e) {}
          }
        }
        if (reason) extensionAPI.emit(ctx.id, 'debugger.onDetach', [source, reason])
      }
    }
    contents.debugger.on('message', entry.onMessage)
    contents.debugger.on('detach', entry.onDetach)
    contents.once('destroyed', entry.onGone)
    extensionTabs.attached.set(key, entry)
  },
  detach: function (ctx, target) {
    const { tabId } = extensionTabs.targetOf(target)
    const entry = extensionTabs.attached.get(ctx.id + ':' + tabId)
    if (!entry) throw new Error('Debugger is not attached to the tab with id: ' + tabId + '.')
    entry.detach(null)
  },
  sendCommand: async function (ctx, target, method, params) {
    const { tabId } = extensionTabs.targetOf(target)
    const entry = extensionTabs.attached.get(ctx.id + ':' + tabId)
    if (!entry || entry.contents.isDestroyed()) throw new Error('Debugger is not attached to the tab with id: ' + tabId + '.')
    try {
      return await entry.contents.debugger.sendCommand(String(method), params || {}, target.sessionId)
    } catch (e) {
      // Chrome's words: the protocol's own error, as JSON
      throw new Error(typeof e.message === 'string' && e.message.startsWith('{') ? e.message : JSON.stringify({ code: -32000, message: e.message }))
    }
  },
  getTargets: function (ctx) {
    const targets = []
    for (const contents of webContents.getAllWebContents()) {
      if (contents.isDestroyed() || !getTabIDFromWebContents(contents)) continue
      const url = contents.getURL()
      targets.push({
        type: 'page',
        id: 'mini-tab-' + contents.id,
        tabId: contents.id,
        title: contents.getTitle(),
        url,
        faviconUrl: contents.favicon || undefined,
        attached: [...extensionTabs.attached.values()].some(e => e.contents === contents) || contents.isDevToolsOpened()
      })
    }
    return targets
  }
})

// ---- sessions ----

extensionAPI.define('sessions', 'sessions', {
  getRecentlyClosed: async function (ctx, filter = {}) {
    const win = miniExtensions.windowForTabs()
    const closed = (await extensionTabs.request(win, 'recentlyClosed').catch(() => null)) || []
    const max = Math.min(25, Number.isInteger(filter.maxResults) ? filter.maxResults : 25)
    return closed.slice(0, max).map((tab, i) => ({
      lastModified: Math.round((tab.closedAt || Date.now()) / 1000),
      tab: { sessionId: String(i), url: tab.url, title: tab.title || tab.url, index: -1, windowId: win ? win.id : -1, active: false, highlighted: false, pinned: false, incognito: false, selected: false, discarded: true, autoDiscardable: true, groupId: -1 }
    }))
  },
  getDevices: function () {
    return []
  },
  restore: async function (ctx, sessionId) {
    const win = miniExtensions.windowForTabs()
    const before = new Set(Object.keys(viewMap))
    const done = await extensionTabs.request(win, 'restoreClosed', { index: sessionId === undefined ? 0 : Number(sessionId) })
    if (!done || !done.done) throw new Error('There are no sessions to restore.')
    const contents = await miniExtensions.waitForNewView(before)
    return { lastModified: Math.round(Date.now() / 1000), tab: contents ? extensionTabs.details(contents.id) : undefined }
  }
})

// ---- pageCapture, tabCapture, desktopCapture ----

extensionAPI.define('pageCapture', 'pageCapture', {
  saveAsMHTML: async function (ctx, details = {}) {
    const contents = extensionTabs.contentsOf(details.tabId)
    if (!contents) throw new Error('No tab with id: ' + details.tabId + '.')
    const file = path.join(app.getPath('temp'), 'mini-page-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.mhtml')
    try {
      await contents.savePage(file, 'MHTML')
      const data = await fs.promises.readFile(file)
      return { __miniBlob: data.toString('base64'), type: 'multipart/related' }
    } finally {
      fs.promises.unlink(file).catch(() => {})
    }
  }
})

extensionAPI.define('tabCapture', 'tabCapture', {
  getMediaStreamId: function (ctx, options = {}) {
    let tabId = options.targetTabId
    if (!Number.isInteger(tabId)) {
      const active = extensionTabs.activeContents(miniExtensions.windowForTabs())
      tabId = active ? active.id : null
    }
    const target = extensionTabs.contentsOf(tabId)
    if (!target) throw new Error('Invalid tab id.')
    // whoever will play it: the tab asked for, else the extension's own page (its offscreen page, for a worker)
    let consumer = Number.isInteger(options.consumerTabId) ? webContents.fromId(options.consumerTabId) : ctx.sender
    if (!consumer) {
      const frame = extensionAPI.framesOf(ctx.id, ctx.ses)[0]
      consumer = frame ? webContents.getAllWebContents().find(c => !c.isDestroyed() && c.mainFrame === frame.top) : null
    }
    if (!consumer || consumer.isDestroyed()) throw new Error('No page to receive the stream: open an offscreen document first')
    return target.getMediaSourceId(consumer)
  },
  getCapturedTabs: function () {
    return []
  }
})

extensionAPI.define('desktopCapture', 'desktopCapture', {
  chooseDesktopMedia: async function (ctx, sources) {
    const wanted = [].concat(sources || [])
    const kind = wanted.includes('screen') ? 'screen' : wanted.includes('window') ? 'window' : wanted.includes('tab') ? 'tab' : null
    if (!kind) throw new Error('No source type given')
    if (kind === 'tab') {
      // a tab: the one on screen, as a stream id for it
      const active = extensionTabs.activeContents(miniExtensions.windowForTabs())
      if (!active) return { streamId: '' }
      const consumer = ctx.sender || active
      return { streamId: active.getMediaSourceId(consumer), canRequestAudioTrack: true }
    }
    if (process.platform === 'darwin') {
      const picked = await new Promise(function (resolve) {
        childProcess.execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macPickerScript, kind], { timeout: 10 * 60 * 1000 }, function (err, stdout) {
          const out = String(stdout || '').trim()
          resolve(!err && /^(window|screen):\d+:0$/.test(out) ? out : null)
        })
      })
      if (picked) return { streamId: picked, canRequestAudioTrack: kind === 'screen' }
      return { streamId: '' }
    }
    const found = await desktopCapturer.getSources({ types: [kind], thumbnailSize: { width: 0, height: 0 } }).catch(() => [])
    return { streamId: found[0] ? found[0].id : '' }
  },
  cancelChooseDesktopMedia: function () {}
})

// ---- what the browser UI says, and answers ----

ipc.on('extensionTabsState', function (e, state) {
  const win = windows.windowFromContents(e.sender)?.win
  if (!win || !state || !Array.isArray(state.order)) return
  const highlighted = new Set([].concat(state.highlighted || []))
  const moved = []
  // this window's tabs, as they are now
  for (const [miniId, place] of extensionTabs.places) {
    if (place.win === win && !state.order.includes(miniId)) extensionTabs.places.delete(miniId)
  }
  state.order.forEach(function (miniId, index) {
    const before = extensionTabs.places.get(miniId)
    const now = { win, index, highlighted: highlighted.has(miniId) || miniId === state.selected }
    extensionTabs.places.set(miniId, now)
    if (before && before.win === win && before.index !== index) moved.push([miniId, before.index, index])
  })
  for (const [miniId, fromIndex, toIndex] of moved) {
    const tabId = extensionTabs.tabIdOf(miniId)
    if (tabId !== null) extensionAPI.emitAll('tabs.onMoved', [tabId, { windowId: win.id, fromIndex, toIndex }])
  }
  const tabIds = state.order.filter(m => highlighted.has(m) || m === state.selected).map(extensionTabs.tabIdOf).filter(id => id !== null)
  extensionAPI.emitAll('tabs.onHighlighted', [{ windowId: win.id, tabIds }])
})
ipc.on('extensionTabActionDone', function (e, requestId, result) {
  const answer = extensionTabs.requests.get(requestId)
  if (answer) answer(result)
})

app.on('web-contents-created', function (e, contents) {
  contents.once('destroyed', function () {
    extensionTabs.tabGone(contents.id)
  })
})
