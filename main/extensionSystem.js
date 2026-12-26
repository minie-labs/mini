/*
The rest of Chrome's extension APIs that Electron and electron-chrome-extensions haven't (main/extensionAPI.js):

- system.cpu, system.memory, system.storage, system.display, power: from the Mac itself.
- tts (speech, in a page of Mini's own, with Chromium's voices and the extensions' own: ttsEngine).
- fontSettings, proxy (Mini's sessions' proxy, given back to Mini's own setting when cleared), privacy (WebRTC's
  address handling, Do Not Track and referrers applied; the rest kept), contentSettings (camera, microphone,
  location and notifications are Mini's own site permissions; the rest kept).
- browsingData: sites' data, never extensions' (they share the sites' session: main/siteData.js), and history.
- gcm and instanceID: Chrome's push messaging is Google's own: it says so; an instance's id is kept.
- management: the extensions, to list, turn on and off, and remove (asking first, as Chrome does).
- declarativeContent: rules showing an extension's button on the pages they match.
- favicon: an extension's chrome-extension://<id>/_favicon/ address, the site's icon.
- omnibox: an extension's keyword in Mini's address field (js/searchbar/extensionOmnibox.js).
- userScripts: user script managers' scripts, run in pages as they load (js/preload/extensionUserScripts.js).

Settings an extension changes are its own until it clears them (or is removed), as in Chrome: the latest
extension to set one controls it.
*/
const extensionSystem = {
  file: () => path.join(app.getPath('userData'), 'extensionSettings.json'),
  data: null, // { settings: { 'privacy.network.webRTCIPHandlingPolicy': { value, by } }, content: {...}, fonts: {...}, instanceIds: {...}, userScripts: {...}, worlds: {...} }
  load: function () {
    if (!extensionSystem.data) {
      try {
        extensionSystem.data = JSON.parse(fs.readFileSync(extensionSystem.file(), 'utf8'))
      } catch (e) {
        extensionSystem.data = {}
      }
      for (const key of ['settings', 'content', 'fonts', 'instanceIds', 'userScripts', 'worlds']) {
        if (!extensionSystem.data[key] || typeof extensionSystem.data[key] !== 'object') extensionSystem.data[key] = {}
      }
    }
    return extensionSystem.data
  },
  save: function () {
    clearTimeout(extensionSystem.saveTimer)
    extensionSystem.saveTimer = setTimeout(function () {
      fs.promises.writeFile(extensionSystem.file(), JSON.stringify(extensionSystem.data)).catch(() => {})
    }, 300)
  },

  // ---- Chrome's settings (types.ChromeSetting): privacy.*, proxy.settings, fontSettings' sizes ----

  defaults: {
    'privacy.network.networkPredictionEnabled': true,
    'privacy.network.webRTCIPHandlingPolicy': 'default',
    'privacy.services.alternateErrorPagesEnabled': false,
    'privacy.services.autofillEnabled': false,
    'privacy.services.autofillAddressEnabled': false,
    'privacy.services.autofillCreditCardEnabled': false,
    'privacy.services.passwordSavingEnabled': true,
    'privacy.services.safeBrowsingEnabled': false,
    'privacy.services.safeBrowsingExtendedReportingEnabled': false,
    'privacy.services.searchSuggestEnabled': true,
    'privacy.services.spellingServiceEnabled': false,
    'privacy.services.translationServiceEnabled': true,
    'privacy.websites.thirdPartyCookiesAllowed': true,
    'privacy.websites.hyperlinkAuditingEnabled': true,
    'privacy.websites.referrersEnabled': true,
    'privacy.websites.doNotTrackEnabled': false,
    'privacy.websites.protectedContentEnabled': true,
    'privacy.websites.topicsEnabled': false,
    'privacy.websites.fledgeEnabled': false,
    'privacy.websites.adMeasurementEnabled': false,
    'privacy.websites.relatedWebsiteSetsEnabled': false,
    'proxy.settings': { mode: 'system' }
  },
  settingPermission: function (key) {
    return key.startsWith('proxy.') ? 'proxy' : 'privacy'
  },
  getSetting: function (ctx, key) {
    if (!(key in extensionSystem.defaults)) throw new Error('Unknown setting: ' + key)
    const set = extensionSystem.load().settings[key]
    if (set) {
      return { value: set.value, levelOfControl: set.by === ctx.id ? 'controlled_by_this_extension' : 'controlled_by_other_extensions' }
    }
    let value = extensionSystem.defaults[key]
    if (key === 'proxy.settings') value = extensionSystem.miniProxyAsChrome()
    return { value, levelOfControl: 'controllable_by_this_extension' }
  },
  setSetting: function (ctx, key, details = {}) {
    if (!(key in extensionSystem.defaults)) throw new Error('Unknown setting: ' + key)
    if (details.scope && details.scope !== 'regular') throw new Error('Only the regular scope is available')
    extensionSystem.load().settings[key] = { value: details.value, by: ctx.id }
    extensionSystem.save()
    extensionSystem.apply(key)
    extensionAPI.emitAll(key.replace(/^/, '') + '.onChange', [{ value: details.value, levelOfControl: 'controlled_by_other_extensions' }], extensionSystem.settingPermission(key))
  },
  clearSetting: function (ctx, key) {
    const settings = extensionSystem.load().settings
    if (settings[key] && settings[key].by === ctx.id) {
      delete settings[key]
      extensionSystem.save()
      extensionSystem.apply(key)
      extensionAPI.emitAll(key + '.onChange', [extensionSystem.getSetting(ctx, key)], extensionSystem.settingPermission(key))
    }
  },
  // what a setting does, once set or cleared
  apply: function (key) {
    const value = (extensionSystem.load().settings[key] || {}).value
    if (key === 'privacy.network.webRTCIPHandlingPolicy') {
      const policy = typeof value === 'string' ? value : 'default'
      for (const contents of webContents.getAllWebContents()) {
        try {
          if (!contents.isDestroyed()) contents.setWebRTCIPHandlingPolicy(policy)
        } catch (e) {}
      }
    }
    if (key === 'proxy.settings') extensionSystem.applyProxy()
  },
  // the request headers Do Not Track and referrers ask for (main/UASwitcher.js's onBeforeSendHeaders asks here)
  requestHeaders: function (headers) {
    const settings = (extensionSystem.data || extensionSystem.load()).settings
    if (settings['privacy.websites.doNotTrackEnabled'] && settings['privacy.websites.doNotTrackEnabled'].value === true) headers.DNT = '1'
    if (settings['privacy.websites.referrersEnabled'] && settings['privacy.websites.referrersEnabled'].value === false) {
      delete headers.Referer
      delete headers.referer
    }
    return headers
  },

  // ---- proxy ----

  // Mini's own proxy setting (js/util/proxy.js applies it), as Electron's config
  miniProxy: function () {
    const proxy = settings.get('proxy') || {}
    if (proxy.type === 1) return { proxyRules: proxy.proxyRules, proxyBypassRules: proxy.proxyBypassRules }
    if (proxy.type === 2) return { pacScript: proxy.pacScript }
    return {}
  },
  miniProxyAsChrome: function () {
    const proxy = settings.get('proxy') || {}
    if (proxy.type === 1) return { mode: 'fixed_servers', rules: { singleProxy: extensionSystem.parseServer(proxy.proxyRules) || undefined, bypassList: String(proxy.proxyBypassRules || '').split(/[,;]/).map(s => s.trim()).filter(Boolean) } }
    if (proxy.type === 2) return { mode: 'pac_script', pacScript: { url: proxy.pacScript } }
    return { mode: 'system' }
  },
  parseServer: function (text) {
    const m = /^(?:(https?|socks[45]?|quic):\/\/)?([^:/\s]+)(?::(\d+))?/.exec(String(text || '').trim())
    return m ? { scheme: m[1] || 'http', host: m[2], port: m[3] ? Number(m[3]) : undefined } : null
  },
  serverText: function (server) {
    if (!server || !server.host) return ''
    const scheme = server.scheme && server.scheme !== 'http' ? server.scheme + '://' : ''
    return scheme + server.host + (server.port ? ':' + server.port : '')
  },
  // Chrome's proxy config, as Electron's
  proxyConfig: function (value) {
    if (!value || typeof value !== 'object') return extensionSystem.miniProxy()
    switch (value.mode) {
      case 'direct': return { mode: 'direct' }
      case 'auto_detect': return { mode: 'auto_detect' }
      case 'system': return { mode: 'system' }
      case 'pac_script': {
        const pac = value.pacScript || {}
        if (pac.url) return { mode: 'pac_script', pacScript: pac.url }
        if (pac.data) return { mode: 'pac_script', pacScript: 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(String(pac.data)).toString('base64') }
        return {}
      }
      case 'fixed_servers': {
        const rules = value.rules || {}
        let proxyRules = ''
        if (rules.singleProxy) {
          proxyRules = extensionSystem.serverText(rules.singleProxy)
        } else {
          proxyRules = [['http', rules.proxyForHttp], ['https', rules.proxyForHttps], ['ftp', rules.proxyForFtp]]
            .filter(([, s]) => s).map(([k, s]) => k + '=' + extensionSystem.serverText(s))
            .concat(rules.fallbackProxy ? [extensionSystem.serverText(rules.fallbackProxy)] : []).join(';')
        }
        return { mode: 'fixed_servers', proxyRules, proxyBypassRules: [].concat(rules.bypassList || []).join(',') }
      }
    }
    return {}
  },
  applyProxy: function () {
    const set = extensionSystem.load().settings['proxy.settings']
    const config = set ? extensionSystem.proxyConfig(set.value) : extensionSystem.miniProxy()
    for (const ses of extensionAPI.sessions().concat(session.defaultSession)) {
      ses.setProxy(config).catch(() => {})
    }
  },

  // ---- contentSettings ----

  contentTypes: ['automaticDownloads', 'autoVerify', 'camera', 'clipboard', 'cookies', 'images', 'javascript', 'location', 'microphone', 'mouselock', 'notifications', 'plugins', 'popups', 'unsandboxedPlugins'],
  // Mini's own site permissions, by Chrome's name for them
  miniKinds: { camera: 'camera', microphone: 'microphone', location: 'location', notifications: 'notifications' },
  hostOfPattern: function (pattern) {
    const m = /^(?:\*|https?|file):\/\/(?:\*\.)?([^/:]+)/.exec(String(pattern || ''))
    return m && m[1] !== '*' ? m[1] : null
  },
  patternMatches: function (pattern, url) {
    if (pattern === '<all_urls>') return true
    const m = /^(\*|https?|file|ftp):\/\/(\*|(?:\*\.)?[^/:]+)(?::(\*|\d+))?(\/.*)?$/.exec(String(pattern || ''))
    let u
    try {
      u = new URL(url)
    } catch (e) {
      return false
    }
    if (!m) return false
    const [, scheme, host, port, pathPart] = m
    if (scheme !== '*' && scheme + ':' !== u.protocol) return false
    if (scheme === '*' && !/^https?:$/.test(u.protocol)) return false
    if (host !== '*') {
      if (host.startsWith('*.')) {
        const base = host.slice(2)
        if (u.hostname !== base && !u.hostname.endsWith('.' + base)) return false
      } else if (u.hostname !== host) return false
    }
    if (port && port !== '*' && String(u.port || (u.protocol === 'https:' ? 443 : 80)) !== port) return false
    if (pathPart && pathPart !== '/*') {
      const re = new RegExp('^' + pathPart.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$')
      if (!re.test(u.pathname + u.search)) return false
    }
    return true
  },

  // ---- tts ----

  ttsPage: null,
  ttsQueue: new Map(), // utterance id -> { onEvent (a function here), extensionId }
  lastUtterance: 0,
  engineVoices: new Map(), // extension id -> [voices]
  speaking: null, // { id, engine: extension id or null }
  ttsReady: function () {
    if (extensionSystem.ttsPage && !extensionSystem.ttsPage.webContents.isDestroyed()) return extensionSystem.ttsPage.ready
    const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, javascript: true } })
    extensionSystem.ttsPage = view
    // what the page says as it speaks, as console messages
    view.webContents.on('console-message', function (e) {
      const text = (e && e.message) || ''
      if (!text.startsWith('mini-tts ')) return
      try {
        const event = JSON.parse(text.slice(9))
        const entry = extensionSystem.ttsQueue.get(event.id)
        if (!entry) return
        entry.onEvent({ type: event.type, charIndex: event.charIndex, length: event.length, errorMessage: event.errorMessage })
        if (['end', 'interrupted', 'cancelled', 'error'].includes(event.type)) {
          extensionSystem.ttsQueue.delete(event.id)
          if (extensionSystem.speaking && extensionSystem.speaking.id === event.id) extensionSystem.speaking = null
        }
      } catch (err) {}
    })
    view.ready = view.webContents.loadURL('data:text/html,<meta charset=utf-8><title>tts</title>').then(() => view.webContents.executeJavaScript(`
      window.say = function (id, text, o) {
        const u = new SpeechSynthesisUtterance(text)
        const voices = speechSynthesis.getVoices()
        if (o.voiceName) u.voice = voices.find(v => v.name === o.voiceName) || null
        if (o.lang && !u.voice) u.lang = o.lang
        if (o.rate) u.rate = o.rate
        if (o.pitch) u.pitch = o.pitch
        if (o.volume !== undefined) u.volume = o.volume
        const tell = (type, extra) => console.log('mini-tts ' + JSON.stringify(Object.assign({ id, type }, extra || {})))
        u.onstart = () => tell('start', { charIndex: 0 })
        u.onend = () => tell('end', { charIndex: text.length })
        u.onerror = e => tell(e.error === 'interrupted' || e.error === 'canceled' ? 'interrupted' : 'error', { errorMessage: e.error })
        u.onboundary = e => tell(e.name === 'sentence' ? 'sentence' : 'word', { charIndex: e.charIndex, length: e.charLength })
        u.onpause = () => tell('pause')
        u.onresume = () => tell('resume')
        speechSynthesis.speak(u)
      }
      window.voices = () => new Promise(resolve => {
        const now = speechSynthesis.getVoices()
        if (now.length) return resolve(now.map(v => ({ voiceName: v.name, lang: v.lang, remote: !v.localService })))
        speechSynthesis.onvoiceschanged = () => resolve(speechSynthesis.getVoices().map(v => ({ voiceName: v.name, lang: v.lang, remote: !v.localService })))
        setTimeout(() => resolve([]), 1500)
      })
      true
    `)).catch(() => {})
    return view.ready
  },
  stopEngine: function () {
    const speaking = extensionSystem.speaking
    if (speaking && speaking.engine) extensionAPI.emit(speaking.engine, 'ttsEngine.onStop', [])
  },

  // ---- favicon ----

  favicon: function (details, callback) {
    const m = /^chrome-extension:\/\/([a-p]{32})\/_favicon\/?\?(.*)$/.exec(details.url)
    const extension = m && extensionAPI.loaded().get(m[1])
    if (!m || !extension || !extensionAPI.permitted(extension, 'favicon')) {
      callback({ cancel: true })
      return
    }
    const params = new URLSearchParams(m[2])
    let page
    try {
      page = new URL(params.get('pageUrl') || params.get('page_url'))
    } catch (e) {
      callback({ cancel: true })
      return
    }
    if (!/^https?:$/.test(page.protocol)) {
      callback({ cancel: true })
      return
    }
    // the icon the site's tabs have shown (js/util/faviconCache.js), else its own favicon.ico
    const win = miniExtensions.windowForTabs()
    extensionTabs.request(win, 'favicon', { host: page.hostname }).then(function (found) {
      callback({ redirectURL: (found && found.url) || (page.origin + '/favicon.ico') })
    }, function () {
      callback({ redirectURL: page.origin + '/favicon.ico' })
    })
  },

  // ---- declarativeContent ----

  rules: new Map(), // extension id -> [rules]
  urlFilterMatches: function (filter, url) {
    let u
    try {
      u = new URL(url)
    } catch (e) {
      return false
    }
    const host = u.hostname
    const pathName = u.pathname
    const query = u.search.replace(/^\?/, '')
    const full = u.href
    const checks = {
      hostContains: v => ('.' + host).includes(v),
      hostEquals: v => host === v,
      hostPrefix: v => host.startsWith(v),
      hostSuffix: v => host.endsWith(v),
      pathContains: v => pathName.includes(v),
      pathEquals: v => pathName === v,
      pathPrefix: v => pathName.startsWith(v),
      pathSuffix: v => pathName.endsWith(v),
      queryContains: v => query.includes(v),
      queryEquals: v => query === v,
      queryPrefix: v => query.startsWith(v),
      querySuffix: v => query.endsWith(v),
      urlContains: v => full.includes(v),
      urlEquals: v => full === v,
      urlPrefix: v => full.startsWith(v),
      urlSuffix: v => full.endsWith(v),
      urlMatches: v => { try { return new RegExp(v).test(full) } catch (e) { return false } },
      originAndPathMatches: v => { try { return new RegExp(v).test(u.origin + pathName) } catch (e) { return false } },
      schemes: v => [].concat(v).includes(u.protocol.replace(':', '')),
      ports: v => [].concat(v).some(p => Array.isArray(p) ? (Number(u.port || 0) >= p[0] && Number(u.port || 0) <= p[1]) : Number(u.port || (u.protocol === 'https:' ? 443 : 80)) === p)
    }
    return Object.keys(filter || {}).every(k => !checks[k] || checks[k](filter[k]))
  },
  // the rules of every extension that has them, against a tab's page as it loads
  evaluateRules: async function (contents) {
    if (!extensionSystem.rules.size || contents.isDestroyed() || !getTabIDFromWebContents(contents)) return
    const url = contents.getURL()
    for (const [id, rules] of extensionSystem.rules) {
      let show = false
      for (const rule of rules) {
        let matched = false
        for (const condition of rule.conditions || []) {
          if (condition.pageUrl && !extensionSystem.urlFilterMatches(condition.pageUrl, url)) continue
          if (Array.isArray(condition.css) && condition.css.length) {
            const found = await contents.executeJavaScript('(' + JSON.stringify(condition.css) + ').every(s => { try { return !!document.querySelector(s) } catch (e) { return false } })', false).catch(() => false)
            if (!found) continue
          }
          matched = true
          break
        }
        if (matched && (rule.actions || []).some(a => a.instanceType === 'declarativeContent.ShowAction' || a.instanceType === 'declarativeContent.ShowPageAction')) show = true
      }
      extensionSystem.setActionEnabled(id, contents.id, show)
    }
  },
  setActionEnabled: function (id, tabId, enabled) {
    try {
      const action = miniExtensions.api.api.browserAction
      const state = action.getAction(id)
      const tab = state.tabs[tabId] || (state.tabs[tabId] = {})
      if (tab.enabled === enabled) return
      tab.enabled = enabled
      action.onUpdate()
    } catch (e) {}
  },

  // ---- omnibox ----

  // the extensions with a keyword (the address field asks, as it starts: js/searchbar/extensionOmnibox.js)
  keywords: function () {
    const found = []
    for (const [id, extension] of extensionAPI.loaded()) {
      const manifest = extension.manifest || {}
      if (manifest.omnibox && manifest.omnibox.keyword) {
        found.push({ id, keyword: String(manifest.omnibox.keyword).toLowerCase(), name: miniExtensions.localized(extension.path, manifest, manifest.name) || extension.name, icon: miniExtensions.iconDataURL(extension.path, manifest) || null })
      }
    }
    return found
  },
  defaultSuggestions: new Map(), // extension id -> description

  // ---- userScripts ----

  userScriptsFor: function (url, isTop) {
    const out = []
    const scripts = extensionSystem.load().userScripts
    for (const id of Object.keys(scripts)) {
      const extension = extensionAPI.loaded().get(id)
      if (!extension || !extensionAPI.permitted(extension, 'userScripts')) continue
      for (const script of scripts[id]) {
        if (!isTop && !script.allFrames) continue
        const included = (script.matches || []).some(p => extensionSystem.patternMatches(p, url)) ||
          (script.includeGlobs || []).some(g => extensionSystem.globMatches(g, url))
        if (!included) continue
        if ((script.excludeMatches || []).some(p => extensionSystem.patternMatches(p, url))) continue
        if ((script.excludeGlobs || []).some(g => extensionSystem.globMatches(g, url))) continue
        out.push({
          extensionId: id,
          id: script.id,
          runAt: script.runAt || 'document_idle',
          world: script.world || 'USER_SCRIPT',
          worldId: script.worldId || '',
          code: extensionSystem.sourcesOf(extension, script.js),
          worldConfig: extensionSystem.worldConfig(id, script.worldId || '')
        })
      }
    }
    return out
  },
  globMatches: function (glob, url) {
    const re = new RegExp('^' + String(glob).split('*').map(p => p.split('?').map(s => s.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('.')).join('.*') + '$')
    return re.test(url)
  },
  sourcesOf: function (extension, js) {
    return [].concat(js || []).map(function (source) {
      if (source && typeof source.code === 'string') return source.code
      if (source && typeof source.file === 'string') {
        const file = path.join(extension.path, source.file.replace(/^\//, ''))
        if (!file.startsWith(extension.path)) return ''
        try {
          return fs.readFileSync(file, 'utf8')
        } catch (e) {
          return ''
        }
      }
      return ''
    }).join('\n;\n')
  },
  worldConfig: function (id, worldId) {
    const worlds = extensionSystem.load().worlds[id] || {}
    return Object.assign({ csp: "script-src 'self' 'unsafe-eval' 'unsafe-inline'", messaging: false }, worlds[''] || {}, worlds[worldId] || {})
  }
}

// ---- system.* and power ----

extensionAPI.define('system.cpu', 'system.cpu', {
  getInfo: function () {
    const cpus = os.cpus()
    return {
      numOfProcessors: cpus.length,
      archName: process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x86_64' : process.arch,
      modelName: (cpus[0] && cpus[0].model) || '',
      features: [],
      processors: cpus.map(c => ({ usage: { user: c.times.user, kernel: c.times.sys, idle: c.times.idle, total: c.times.user + c.times.sys + c.times.idle + c.times.nice + c.times.irq } })),
      temperatures: []
    }
  }
})
extensionAPI.define('system.memory', 'system.memory', {
  getInfo: function () {
    return { capacity: os.totalmem(), availableCapacity: os.freemem() }
  }
})
extensionAPI.define('system.storage', 'system.storage', {
  getInfo: async function () {
    const stats = await fs.promises.statfs(os.homedir()).catch(() => null)
    return [{ id: 'mini-home', name: 'Macintosh HD', type: 'fixed', capacity: stats ? stats.blocks * stats.bsize : 0 }]
  },
  getAvailableCapacity: async function (ctx, id) {
    const stats = await fs.promises.statfs(os.homedir()).catch(() => null)
    return { id, availableCapacity: stats ? stats.bavail * stats.bsize : 0 }
  },
  ejectDevice: function () {
    return 'no_such_device'
  }
})
extensionAPI.define('system.display', 'system.display', {
  getInfo: function () {
    const { screen } = electron
    const primary = screen.getPrimaryDisplay()
    return screen.getAllDisplays().map((d, i) => ({
      id: String(d.id),
      name: d.label || ('Display ' + (i + 1)),
      isPrimary: d.id === primary.id,
      isInternal: !!d.internal,
      isEnabled: true,
      isUnified: false,
      mirroringSourceId: '',
      mirroringDestinationIds: [],
      dpiX: 96 * d.scaleFactor,
      dpiY: 96 * d.scaleFactor,
      rotation: d.rotation || 0,
      bounds: { left: d.bounds.x, top: d.bounds.y, width: d.bounds.width, height: d.bounds.height },
      workArea: { left: d.workArea.x, top: d.workArea.y, width: d.workArea.width, height: d.workArea.height },
      overscan: { left: 0, top: 0, right: 0, bottom: 0 },
      displayZoomFactor: 1,
      availableDisplayZoomFactors: [1],
      hasTouchSupport: d.touchSupport === 'available',
      hasAccelerometerSupport: false,
      modes: [],
      edid: { manufacturerId: '', productId: '', yearOfManufacture: 0 },
      activeState: 'active'
    }))
  },
  getDisplayLayout: function () {
    return []
  }
})

const extensionPower = { blockers: new Map() } // extension id -> powerSaveBlocker id
extensionAPI.define('power', 'power', {
  requestKeepAwake: function (ctx, level) {
    const { powerSaveBlocker } = electron
    const before = extensionPower.blockers.get(ctx.id)
    if (before !== undefined) powerSaveBlocker.stop(before)
    extensionPower.blockers.set(ctx.id, powerSaveBlocker.start(level === 'display' ? 'prevent-display-sleep' : 'prevent-app-suspension'))
  },
  releaseKeepAwake: function (ctx) {
    const before = extensionPower.blockers.get(ctx.id)
    if (before !== undefined) electron.powerSaveBlocker.stop(before)
    extensionPower.blockers.delete(ctx.id)
  },
  reportActivity: function () {}
})

// ---- tts and ttsEngine ----

extensionAPI.define('tts', 'tts', {
  speak: async function (ctx, utterance, options = {}, onEventCallback) {
    const text = String(utterance || '')
    if (text.length > 32768) throw new Error('Utterance too long')
    if (!options.enqueue) {
      extensionSystem.stopEngine()
      await extensionSystem.ttsReady()
      await extensionSystem.ttsPage.webContents.executeJavaScript('speechSynthesis.cancel(); true').catch(() => {})
    }
    const id = ++extensionSystem.lastUtterance
    const onEvent = onEventCallback && onEventCallback.__miniLocal
      ? (event) => extensionAPI.emit(ctx.id, 'tts.miniUtteranceEvent', [onEventCallback.__miniLocal, event])
      : () => {}
    extensionSystem.ttsQueue.set(id, { onEvent, extensionId: ctx.id })
    // a voice of an extension's (ttsEngine): it speaks
    for (const [engine, voices] of extensionSystem.engineVoices) {
      if (voices.some(v => v.voiceName === options.voiceName || (!options.voiceName && options.extensionId === engine))) {
        extensionSystem.speaking = { id, engine }
        const send = extensionAPI.callback(function (event) {
          const entry = extensionSystem.ttsQueue.get(id)
          if (!entry || !event) return
          entry.onEvent(event)
          if (['end', 'interrupted', 'cancelled', 'error'].includes(event.type)) extensionSystem.ttsQueue.delete(id)
        }, { owner: engine })
        extensionAPI.ask(engine, 'ttsEngine.onSpeak', () => [text, { voiceName: options.voiceName, lang: options.lang, rate: options.rate || 1, pitch: options.pitch || 1, volume: options.volume === undefined ? 1 : options.volume }, send], 1).catch(() => {})
        return
      }
    }
    await extensionSystem.ttsReady()
    extensionSystem.speaking = { id, engine: null }
    await extensionSystem.ttsPage.webContents.executeJavaScript('say(' + id + ',' + JSON.stringify(text) + ',' + JSON.stringify({ voiceName: options.voiceName, lang: options.lang, rate: options.rate, pitch: options.pitch, volume: options.volume }) + '); true')
  },
  stop: async function () {
    extensionSystem.stopEngine()
    if (extensionSystem.ttsPage) await extensionSystem.ttsPage.webContents.executeJavaScript('speechSynthesis.cancel(); true').catch(() => {})
  },
  pause: async function () {
    if (extensionSystem.speaking && extensionSystem.speaking.engine) extensionAPI.emit(extensionSystem.speaking.engine, 'ttsEngine.onPause', [])
    if (extensionSystem.ttsPage) await extensionSystem.ttsPage.webContents.executeJavaScript('speechSynthesis.pause(); true').catch(() => {})
  },
  resume: async function () {
    if (extensionSystem.speaking && extensionSystem.speaking.engine) extensionAPI.emit(extensionSystem.speaking.engine, 'ttsEngine.onResume', [])
    if (extensionSystem.ttsPage) await extensionSystem.ttsPage.webContents.executeJavaScript('speechSynthesis.resume(); true').catch(() => {})
  },
  isSpeaking: function () {
    return !!extensionSystem.speaking
  },
  getVoices: async function () {
    await extensionSystem.ttsReady()
    const own = (await extensionSystem.ttsPage.webContents.executeJavaScript('voices()').catch(() => [])) || []
    const engines = []
    for (const [engine, voices] of extensionSystem.engineVoices) {
      for (const v of voices) engines.push(Object.assign({}, v, { extensionId: engine, remote: false }))
    }
    return own.concat(engines)
  }
})
extensionAPI.define('ttsEngine', 'ttsEngine', {
  updateVoices: function (ctx, voices) {
    extensionSystem.engineVoices.set(ctx.id, [].concat(voices || []).filter(v => v && v.voiceName))
    extensionAPI.emitAll('tts.onVoicesChanged', [], 'tts')
  },
  sendTtsEvent: function () {},
  sendTtsAudio: function () {},
  updateLanguage: function () {}
})

// ---- fontSettings ----

const extensionFonts = {
  sizes: { defaultFontSize: 16, defaultFixedFontSize: 13, minimumFontSize: 0 },
  list: null
}
extensionAPI.define('fontSettings', 'fontSettings', {
  getFont: function (ctx, details = {}) {
    const key = (details.script || 'Zyyy') + '/' + (details.genericFamily || 'standard')
    const set = extensionSystem.load().fonts[key]
    return { fontId: set ? set.fontId : '', levelOfControl: set ? (set.by === ctx.id ? 'controlled_by_this_extension' : 'controlled_by_other_extensions') : 'controllable_by_this_extension' }
  },
  setFont: function (ctx, details = {}) {
    const key = (details.script || 'Zyyy') + '/' + (details.genericFamily || 'standard')
    extensionSystem.load().fonts[key] = { fontId: String(details.fontId || ''), by: ctx.id }
    extensionSystem.save()
    extensionAPI.emitAll('fontSettings.onFontChanged', [{ fontId: String(details.fontId || ''), script: details.script, genericFamily: details.genericFamily || 'standard', levelOfControl: 'controlled_by_other_extensions' }], 'fontSettings')
  },
  clearFont: function (ctx, details = {}) {
    const key = (details.script || 'Zyyy') + '/' + (details.genericFamily || 'standard')
    const fonts = extensionSystem.load().fonts
    if (fonts[key] && fonts[key].by === ctx.id) delete fonts[key]
    extensionSystem.save()
  },
  getFontList: async function () {
    if (!extensionFonts.list) {
      const names = new Set()
      for (const dir of ['/System/Library/Fonts', '/Library/Fonts', path.join(os.homedir(), 'Library/Fonts')]) {
        try {
          for (const name of await fs.promises.readdir(dir)) {
            const m = /^(.+?)(?:[-_ ](?:Regular|Bold|Italic|Light|Medium|Semibold|Black|Thin|Heavy|Oblique|Condensed|VF|Variable).*)?\.(ttf|otf|ttc|dfont)$/i.exec(name)
            if (m) names.add(m[1].replace(/([a-z])([A-Z])/g, '$1 $2'))
          }
        } catch (e) {}
      }
      extensionFonts.list = Array.from(names).sort().map(n => ({ fontId: n, displayName: n }))
    }
    return extensionFonts.list
  },
  getDefaultFontSize: (ctx) => extensionFonts.get(ctx, 'defaultFontSize'),
  setDefaultFontSize: (ctx, details) => extensionFonts.set(ctx, 'defaultFontSize', details),
  clearDefaultFontSize: (ctx) => extensionFonts.clear(ctx, 'defaultFontSize'),
  getDefaultFixedFontSize: (ctx) => extensionFonts.get(ctx, 'defaultFixedFontSize'),
  setDefaultFixedFontSize: (ctx, details) => extensionFonts.set(ctx, 'defaultFixedFontSize', details),
  clearDefaultFixedFontSize: (ctx) => extensionFonts.clear(ctx, 'defaultFixedFontSize'),
  getMinimumFontSize: (ctx) => extensionFonts.get(ctx, 'minimumFontSize'),
  setMinimumFontSize: (ctx, details) => extensionFonts.set(ctx, 'minimumFontSize', details),
  clearMinimumFontSize: (ctx) => extensionFonts.clear(ctx, 'minimumFontSize')
})
extensionFonts.get = function (ctx, key) {
  const set = extensionSystem.load().fonts[key]
  return { pixelSize: set ? set.pixelSize : extensionFonts.sizes[key], levelOfControl: set ? (set.by === ctx.id ? 'controlled_by_this_extension' : 'controlled_by_other_extensions') : 'controllable_by_this_extension' }
}
extensionFonts.set = function (ctx, key, details = {}) {
  extensionSystem.load().fonts[key] = { pixelSize: Number(details.pixelSize) || extensionFonts.sizes[key], by: ctx.id }
  extensionSystem.save()
  const event = { defaultFontSize: 'onDefaultFontSizeChanged', defaultFixedFontSize: 'onDefaultFixedFontSizeChanged', minimumFontSize: 'onMinimumFontSizeChanged' }[key]
  extensionAPI.emitAll('fontSettings.' + event, [{ pixelSize: Number(details.pixelSize), levelOfControl: 'controlled_by_other_extensions' }], 'fontSettings')
}
extensionFonts.clear = function (ctx, key) {
  const fonts = extensionSystem.load().fonts
  if (fonts[key] && fonts[key].by === ctx.id) delete fonts[key]
  extensionSystem.save()
}

// ---- privacy and proxy: Chrome's settings (js/preload/extensionStandIns.js makes the objects) ----

extensionAPI.define('privacy', 'privacy', {
  get: (ctx, key, details) => extensionSystem.getSetting(ctx, 'privacy.' + key, details),
  set: (ctx, key, details) => extensionSystem.setSetting(ctx, 'privacy.' + key, details),
  clear: (ctx, key, details) => extensionSystem.clearSetting(ctx, 'privacy.' + key, details)
})
extensionAPI.define('proxy', 'proxy', {
  get: (ctx, key, details) => extensionSystem.getSetting(ctx, 'proxy.settings', details),
  set: (ctx, key, details = {}) => {
    const value = details.value || {}
    if (!['direct', 'auto_detect', 'pac_script', 'fixed_servers', 'system'].includes(value.mode)) throw new Error('Invalid proxy mode')
    return extensionSystem.setSetting(ctx, 'proxy.settings', details)
  },
  clear: (ctx, key, details) => extensionSystem.clearSetting(ctx, 'proxy.settings', details)
})

// ---- contentSettings ----

extensionAPI.define('contentSettings', 'contentSettings', {
  get: function (ctx, type, details = {}) {
    if (!extensionSystem.contentTypes.includes(type)) throw new Error('Unknown content setting')
    const kind = extensionSystem.miniKinds[type]
    let host = null
    try {
      host = new URL(details.primaryUrl).hostname
    } catch (e) {}
    if (kind && host) {
      const choice = ((settings.get('sitePermissions') || {})[host] || {})[kind]
      if (choice) return { setting: choice === 'allow' ? 'allow' : 'block' }
    }
    const rules = extensionSystem.load().content[type] || []
    for (let i = rules.length - 1; i >= 0; i--) {
      if (extensionSystem.patternMatches(rules[i].primaryPattern, details.primaryUrl)) return { setting: rules[i].setting }
    }
    const defaults = { cookies: 'allow', images: 'allow', javascript: 'allow', popups: 'block', automaticDownloads: 'ask', plugins: 'block', unsandboxedPlugins: 'ask', clipboard: 'ask', autoVerify: 'allow', mouselock: 'ask' }
    return { setting: defaults[type] || 'ask' }
  },
  set: function (ctx, type, details = {}) {
    if (!extensionSystem.contentTypes.includes(type)) throw new Error('Unknown content setting')
    if (!['allow', 'block', 'ask', 'session_only', 'detect_important_content'].includes(details.setting)) throw new Error('Invalid setting')
    const kind = extensionSystem.miniKinds[type]
    const host = extensionSystem.hostOfPattern(details.primaryPattern)
    if (kind && host) {
      // Mini's own site permission (main/permissionManager.js)
      const all = Object.assign({}, settings.get('sitePermissions') || {})
      const site = Object.assign({}, all[host] || {})
      if (details.setting === 'ask') delete site[kind]
      else site[kind] = details.setting === 'allow' ? 'allow' : 'deny'
      if (Object.keys(site).length) all[host] = site
      else delete all[host]
      settings.set('sitePermissions', all)
      return
    }
    const content = extensionSystem.load().content
    content[type] = (content[type] || []).filter(r => r.primaryPattern !== details.primaryPattern).concat({ primaryPattern: details.primaryPattern, setting: details.setting, by: ctx.id })
    extensionSystem.save()
  },
  clear: function (ctx, type) {
    const content = extensionSystem.load().content
    content[type] = (content[type] || []).filter(r => r.by !== ctx.id)
    extensionSystem.save()
  },
  getResourceIdentifiers: function () {
    return []
  }
})

// ---- browsingData: sites' data, never extensions' (they share the sites' session) ----

const extensionBrowsingData = {
  remove: async function (options = {}, types = {}) {
    const since = Number(options.since) || 0
    const only = (options.origins || []).map(o => { try { return new URL(o).origin } catch (e) { return null } }).filter(Boolean)
    const except = (options.excludeOrigins || []).map(o => { try { return new URL(o).origin } catch (e) { return null } }).filter(Boolean)
    const kinds = options.originTypes || { unprotectedWeb: true }
    if (kinds.extension && !kinds.unprotectedWeb && !kinds.protectedWeb) return
    const wanted = function (origin) {
      if (!/^https?:\/\//.test(origin)) return false
      if (only.length && !only.includes(origin)) return false
      if (except.includes(origin)) return false
      return true
    }
    const ses = siteData.session()
    const storageKinds = { indexedDB: 'indexdb', localStorage: 'localstorage', serviceWorkers: 'serviceworkers', cacheStorage: 'cachestorage', fileSystems: 'filesystem', webSQL: 'websql' }
    const storages = Object.keys(storageKinds).filter(k => types[k]).map(k => storageKinds[k])
    if (types.cookies) {
      await ses.cookies.flushStore().catch(() => {})
      const used = since ? await siteData.cookiesUsed().catch(() => ({})) : null
      for (const cookie of await ses.cookies.get({}).catch(() => [])) {
        const host = (cookie.domain || '').replace(/^\./, '')
        const origin = (cookie.secure ? 'https://' : 'http://') + host
        if (!wanted(origin) && !wanted('https://' + host)) continue
        if (used && !(used[host] >= since)) continue
        await ses.cookies.remove((cookie.secure ? 'https://' : 'http://') + host + (cookie.path || '/'), cookie.name).catch(() => {})
      }
    }
    if (storages.length) {
      const stored = await siteData.storedOrigins().catch(() => ({}))
      const local = await siteData.localStorageSizes().catch(() => ({}))
      const origins = new Set(Object.keys(stored).concat(Object.keys(local)))
      for (const origin of origins) {
        if (!wanted(origin)) continue
        const when = Math.max(stored[origin] || 0, (local[origin] && local[origin].used) || 0)
        if (since && when && when < since) continue
        await ses.clearStorageData({ origin, storages }).catch(() => {})
      }
    }
    if (types.cache || types.appcache) {
      if (only.length) await ses.clearData({ dataTypes: ['cache'], origins: only }).catch(() => {})
      else await ses.clearCache().catch(() => {})
    }
    if (types.history) {
      for (const item of await extensionPlaces.all().catch(() => [])) {
        if (item.lastVisit < since) continue
        try {
          if (only.length && !only.includes(new URL(item.url).origin)) continue
        } catch (e) {
          continue
        }
        if (item.isBookmarked) await extensionPlaces.update(item.url, { visitCount: 0 }).catch(() => {})
        else extensionPlaces.send({ action: 'deleteHistory', pageData: { url: item.url } })
      }
    }
    if (types.downloads) {
      for (const win of windows.getAll()) sendIPCToWindow(win, 'extensionClearDownloads', since)
    }
    // passwords and form data: Mini's passwords are the user's own, in the keychain, cleared only by them
  }
}
const browsingDataMethods = {
  settings: function () {
    const all = ['appcache', 'cache', 'cacheStorage', 'cookies', 'downloads', 'fileSystems', 'formData', 'history', 'indexedDB', 'localStorage', 'passwords', 'serviceWorkers', 'webSQL']
    const dataToRemove = {}
    const dataRemovalPermitted = {}
    for (const k of all) {
      dataToRemove[k] = false
      dataRemovalPermitted[k] = k !== 'passwords' && k !== 'formData'
    }
    return { options: { since: 0, originTypes: { unprotectedWeb: true } }, dataToRemove, dataRemovalPermitted }
  },
  remove: (ctx, options, types) => extensionBrowsingData.remove(options, types)
}
for (const [method, type] of [['removeAppcache', 'appcache'], ['removeCache', 'cache'], ['removeCacheStorage', 'cacheStorage'], ['removeCookies', 'cookies'], ['removeDownloads', 'downloads'], ['removeFileSystems', 'fileSystems'], ['removeFormData', 'formData'], ['removeHistory', 'history'], ['removeIndexedDB', 'indexedDB'], ['removeLocalStorage', 'localStorage'], ['removePasswords', 'passwords'], ['removePluginData', 'pluginData'], ['removeServiceWorkers', 'serviceWorkers'], ['removeWebSQL', 'webSQL']]) {
  browsingDataMethods[method] = (ctx, options) => extensionBrowsingData.remove(options, { [type]: true })
}
extensionAPI.define('browsingData', 'browsingData', browsingDataMethods)

// ---- gcm and instanceID ----

extensionAPI.define('gcm', 'gcm', {
  register: function () {
    throw new Error('Google\'s push messaging (GCM) is part of Chrome and isn\'t available in Mini')
  },
  unregister: function () {},
  send: function () {
    throw new Error('Google\'s push messaging (GCM) is part of Chrome and isn\'t available in Mini')
  }
})
extensionAPI.define('instanceID', 'gcm', {
  getID: function (ctx) {
    const ids = extensionSystem.load().instanceIds
    if (!ids[ctx.id]) {
      ids[ctx.id] = { id: crypto.randomBytes(8).toString('base64url'), created: Date.now() }
      extensionSystem.save()
    }
    return ids[ctx.id].id
  },
  getCreationTime: function (ctx) {
    const entry = extensionSystem.load().instanceIds[ctx.id]
    return entry ? entry.created : 0
  },
  getToken: function () {
    throw new Error('Google\'s push messaging (GCM) is part of Chrome and isn\'t available in Mini')
  },
  deleteToken: function () {},
  deleteID: function (ctx) {
    delete extensionSystem.load().instanceIds[ctx.id]
    extensionSystem.save()
  }
})

// ---- management ----

const extensionManagement = {
  info: function (item) {
    const extension = extensionAPI.loaded().get(item.id)
    const manifest = (extension && extension.manifest) || item.manifest || {}
    return {
      id: item.id,
      name: item.name,
      shortName: manifest.short_name || item.name,
      description: item.description || manifest.description || '',
      version: item.version || manifest.version || '',
      versionName: manifest.version_name,
      mayDisable: true,
      mayEnable: true,
      enabled: item.enabled !== false,
      isApp: false,
      type: manifest.theme ? 'theme' : 'extension',
      offlineEnabled: false,
      optionsUrl: manifest.options_page || (manifest.options_ui && manifest.options_ui.page) ? 'chrome-extension://' + item.id + '/' + String(manifest.options_page || manifest.options_ui.page).replace(/^\//, '') : '',
      homepageUrl: manifest.homepage_url || '',
      installType: item.source === 'unpacked' ? 'development' : item.source === 'store' ? 'normal' : 'other',
      permissions: [].concat(manifest.permissions || []).filter(p => typeof p === 'string'),
      hostPermissions: [].concat(manifest.host_permissions || []),
      icons: item.icon ? [{ size: 128, url: item.icon }] : [],
      disabledReason: item.enabled === false ? 'unknown' : undefined
    }
  }
}
extensionAPI.define('management', 'management', {
  getAll: function () {
    return miniExtensions.list().map(extensionManagement.info)
  },
  get: function (ctx, id) {
    const item = miniExtensions.list().find(i => i.id === id)
    if (!item) throw new Error('Failed to find extension with id ' + id + '.')
    return extensionManagement.info(item)
  },
  setEnabled: async function (ctx, id, enabled) {
    if (id === ctx.id) throw new Error('An extension can\'t turn itself off this way')
    await miniExtensions.setEnabled(id, !!enabled)
  },
  uninstall: async function (ctx, id) {
    const item = miniExtensions.list().find(i => i.id === id)
    if (!item) throw new Error('Failed to find extension with id ' + id + '.')
    const win = miniExtensions.windowForTabs()
    const asker = miniExtensions.list().find(i => i.id === ctx.id)
    const answer = await miniDialog.show(win, { kind: 'puzzle', title: l('extensionsUninstallAsk').replace('%n', item.name), detail: id === ctx.id ? '' : l('extensionsUninstallDetail').replace('%e', asker ? asker.name : ctx.id), buttons: [l('dialogSkipButton'), l('extensionsUninstallButton')], defaultId: 1, cancelId: 0, danger: true }).catch(() => ({ response: 0 }))
    if (answer.response !== 1) throw new Error('User cancelled uninstall')
    await miniExtensions.remove(id)
  },
  getPermissionWarningsById: function () {
    return []
  },
  launchApp: function () {
    throw new Error('Apps aren\'t available')
  }
})

// ---- declarativeContent ----

extensionAPI.define('declarativeContent', 'declarativeContent', {
  addRules: function (ctx, rules) {
    const list = extensionSystem.rules.get(ctx.id) || []
    const added = [].concat(rules || []).map((rule, i) => Object.assign({ id: rule.id || ('rule' + Date.now() + i), priority: rule.priority || 100 }, rule))
    extensionSystem.rules.set(ctx.id, list.concat(added))
    for (const contents of webContents.getAllWebContents()) extensionSystem.evaluateRules(contents)
    return added
  },
  removeRules: function (ctx, ids) {
    const list = extensionSystem.rules.get(ctx.id) || []
    const remove = ids ? new Set([].concat(ids)) : null
    extensionSystem.rules.set(ctx.id, remove ? list.filter(r => !remove.has(r.id)) : [])
  },
  getRules: function (ctx, ids) {
    const list = extensionSystem.rules.get(ctx.id) || []
    return ids ? list.filter(r => [].concat(ids).includes(r.id)) : list
  }
})

// ---- action: enabled or not on a tab (the library keeps the rest) ----

extensionAPI.define('action', null, {
  enable: function (ctx, tabId) {
    if (Number.isInteger(tabId)) extensionSystem.setActionEnabled(ctx.id, tabId, true)
    else extensionTabs.setActionEnabledEverywhere && extensionTabs.setActionEnabledEverywhere(ctx.id, true)
  },
  disable: function (ctx, tabId) {
    if (Number.isInteger(tabId)) extensionSystem.setActionEnabled(ctx.id, tabId, false)
  },
  isEnabled: function (ctx, tabId) {
    try {
      const state = miniExtensions.api.api.browserAction.getAction(ctx.id)
      const tab = Number.isInteger(tabId) ? state.tabs[tabId] : null
      return !(tab && tab.enabled === false) && state.enabled !== false
    } catch (e) {
      return true
    }
  }
})

// ---- omnibox ----

extensionAPI.define('omnibox', 'omnibox', {
  setDefaultSuggestion: function (ctx, suggestion = {}) {
    extensionSystem.defaultSuggestions.set(ctx.id, String(suggestion.description || ''))
  }
})
// the address field, in keyword mode for an extension (js/searchbar/extensionOmnibox.js)
ipc.handle('miniOmnibox', async function (e, op, id, text) {
  if (!windows.windowFromContents(e.sender)) return null
  if (op === 'keywords') return extensionSystem.keywords()
  const extension = extensionAPI.loaded().get(id)
  if (!extension || !extensionAPI.permitted(extension, 'omnibox')) return null
  if (op === 'started') {
    extensionAPI.wake(id).then(() => extensionAPI.emit(id, 'omnibox.onInputStarted', []))
    return null
  }
  if (op === 'changed') {
    const suggestions = await extensionAPI.ask(id, 'omnibox.onInputChanged', reply => [String(text), reply], 1500)
    return { suggestions: Array.isArray(suggestions) ? suggestions.slice(0, 8) : [], defaultSuggestion: extensionSystem.defaultSuggestions.get(id) || '' }
  }
  if (op === 'entered') {
    await extensionAPI.wake(id)
    extensionAPI.emit(id, 'omnibox.onInputEntered', [String(text), 'currentTab'])
    return null
  }
  if (op === 'cancelled') {
    extensionAPI.emit(id, 'omnibox.onInputCancelled', [])
    return null
  }
  return null
})

// ---- userScripts ----

extensionAPI.define('userScripts', 'userScripts', {
  register: function (ctx, scripts) {
    const all = extensionSystem.load().userScripts
    const list = all[ctx.id] || []
    for (const script of [].concat(scripts || [])) {
      if (!script || !script.id || String(script.id).startsWith('_')) throw new Error('A script needs an id that doesn\'t begin with _')
      if (list.some(s => s.id === script.id)) throw new Error('Duplicate script ID \'' + script.id + '\'')
      if (!(script.matches || []).length && !(script.includeGlobs || []).length) throw new Error('A script needs matches or includeGlobs')
      list.push(script)
    }
    all[ctx.id] = list
    extensionSystem.save()
  },
  update: function (ctx, scripts) {
    const all = extensionSystem.load().userScripts
    const list = all[ctx.id] || []
    for (const script of [].concat(scripts || [])) {
      const i = list.findIndex(s => s.id === script.id)
      if (i === -1) throw new Error('Script with ID \'' + script.id + '\' does not exist')
      list[i] = Object.assign({}, list[i], script)
    }
    extensionSystem.save()
  },
  unregister: function (ctx, filter = {}) {
    const all = extensionSystem.load().userScripts
    all[ctx.id] = filter.ids ? (all[ctx.id] || []).filter(s => !filter.ids.includes(s.id)) : []
    extensionSystem.save()
  },
  getScripts: function (ctx, filter = {}) {
    const list = extensionSystem.load().userScripts[ctx.id] || []
    return filter.ids ? list.filter(s => filter.ids.includes(s.id)) : list
  },
  configureWorld: function (ctx, properties = {}) {
    const worlds = extensionSystem.load().worlds
    worlds[ctx.id] = worlds[ctx.id] || {}
    worlds[ctx.id][properties.worldId || ''] = { csp: properties.csp, messaging: !!properties.messaging }
    extensionSystem.save()
  },
  getWorldConfigurations: function (ctx) {
    const worlds = extensionSystem.load().worlds[ctx.id] || {}
    return Object.keys(worlds).map(worldId => Object.assign({ worldId: worldId || undefined }, worlds[worldId]))
  },
  resetWorldConfiguration: function (ctx, worldId) {
    const worlds = extensionSystem.load().worlds[ctx.id] || {}
    delete worlds[worldId || '']
    extensionSystem.save()
  },
  // run now, in a tab (js/preload/extensionUserScripts.js runs it)
  execute: async function (ctx, injection = {}) {
    const target = injection.target || {}
    const contents = extensionTabs.contentsOf(target.tabId)
    if (!contents) throw new Error('No tab with id: ' + target.tabId)
    const code = extensionSystem.sourcesOf(ctx.extension, injection.js)
    const frames = target.allFrames ? contents.mainFrame.framesInSubtree : [contents.mainFrame]
    const results = []
    for (const frame of frames) {
      const result = await new Promise(function (resolve) {
        const marker = extensionAPI.callback(resolve, { once: true, ttl: 30000, owner: 'contents:' + contents.id })
        try {
          frame.send('miniExtensionUserScriptRun', { extensionId: ctx.id, world: injection.world || 'USER_SCRIPT', worldId: injection.worldId || '', code, callback: marker.__miniCallback, worldConfig: extensionSystem.worldConfig(ctx.id, injection.worldId || '') })
        } catch (e) {
          resolve({ error: e.message })
        }
        setTimeout(() => resolve({ error: 'No answer' }), 30000)
      })
      results.push({ frameId: frame === contents.mainFrame ? 0 : frame.frameTreeNodeId, documentId: undefined, result: result && result.value, error: result && result.error })
    }
    return results
  }
})
// a page asking, as it starts, for the scripts that match it (js/preload/extensionUserScripts.js)
ipc.on('miniExtensionUserScriptsFor', function (e, url, isTop) {
  let out = []
  try {
    if (/^(https?|file):/.test(url)) out = extensionSystem.userScriptsFor(url, !!isTop)
  } catch (err) {}
  e.returnValue = out
})
// a user script's message to its extension (when its world allows messaging): runtime.onUserScriptMessage
ipc.handle('miniExtensionUserScriptMessage', async function (e, extensionId, message) {
  const extension = extensionAPI.loaded().get(extensionId)
  if (!extension || !extensionAPI.permitted(extension, 'userScripts')) return undefined
  const frame = e.senderFrame
  const sender = { id: extensionId, url: frame ? frame.url : '', origin: frame ? frame.origin : '', tab: extensionTabs.details(e.sender.id) || undefined, frameId: frame && frame !== e.sender.mainFrame ? frame.frameTreeNodeId : 0 }
  return extensionAPI.ask(extensionId, 'runtime.onUserScriptMessage', reply => [message, sender, reply], 30000)
})
// what userScripts.execute ran, as the page answers
ipc.on('miniExtensionUserScriptDone', function (e, callbackId, result) {
  extensionAPI.runCallback(callbackId, [result], 'contents:' + e.sender.id)
})

// ---- a tab's page loading: declarativeContent's rules, and WebRTC's address policy ----

app.on('web-contents-created', function (e, contents) {
  const policy = extensionSystem.load().settings['privacy.network.webRTCIPHandlingPolicy']
  if (policy && typeof policy.value === 'string') {
    try { contents.setWebRTCIPHandlingPolicy(policy.value) } catch (err) {}
  }
  contents.on('did-finish-load', () => extensionSystem.evaluateRules(contents))
  contents.on('did-navigate-in-page', () => extensionSystem.evaluateRules(contents))
})
app.whenReady().then(function () {
  // an extension's proxy, set before Mini last quit
  if (extensionSystem.load().settings['proxy.settings']) setTimeout(() => extensionSystem.applyProxy(), 1000)
})
