/*
Extensions (Settings > Extensions), as Search has them: Chrome extensions, added from the Chrome Web Store
(its own Add button on an extension's page, or a pasted link or id), brought over from other browsers
(installed fresh from the store, asking about each one), loaded unpacked from a folder, or from the Safari
extensions inside apps in Applications.

electron-chrome-extensions gives them the chrome.* APIs Electron lacks (tabs, windows, the toolbar button
and its popup), and Mini the rest of Chrome's (main/extensionAPI.js: side panel, tab groups, debugger,
bookmarks, history, downloads, webRequest…); electron-chrome-web-store installs from the store and keeps them
up to date. They run in
the pages of the signed-in tasks (the shared 'persist:webcontent' session), and in a signed-out task's pages
too; never in private tabs (see below).

What's kept (settings): extensionsState { id: { enabled, allowPrivate } }, unpackedExtensions [paths],
safariExtensions (on or off). Store installs live in userData/Extensions/<id>/<version>.
*/
// fs comes with the main bundle (main/main.js)
const os = require('os')
const crypto = require('crypto')

const extensionsPartition = 'persist:webcontent'

// Electron warns of permissions it doesn't know that Mini provides itself (the extension menu items); others still show
const emitWarning = process.emitWarning
process.emitWarning = function (warning, type) {
  const text = String(warning && warning.message ? warning.message : warning)
  if ((type === 'ExtensionLoadWarning' || (type && type.type === 'ExtensionLoadWarning')) && /^Warnings loading extension at /.test(text)) {
    const others = text.split('\n').filter(line => line.trim() && !/Permission '(contextMenus|menus)' is unknown/.test(line))
    if (others.length <= 1) return
    warning = others.join('\n')
  }
  return emitWarning.apply(process, [warning].concat(Array.prototype.slice.call(arguments, 1)))
}

const miniExtensions = {
  api: null,
  ses: null,
  webStore: null,
  ready: null,
  dir: null,
  // where each loaded extension came from: 'store', 'unpacked' or 'safari', and its folder
  sources: new Map(), // id -> { source, path }

  state: function (id) {
    const all = settings.get('extensionsState') || {}
    return Object.assign({ enabled: true, allowPrivate: false }, all[id] || {})
  },
  setState: function (id, changes) {
    const all = Object.assign({}, settings.get('extensionsState') || {})
    all[id] = Object.assign({}, miniExtensions.state(id), changes)
    settings.set('extensionsState', all)
  },
  forget: function (id) {
    const all = Object.assign({}, settings.get('extensionsState') || {})
    delete all[id]
    settings.set('extensionsState', all)
    const versions = Object.assign({}, settings.get('extensionsVersions') || {})
    delete versions[id]
    settings.set('extensionsVersions', versions)
  },

  /*
  chrome.runtime.onInstalled, which Electron never fires (js/preload/extensionWorker.js asks for this as each
  extension's worker starts): 'install' the first time after it's added, 'update' when its version has
  changed. One added before Mini did this is told 'update', from the version it has, so it sets itself up
  again without greeting you as new.
  */
  freshInstalls: new Set(),
  // remember: false only tells what there is to tell; delivered() then records it, once a worker has acted on it
  installedDetails: function (id, remember = true) {
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    const extension = extensions.getExtension(id)
    if (!extension) return null
    const version = extension.manifest.version || ''
    const versions = Object.assign({}, settings.get('extensionsVersions') || {})
    if (versions[id] === version) return null
    let details
    if (versions[id]) {
      details = { reason: 'update', previousVersion: versions[id] }
    } else if (miniExtensions.freshInstalls.has(id)) {
      details = { reason: 'install' }
    } else {
      details = { reason: 'update', previousVersion: version }
    }
    if (!remember) return details
    miniExtensions.freshInstalls.delete(id)
    versions[id] = version
    settings.set('extensionsVersions', versions)
    return details
  },
  // the id Chromium gives an unpacked extension: from its folder's path
  unpackedId: function (dir) {
    return crypto.createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 32).split('').map(c => 'abcdefghijklmnop'[parseInt(c, 16)]).join('')
  },
  /*
  Chrome's APIs Electron hasn't (js/preload/extensionStandIns.js, answered by main/extensionAPI.js), in a
  session's extension workers and pages: run twice, before the library's own preload, which freezes chrome
  once it has added its APIs to it (the namespaces Mini adds: tabGroups, sidePanel, debugger…), and after it
  (what the library's own namespaces lack: tabs.captureVisibleTab, tabs.group…). The second is registered
  once the library is (patches).
  */
  standIns: function (ses) {
    const filePath = path.join(__dirname, 'js', 'preload', 'extensionStandIns.js')
    ses.registerPreloadScript({ id: 'mini-extension-stand-ins-worker', type: 'service-worker', filePath })
    ses.registerPreloadScript({ id: 'mini-extension-stand-ins-page', type: 'frame', filePath })
    extensionAPI.watchWorkers(ses)
    // an extension turned off or removed: its side panels and debugging go
    ;(ses.extensions || ses).on('extension-unloaded', function (e, extension) {
      miniSidePanel.closeFor(extension.id)
      extensionTabs.detachAll(extension.id)
    })
  },
  patches: function (ses) {
    const filePath = path.join(__dirname, 'js', 'preload', 'extensionStandIns.js')
    ses.registerPreloadScript({ id: 'mini-extension-patches-worker', type: 'service-worker', filePath })
    ses.registerPreloadScript({ id: 'mini-extension-patches-page', type: 'frame', filePath })
  },
  /*
  chrome.identity.launchWebAuthFlow, for an extension that asks for identity: the page asked for, in a window of
  Mini's (with the session's sign-ins), until it goes to the extension's own https://<id>.chromiumapp.org/
  address, which is given back, as Chrome does; closed first, it's refused. Asked not to bother the user
  (interactive false), the window isn't shown, and gives up if it doesn't get there on its own.
  */
  authFlow: function (ses, id, url, interactive) {
    return new Promise(function (resolve, reject) {
      const extension = (ses.extensions || ses).getExtension(id)
      const permissions = (extension && extension.manifest && [].concat(extension.manifest.permissions || [], extension.manifest.optional_permissions || [])) || []
      if (!permissions.includes('identity')) return reject(new Error('This extension hasn\'t the identity permission'))
      let start = null
      try { start = new URL(url) } catch (e) {}
      if (!start || (start.protocol !== 'https:' && start.protocol !== 'http:')) return reject(new Error('Authorization page could not be loaded.'))
      const done = 'https://' + id + '.chromiumapp.org/'
      const win = new BrowserWindow({
        width: 520,
        height: 700,
        show: false,
        title: (extension && extension.name) || '',
        webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false }
      })
      let finished = false
      let timer = null
      const finish = function (error, value) {
        if (finished) return
        finished = true
        clearTimeout(timer)
        if (!win.isDestroyed()) win.destroy()
        if (error) reject(error)
        else resolve(value)
      }
      const watch = function (e, to) {
        const address = (e && typeof e.url === 'string' && e.url) || to
        if (typeof address === 'string' && address.startsWith(done)) {
          if (e && e.preventDefault) e.preventDefault()
          finish(null, address)
        }
      }
      win.webContents.on('will-redirect', watch)
      win.webContents.on('will-navigate', watch)
      win.webContents.on('did-start-navigation', watch)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.on('closed', () => finish(new Error('The user did not approve access.')))
      if (interactive) {
        win.once('ready-to-show', () => { if (!finished) win.show() })
      } else {
        timer = setTimeout(() => finish(new Error('User interaction required.')), 10000)
      }
      win.loadURL(start.href).catch(function () {})
    })
  },
  // an answer to an extension as { value } or { error }: thrown, Electron would wrap its message ("Error invoking
  // remote method…"), and extensions look at Chrome's own words
  answerPlainly: function (promise) {
    return Promise.resolve(promise).then(value => ({ value }), e => ({ error: String((e && e.message) || e) }))
  },
  answerWorkers: function (ses) {
    ses.registerPreloadScript({
      id: 'mini-extension-worker',
      type: 'service-worker',
      filePath: path.join(__dirname, 'js', 'preload', 'extensionWorker.js')
    })
    /*
    An extension's worker asks, as it starts, whether it was just installed or updated (onInstalled), and
    is told once it's running. Asking is a plain message, not an invoke: one the main process couldn't get hold of as it
    started has nobody listening, and an invoke would fail with an error in the console; its question
    just goes unheard. The notice isn't used up by being told, only once a worker says it has acted on it
    and hasn't begun stopping by then: on installing, Chromium starts a first worker and stops it again at
    once, and what that one asked for (its menu items) is lost with it. The next worker is told again.
    */
    const workers = new Map() // versionId -> { asked, running, tell }: the extension workers starting or running
    ses.serviceWorkers.on('running-status-changed', function ({ runningStatus, versionId }) {
      if (runningStatus === 'stopping' || runningStatus === 'stopped') {
        workers.delete(versionId)
        return
      }
      const known = workers.get(versionId)
      if (runningStatus === 'running') {
        // (a message sent before then doesn't reach it.) A moment later, and only if it's still running:
        // the first worker of an extension being installed is stopped as soon as it runs, and told, its
        // calls would only fail as it goes
        if (known) {
          setTimeout(function () {
            if (workers.get(versionId) !== known) return
            known.running = true
            if (known.asked) known.tell()
          }, 50)
        }
        return
      }
      if (runningStatus !== 'starting') return
      const worker = ses.serviceWorkers.getWorkerFromVersionID(versionId)
      const m = worker && /^chrome-extension:\/\/([a-p]{32})\//.exec(worker.scope || '')
      if (!m) return
      const entry = {
        asked: false,
        running: false,
        tell: function () {
          const details = miniExtensions.installedDetails(m[1], false)
          if (details && !worker.isDestroyed()) worker.send('miniExtensionTell', details)
        }
      }
      workers.set(versionId, entry)
      worker.ipc.removeHandler('miniIdentityAuthFlow')
      worker.ipc.handle('miniIdentityAuthFlow', (e, url, interactive) => miniExtensions.answerPlainly(miniExtensions.authFlow(ses, m[1], url, interactive)))
      worker.ipc.removeAllListeners('miniExtensionAsk')
      worker.ipc.removeAllListeners('miniExtensionDone')
      worker.ipc.on('miniExtensionAsk', function () {
        entry.asked = true
        if (entry.running) entry.tell()
      })
      worker.ipc.on('miniExtensionDone', function () {
        if (workers.get(versionId) === entry) miniExtensions.installedDetails(m[1], true)
      })
    })
  },

  // ---- reading an extension's folder ----

  manifestAt: function (dir) {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
    } catch (e) {
      return null
    }
  },
  // a name like __MSG_appName__ read from the extension's own messages
  localized: function (dir, manifest, value) {
    const m = /^__MSG_(.+)__$/.exec(value || '')
    if (!m) {
      return value || ''
    }
    const key = m[1].toLowerCase()
    const locales = [app.getLocale().replace('-', '_'), app.getLocale().split('-')[0], manifest.default_locale, 'en'].filter(Boolean)
    for (const locale of locales) {
      try {
        const messages = JSON.parse(fs.readFileSync(path.join(dir, '_locales', locale, 'messages.json'), 'utf8'))
        const entry = Object.keys(messages).find(k => k.toLowerCase() === key)
        if (entry && messages[entry].message) {
          return messages[entry].message
        }
      } catch (e) {}
    }
    return value
  },
  iconDataURL: function (dir, manifest) {
    const icons = manifest.icons || (manifest.action || manifest.browser_action || {}).default_icon || {}
    const sizes = typeof icons === 'string' ? [[128, icons]] : Object.entries(icons).map(([size, file]) => [Number(size), file])
    sizes.sort((a, b) => Math.abs(a[0] - 48) - Math.abs(b[0] - 48))
    for (const [, file] of sizes) {
      try {
        const image = nativeImage.createFromPath(path.join(dir, file))
        if (!image.isEmpty()) {
          return image.resize({ width: 32, height: 32 }).toDataURL()
        }
      } catch (e) {}
    }
    return null
  },
  // the newest version folder of a store install: Extensions/<id>/<version>
  storeFolder: function (id) {
    try {
      const base = path.join(miniExtensions.dir, id)
      const versions = fs.readdirSync(base).filter(v => fs.existsSync(path.join(base, v, 'manifest.json')))
      versions.sort((a, b) => {
        const pa = a.split(/[._]/).map(Number)
        const pb = b.split(/[._]/).map(Number)
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0)
        }
        return 0
      })
      return versions.length ? path.join(base, versions[versions.length - 1]) : null
    } catch (e) {
      return null
    }
  },
  storeIds: function () {
    try {
      return fs.readdirSync(miniExtensions.dir).filter(id => /^[a-p]{32}$/.test(id) && miniExtensions.storeFolder(id))
    } catch (e) {
      return []
    }
  },
  // Safari web extensions inside apps: <App>.app/Contents/PlugIns/<Ext>.appex/Contents/Resources/manifest.json
  safariFolders: function () {
    const found = []
    for (const apps of ['/Applications', path.join(os.homedir(), 'Applications')]) {
      let names = []
      try { names = fs.readdirSync(apps).filter(n => n.endsWith('.app')) } catch (e) {}
      for (const name of names) {
        const plugins = path.join(apps, name, 'Contents', 'PlugIns')
        let appexes = []
        try { appexes = fs.readdirSync(plugins).filter(n => n.endsWith('.appex')) } catch (e) {}
        for (const appex of appexes) {
          const resources = path.join(plugins, appex, 'Contents', 'Resources')
          const manifest = miniExtensions.manifestAt(resources)
          if (manifest && manifest.manifest_version && manifest.name) {
            found.push(resources)
          }
        }
      }
    }
    return found
  },

  // ---- loading ----

  /*
  activeTab, as Electron lacks it. In Chrome, pressing an extension's button (or its item in a page's menu)
  lets it reach into the tab on screen, with no host permission of its own: Google Translate's popup reads
  the text picked in the page that way (chrome.scripting.executeScript). Electron never grants it, so the
  call fails. An extension that asks for activeTab is given, instead, the sites its own content scripts
  already run in (for Translate, every page): no further than it already reaches, and enough for its
  button and menu items to work. Only for the ones installed from the store, in Mini's own folder (an
  unpacked extension's folder is yours, and isn't written to).
  */
  activeTabHosts: function (manifest) {
    const permissions = manifest.permissions || []
    if (!permissions.includes('activeTab')) return null
    const wanted = new Set()
    for (const script of manifest.content_scripts || []) {
      for (const match of script.matches || []) wanted.add(match)
    }
    const has = new Set(manifest.manifest_version >= 3 ? (manifest.host_permissions || []) : permissions)
    const missing = Array.from(wanted).filter(m => !has.has(m) && !has.has('<all_urls>'))
    return missing.length ? missing : null
  },
  grantActiveTab: function (dir) {
    if (!miniExtensions.dir || !path.resolve(dir).startsWith(path.resolve(miniExtensions.dir) + path.sep)) return false
    const manifest = miniExtensions.manifestAt(dir)
    const missing = manifest && miniExtensions.activeTabHosts(manifest)
    if (!missing) return false
    if (manifest.manifest_version >= 3) {
      manifest.host_permissions = (manifest.host_permissions || []).concat(missing)
    } else {
      manifest.permissions = manifest.permissions.concat(missing)
    }
    try {
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
      return true
    } catch (e) {
      console.warn('extension not given its tab:', dir, e.message)
      return false
    }
  },

  loadInto: async function (ses, dir) {
    miniExtensions.grantActiveTab(dir)
    const extensions = ses.extensions || ses
    const extension = await extensions.loadExtension(dir, { allowFileAccess: true })
    if (extension.manifest.manifest_version === 3 && extension.manifest.background && extension.manifest.background.service_worker) {
      await ses.serviceWorkers.startWorkerForScope('chrome-extension://' + extension.id).catch(() => {})
    }
    return extension
  },
  // every extension Mini knows of, whether loaded or switched off
  known: function () {
    const list = []
    for (const id of miniExtensions.storeIds()) {
      list.push({ source: 'store', path: miniExtensions.storeFolder(id), id })
    }
    for (const dir of settings.get('unpackedExtensions') || []) {
      list.push({ source: 'unpacked', path: dir })
    }
    if (settings.get('safariExtensions') === true) {
      for (const dir of miniExtensions.safariFolders()) {
        list.push({ source: 'safari', path: dir })
      }
    }
    return list
  },
  loadAll: async function () {
    for (const item of miniExtensions.known()) {
      await miniExtensions.loadOne(item)
    }
    miniExtensions.changed()
  },
  // loads it (unless it's switched off), and notes where it came from
  loadOne: async function (item) {
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    const already = extensions.getAllExtensions().find(e => path.resolve(e.path) === path.resolve(item.path))
    let id = item.id || (already && already.id)
    if (id && !miniExtensions.state(id).enabled) {
      miniExtensions.sources.set(id, { source: item.source, path: item.path })
      return null
    }
    try {
      const extension = already || await miniExtensions.loadInto(miniExtensions.ses, item.path)
      id = extension.id
      miniExtensions.sources.set(id, { source: item.source, path: item.path })
      if (!miniExtensions.state(id).enabled) {
        extensions.removeExtension(id)
      }
      return extension
    } catch (e) {
      console.warn('extension not loaded:', item.path, e.message)
      return null
    }
  },

  // ---- what Settings shows ----

  list: function () {
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    const loaded = new Map(extensions.getAllExtensions().map(e => [e.id, e]))
    const rows = []
    const seen = new Set()
    const add = function (id, dir, source) {
      if (!id || seen.has(id)) return
      seen.add(id)
      const manifest = (loaded.get(id) && loaded.get(id).manifest) || miniExtensions.manifestAt(dir) || {}
      const state = miniExtensions.state(id)
      rows.push({
        id,
        name: miniExtensions.localized(dir, manifest, manifest.name) || id,
        version: manifest.version || '',
        source,
        enabled: state.enabled && loaded.has(id),
        allowPrivate: state.allowPrivate,
        icon: miniExtensions.iconDataURL(dir, manifest),
        storeURL: source === 'store' ? 'https://chromewebstore.google.com/detail/' + id : null
      })
    }
    for (const [id, info] of miniExtensions.sources) {
      add(id, info.path, info.source)
    }
    for (const [id, extension] of loaded) {
      add(id, extension.path, 'unpacked')
    }
    rows.sort((a, b) => a.name.localeCompare(b.name))
    return rows
  },
  // Settings pages, wherever open, show the change
  changed: function () {
    const list = miniExtensions.list()
    webContents.getAllWebContents().forEach(function (contents) {
      if (!contents.isDestroyed() && contents.getURL().startsWith('mini://app/pages/settings/')) {
        contents.send('extensionsChanged', list)
      }
    })
    // and the tab bar's extensions button (js/navbar/extensionActions.js)
    windows.getAll().forEach(function (win) {
      sendIPCToWindow(win, 'extensionsChanged', list)
    })
  },

  // ---- adding and taking away ----

  idFrom: function (text) {
    const m = /(?:^|[^a-p])([a-p]{32})(?:[^a-p]|$)/.exec(String(text || '').trim())
    return m ? m[1] : null
  },
  installFromStore: async function (text) {
    const id = miniExtensions.idFrom(text)
    if (!id) {
      throw new Error(l('extensionsNotALink'))
    }
    miniExtensions.freshInstalls.add(id)
    try {
      await miniExtensions.webStore.installExtension(id, { session: miniExtensions.ses, extensionsPath: miniExtensions.dir })
    } catch (e) {
      miniExtensions.freshInstalls.delete(id)
      // the store sends nothing back for one it no longer has (taken down, or never there): said plainly
      if (/readableStream|ReadableStream|404|204|not found/i.test(e.message || '')) {
        throw new Error(l('extensionsNotInStore'))
      }
      throw e
    }
    miniExtensions.setState(id, { enabled: true })
    miniExtensions.sources.set(id, { source: 'store', path: miniExtensions.storeFolder(id) })
    miniExtensions.changed()
    return id
  },
  remove: async function (id) {
    const info = miniExtensions.sources.get(id) || {}
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    if (info.source === 'store') {
      await miniExtensions.webStore.uninstallExtension(id, { session: miniExtensions.ses, extensionsPath: miniExtensions.dir }).catch(() => {
        try { extensions.removeExtension(id) } catch (e) {}
      })
    } else {
      try { extensions.removeExtension(id) } catch (e) {}
      if (info.source === 'unpacked') {
        settings.set('unpackedExtensions', (settings.get('unpackedExtensions') || []).filter(p => path.resolve(p) !== path.resolve(info.path)))
      }
    }
    miniExtensions.sources.delete(id)
    miniExtensions.forget(id)
    if (miniExtensions.savedMenus[id]) {
      delete miniExtensions.savedMenus[id]
      miniExtensions.saveMenus()
    }
    miniExtensions.changed()
  },
  setEnabled: async function (id, enabled) {
    miniExtensions.setState(id, { enabled })
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    const info = miniExtensions.sources.get(id)
    if (enabled) {
      if (info && !extensions.getExtension(id)) {
        await miniExtensions.loadInto(miniExtensions.ses, info.path).catch(e => console.warn(e.message))
      }
    } else if (extensions.getExtension(id)) {
      extensions.removeExtension(id)
    }
    miniExtensions.changed()
  },
  reload: async function (id) {
    const info = miniExtensions.sources.get(id)
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    if (!info) return
    if (extensions.getExtension(id)) {
      extensions.removeExtension(id)
    }
    if (miniExtensions.state(id).enabled) {
      await miniExtensions.loadInto(miniExtensions.ses, info.path)
    }
    miniExtensions.changed()
  },
  loadUnpacked: async function (win) {
    const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'], message: l('extensionsChooseFolder') })
    if (result.canceled || !result.filePaths[0]) {
      return null
    }
    const dir = result.filePaths[0]
    if (!miniExtensions.manifestAt(dir)) {
      throw new Error(l('extensionsNoManifest'))
    }
    miniExtensions.freshInstalls.add(miniExtensions.unpackedId(dir))
    const extension = await miniExtensions.loadInto(miniExtensions.ses, dir)
    const paths = settings.get('unpackedExtensions') || []
    if (!paths.some(p => path.resolve(p) === path.resolve(dir))) {
      settings.set('unpackedExtensions', paths.concat(dir))
    }
    miniExtensions.setState(extension.id, { enabled: true })
    miniExtensions.sources.set(extension.id, { source: 'unpacked', path: dir })
    miniExtensions.changed()
    return extension.id
  },
  setSafari: async function (on) {
    settings.set('safariExtensions', on)
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    if (on) {
      for (const dir of miniExtensions.safariFolders()) {
        await miniExtensions.loadOne({ source: 'safari', path: dir })
      }
    } else {
      for (const [id, info] of Array.from(miniExtensions.sources)) {
        if (info.source === 'safari') {
          try { extensions.removeExtension(id) } catch (e) {}
          miniExtensions.sources.delete(id)
        }
      }
    }
    miniExtensions.changed()
  },

  /*
  From another browser: the Chrome Web Store extensions installed in Chrome, Arc, Brave, Edge, Vivaldi
  and Chromium (every profile), not already here; each is asked about, and installed fresh from the store.
  */
  otherBrowsers: [
    ['Google Chrome', 'Google/Chrome'],
    ['Google Chrome Beta', 'Google/Chrome Beta'],
    ['Arc', 'Arc/User Data'],
    ['Brave', 'BraveSoftware/Brave-Browser'],
    ['Microsoft Edge', 'Microsoft Edge'],
    ['Vivaldi', 'Vivaldi'],
    ['Chromium', 'Chromium']
  ],
  findInOtherBrowsers: function () {
    const found = new Map() // id -> { name, browser }
    const support = path.join(os.homedir(), 'Library', 'Application Support')
    for (const [browser, folder] of miniExtensions.otherBrowsers) {
      const root = path.join(support, folder)
      let profiles = []
      try { profiles = fs.readdirSync(root).filter(p => p === 'Default' || /^Profile \d+$/.test(p)) } catch (e) {}
      for (const profile of profiles) {
        const extensionsDir = path.join(root, profile, 'Extensions')
        let ids = []
        try { ids = fs.readdirSync(extensionsDir).filter(id => /^[a-p]{32}$/.test(id)) } catch (e) {}
        for (const id of ids) {
          if (found.has(id)) continue
          let versions = []
          try { versions = fs.readdirSync(path.join(extensionsDir, id)) } catch (e) {}
          const dir = versions.map(v => path.join(extensionsDir, id, v)).find(d => miniExtensions.manifestAt(d))
          const manifest = dir && miniExtensions.manifestAt(dir)
          // only what came from the Chrome Web Store (not the browser's own built-in ones, nor other stores)
          if (!manifest || !/clients2\.google\.com\/service\/update2\/crx/.test(manifest.update_url || '')) continue
          found.set(id, { id, name: miniExtensions.localized(dir, manifest, manifest.name) || id, browser, icon: miniExtensions.iconDataURL(dir, manifest) })
        }
      }
    }
    const here = new Set(miniExtensions.sources.keys())
    return Array.from(found.values()).filter(e => !here.has(e.id))
  },
  bringOver: async function (win) {
    const candidates = miniExtensions.findInOtherBrowsers()
    if (candidates.length === 0) {
      await miniDialog.show(win, { kind: 'puzzle', title: l('extensionsNoneToBring'), buttons: [l('dialogConfirmButton')] })
      return 0
    }
    let added = 0
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i]
      // Stop on its own at the left, then Skip, then Add
      const answer = await miniDialog.show(win, {
        kind: 'puzzle',
        image: c.icon || null,
        title: l('extensionsBringOne').replace('%n', c.name),
        detail: l('extensionsBringOneDetail').replace('%b', c.browser).replace('%i', i + 1).replace('%c', candidates.length),
        buttons: [l('extensionsStop'), l('extensionsSkip'), l('extensionsAdd')],
        defaultId: 2,
        cancelId: 0,
        quietId: 0
      })
      answer.response = [2, 1, 0][answer.response]
      if (answer.response === 2) break
      if (answer.response === 1) continue
      try {
        await miniExtensions.installFromStore(c.id)
        added++
      } catch (e) {
        await miniDialog.show(win, { kind: 'warning', title: l('extensionsCouldNotAdd').replace('%n', c.name), detail: e.message, buttons: [l('dialogConfirmButton')] })
      }
    }
    return added
  },

  // ---- tabs, for the chrome.tabs API (Mini's own tabs, in the browser UI) ----

  // the browser window an extension's new tab goes to: the focused one if it's a browser window, else the one
  // last used. Not just the focused window: an extension's own pop-up has the focus when it opens a tab
  // (Solflare's opens its onboarding), and the tab, asked of the pop-up, never came ("The tab could not be opened")
  windowForTabs: function () {
    const focused = BaseWindow.getFocusedWindow()
    if (focused && windows.getAll().includes(focused)) return focused
    return windows.getCurrent() || windows.getAll()[0] || null
  },
  waitForNewView: async function (before) {
    for (let i = 0; i < 160; i++) {
      const id = Object.keys(viewMap).find(k => !before.has(k))
      if (id && viewMap[id].webContents) {
        return viewMap[id].webContents
      }
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return null
  },
  /*
  One at a time, and once the window's browser UI is there to make it: extensions opening tabs together (two
  wallets each opening its welcome page as Mini starts) each took the other's new tab, or asked a window still
  loading, and one got "The tab could not be opened".
  */
  tabQueue: Promise.resolve(),
  createTab: function (details = {}) {
    const run = miniExtensions.tabQueue.then(async function () {
      const win = miniExtensions.windowForTabs()
      if (!win) throw new Error('The tab could not be opened')
      const ui = getWindowWebContents(win)
      if (ui && ui.isLoading()) await new Promise(resolve => ui.once('did-finish-load', resolve))
      const before = new Set(Object.keys(viewMap))
      sendIPCToWindow(win, 'addTab', { url: details.url || 'about:blank', fromExtension: true })
      const contents = await miniExtensions.waitForNewView(before)
      if (!contents) {
        throw new Error('The tab could not be opened')
      }
      return [contents, win]
    })
    miniExtensions.tabQueue = run.catch(() => {})
    return run
  },

  initialize: async function () {
    const { ElectronChromeExtensions } = require('electron-chrome-extensions')
    miniExtensions.webStore = require('electron-chrome-web-store')
    miniExtensions.dir = path.join(app.getPath('userData'), 'Extensions')
    miniExtensions.ses = session.fromPartition(extensionsPartition)
    miniExtensions.standIns(miniExtensions.ses)

    miniExtensions.api = new ElectronChromeExtensions({
      session: miniExtensions.ses,
      createTab: miniExtensions.createTab,
      // a tab's place, whether it's highlighted, and its group, as Mini has them (main/extensionTabs.js)
      assignTabDetails: (details, contents) => extensionTabs.assignTabDetails(details, contents),
      // an extension asking for a tab to be shown (chrome.tabs.update). Not when Mini itself has just shown
      // one and is telling the library (selectTab, below): the library calls this then too, and acting
      // on that echo sent Mini back to the tab before, then on again, over and over (flickering, and
      // pinning the processor) whenever tabs were changed quickly
      selectTab: function (contents) {
        if (miniExtensions.notifying) {
          return
        }
        const id = getTabIDFromWebContents(contents)
        const win = getWindowFromViewContents(contents) || miniExtensions.windowForTabs()
        if (id && win) sendIPCToWindow(win, 'extensionSelectTab', id)
      },
      removeTab: function (contents) {
        const id = getTabIDFromWebContents(contents)
        const win = getWindowFromViewContents(contents) || miniExtensions.windowForTabs()
        if (id && win) sendIPCToWindow(win, 'extensionCloseTab', id)
      },
      createWindow: async function (details = {}) {
        // a new window's first tab opens in this one: Mini's windows are made by the browser UI
        const urls = [].concat(details.url || [])
        const win = miniExtensions.windowForTabs()
        for (const url of urls) {
          await miniExtensions.createTab({ url })
        }
        return win
      }
    })
    miniExtensions.patches(miniExtensions.ses)
    miniExtensions.openPanelsOnClick()
    miniExtensions.keepMenus()
    miniExtensions.answerWorkers(miniExtensions.ses)
    // the extensions' icons in the tab bar (<browser-action-list>, in the browser UI's own session)
    ElectronChromeExtensions.handleCRXProtocol(session.defaultSession)

    // the store's Add button, asking first
    await miniExtensions.webStore.installChromeWebStore({
      session: miniExtensions.ses,
      extensionsPath: miniExtensions.dir,
      loadExtensions: false,
      autoUpdate: true,
      beforeInstall: async function (details) {
        const win = miniExtensions.windowForTabs()
        const result = await miniDialog.show(win, {
          kind: 'puzzle',
          image: details.icon && !details.icon.isEmpty() ? details.icon.toDataURL() : null,
          title: l('extensionsAddToMini').replace('%n', details.localizedName),
          detail: l('extensionsAddToMiniDetail'),
          buttons: [l('dialogSkipButton'), l('extensionsAdd')],
          defaultId: 1,
          cancelId: 0
        })
        const answer = { response: result.response === 1 ? 0 : 1 }
        if (answer.response === 0) {
          miniExtensions.freshInstalls.add(details.id)
          miniExtensions.setState(details.id, { enabled: true })
          setTimeout(function () {
            miniExtensions.sources.set(details.id, { source: 'store', path: miniExtensions.storeFolder(details.id) })
            miniExtensions.changed()
          }, 1500)
        }
        return { action: answer.response === 0 ? 'allow' : 'deny' }
      }
    }).catch(e => console.warn('Chrome Web Store support:', e.message))

    await miniExtensions.loadAll()
  },
  /*
  An extension's toolbar button, clicked, when it has asked for its side panel to open on a click
  (sidePanel.setPanelBehavior({ openPanelOnActionClick: true }), as Claude does) and has no pop-up: its panel
  shows (or goes, if it's the one showing), and no onClicked, as in Chrome.
  */
  openPanelsOnClick: function () {
    const action = miniExtensions.api && miniExtensions.api.api && miniExtensions.api.api.browserAction
    if (!action || typeof action.activateClick !== 'function') return
    const activateClick = action.activateClick.bind(action)
    action.activateClick = function (details) {
      try {
        const ses = miniExtensions.ses
        const extension = ses && (ses.extensions || ses).getExtension(details.extensionId)
        const options = extension && extensionTabs.panelOptions.get(extension.id)
        const tab = details.tabId >= 0 ? miniExtensions.api.ctx.store.getTabById(details.tabId) : miniExtensions.api.ctx.store.getActiveTabOfCurrentWindow()
        if (options && options.openOnClick && extensionAPI.permitted(extension, 'sidePanel') && !(tab && action.getPopupUrl(extension.id, tab.id))) {
          miniSidePanel.toggle(ses, extension, (tab && getWindowFromViewContents(tab)) || miniExtensions.windowForTabs())
          return
        }
      } catch (e) {
        console.warn('side panel on click', e.message)
      }
      return activateClick(details)
    }
  },
  /*
  The items an extension puts in pages' menus (chrome.contextMenus) are made once, when it's installed
  (runtime.onInstalled), and Chrome keeps them from then on. The library keeps them only while Mini runs:
  kept here (userData/extensionMenus.json), and given back to each extension as it's loaded.
  */
  savedMenus: {},
  keepMenus: function () {
    const file = path.join(app.getPath('userData'), 'extensionMenus.json')
    const menusAPI = miniExtensions.api.api.contextMenus
    const router = miniExtensions.api.ctx.router
    try { miniExtensions.savedMenus = JSON.parse(fs.readFileSync(file, 'utf8')) || {} } catch (e) {}
    let writing = null
    const save = function () {
      clearTimeout(writing)
      writing = setTimeout(function () {
        fs.writeFile(file, JSON.stringify(miniExtensions.savedMenus), () => {})
      }, 300)
    }
    miniExtensions.saveMenus = save
    // after each change an extension makes, its items as they are now
    for (const name of ['contextMenus.create', 'contextMenus.remove', 'contextMenus.removeAll']) {
      const handler = router.handlers.get(name)
      if (!handler) continue
      const original = handler.callback
      handler.callback = function (event, ...args) {
        const result = original(event, ...args)
        const id = event && event.extension && event.extension.id
        if (id) {
          const items = menusAPI.menus.get(id)
          if (items && items.size) {
            miniExtensions.savedMenus[id] = Array.from(items.values())
          } else {
            delete miniExtensions.savedMenus[id]
          }
          save()
        }
        return result
      }
    }
    const extensions = miniExtensions.ses.extensions || miniExtensions.ses
    extensions.on('extension-loaded', function (e, extension) {
      // one just installed from the store, loaded by the store's library: given its tab, then loaded again
      if (miniExtensions.grantActiveTab(extension.path)) {
        setTimeout(function () {
          try { extensions.removeExtension(extension.id) } catch (err) {}
          miniExtensions.loadInto(miniExtensions.ses, extension.path).catch(err => console.warn(err.message)).then(() => miniExtensions.changed())
        }, 0)
      }
      const saved = miniExtensions.savedMenus[extension.id]
      if (saved && !menusAPI.menus.has(extension.id)) {
        menusAPI.menus.set(extension.id, new Map(saved.map(props => [props.id, props])))
      }
    })
  },
  /*
  A tab's page, known to the chrome.tabs API (main/viewManager.js, as each is made and shown). The library takes a
  page it's told of as the one shown and asks for it to be brought up (selectTab): every tab a page opened came
  to the front, a ⌘-click's or a middle click's too, behind as it was asked to open. Its asking is ignored, and
  it's told which page is shown (bringing a new one up tells it again).
  */
  addTab: function (contents, win) {
    if (miniExtensions.api && contents.session === miniExtensions.ses) {
      miniExtensions.notifying = true
      try { miniExtensions.api.addTab(contents, win) } catch (e) {}
      miniExtensions.notifying = false
      const shown = viewMap[windows.getState(win)?.selectedView]?.webContents
      if (shown && shown !== contents && !shown.isDestroyed()) miniExtensions.selectTab(shown)
    }
  },
  selectTab: function (contents) {
    if (miniExtensions.api && contents && contents.session === miniExtensions.ses) {
      miniExtensions.notifying = true
      try { miniExtensions.api.selectTab(contents) } catch (e) {}
      miniExtensions.notifying = false
    }
  },
  notifying: false
}

/*
A signed-out task's pages have them too. A private tab's never: its session is kept in memory only, and
Electron won't load extensions into one (it would have to be kept on disk, which private tabs aren't).
*/
// launchWebAuthFlow from an extension's own page (a worker's comes to it: answerWorkers)
function extensionOfFrame (e) {
  const m = /^chrome-extension:\/\/([a-p]{32})\//.exec((e.senderFrame && e.senderFrame.url) || '')
  return m && m[1]
}
ipc.handle('miniIdentityAuthFlow', function (e, url, interactive) {
  const id = extensionOfFrame(e)
  if (!id) return { error: 'Only an extension can ask for this' }
  return miniExtensions.answerPlainly(miniExtensions.authFlow(e.sender.session, id, url, interactive))
})

app.on('session-created', function (ses) {
  miniExtensions.ready.then(async function () {
    // the shared session is made during start-up itself, before it's known: told apart once it is
    if (ses === miniExtensions.ses || ses === session.defaultSession || !ses.isPersistent()) {
      return
    }
    miniExtensions.standIns(ses)
    for (const [id, info] of miniExtensions.sources) {
      if (miniExtensions.state(id).enabled) {
        await miniExtensions.loadInto(ses, info.path).catch(e => console.warn('extension not loaded in a signed-out task', id, e.message))
      }
    }
  })
})

/*
The extensions' own items in a page's menu (chrome.contextMenus: Google Translate's "Translate", a password
manager's fill), as Chrome puts them in its: the page's menu asks for them (js/webviewMenu.js) for the place
pressed, and a pick runs the extension's own click.
*/
const extensionMenus = {
  params: new WeakMap(), // a page's webContents -> its last context-menu params
  items: new Map() // key -> Electron MenuItem, for the menu showing now
}
app.on('web-contents-created', function (e, contents) {
  contents.on('context-menu', function (e, params) {
    extensionMenus.params.set(contents, params)
  })
})
function serializeExtensionMenu (items) {
  return items.filter(item => item.visible !== false).map(function (item) {
    if (item.type === 'separator') return { type: 'separator' }
    const key = String(extensionMenus.items.size + 1)
    extensionMenus.items.set(key, item)
    const out = { key, label: item.label, enabled: item.enabled !== false }
    if (item.type === 'checkbox' || item.type === 'radio') {
      out.type = item.type
      out.checked = !!item.checked
    }
    if (item.submenu && item.submenu.items.length) {
      out.submenu = serializeExtensionMenu(item.submenu.items)
    }
    return out
  })
}
ipc.handle('miniExtensionsMenu', async function (e, tabId) {
  if (!windows.windowFromContents(e.sender)) return []
  await miniExtensions.ready
  const view = getView(tabId)
  const contents = view && view.webContents
  const params = contents && extensionMenus.params.get(contents)
  if (!params || !miniExtensions.api || contents.session !== miniExtensions.ses) return []
  extensionMenus.items.clear()
  try {
    return serializeExtensionMenu(miniExtensions.api.getContextMenuItems(contents, params))
  } catch (err) {
    console.warn('extension menu items:', err.message)
    return []
  }
})
ipc.on('miniExtensionsMenuPick', function (e, key) {
  const item = extensionMenus.items.get(String(key))
  if (item && windows.windowFromContents(e.sender) && typeof item.click === 'function') {
    try { item.click() } catch (err) { console.warn('extension menu item:', err.message) }
  }
})

// the tab bar's extensions button asks for these (js/navbar/extensionActions.js): only a window's browser UI
ipc.handle('miniExtensionsBar', async function (e, op) {
  const win = windows.windowFromContents(e.sender)?.win
  if (!win) {
    throw new Error('not allowed')
  }
  await miniExtensions.ready
  if (op === 'list') return miniExtensions.list()
  if (op === 'loadUnpacked') return miniExtensions.loadUnpacked(win)
  throw new Error('unknown: ' + op)
})

// Settings > Extensions asks for these (pages/settings/extensionsSettings.js, through its page's preload)
ipc.handle('miniExtensions', async function (e, op, arg) {
  if (!e.sender.getURL().startsWith('mini://app/pages/settings/')) {
    throw new Error('not allowed')
  }
  await miniExtensions.ready
  const win = getWindowFromViewContents(e.sender) || miniExtensions.windowForTabs()
  switch (op) {
    case 'list': return miniExtensions.list()
    case 'install': return miniExtensions.installFromStore(arg)
    case 'bringOver': return miniExtensions.bringOver(win)
    case 'loadUnpacked': return miniExtensions.loadUnpacked(win)
    case 'setEnabled': return miniExtensions.setEnabled(arg.id, arg.enabled)
    case 'reload': return miniExtensions.reload(arg)
    case 'remove': return miniExtensions.remove(arg)
    case 'setSafari': return miniExtensions.setSafari(arg === true)
    case 'safariOn': return settings.get('safariExtensions') === true
  }
  throw new Error('unknown: ' + op)
})

miniExtensions.ready = app.whenReady().then(() => miniExtensions.initialize()).catch(function (e) {
  console.warn('extensions could not start:', e)
})
