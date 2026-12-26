/*
The rest of Chrome's extension APIs, in every extension's background service worker and its own pages: those
neither Electron nor electron-chrome-extensions has, answered by the main process (main/extensionAPI.js and the
files it names). Without them an extension that touches one stops there, often as it starts: Claude's worker
read chrome.tabGroups.Color, found no tabGroups, and never ran; Phantom's read chrome.identity.getRedirectURL.

main/extensions.js registers this file twice. First before the library's preload, which freezes chrome once it
has added its APIs: here the namespaces it hasn't are added (sidePanel, tabGroups, debugger, bookmarks, history,
sessions, tts, proxy, userScripts…), each only for an extension asking for its permission, as Chrome has it.
Then after: what the library made is filled in where it falls short (tabs.move, group, captureVisibleTab…; the
tabs events it never sends; topSites, privacy, management, action.enable; webRequest's events; its events'
hasListener, which threw).

- browser: Chromium makes a browser object of its own for extensions, of the APIs Electron has itself only. An
  extension built with webextension-polyfill uses a browser it finds (Solflare's browser.commands.update threw
  as it started). As in Chrome, browser is chrome.
- identity: getRedirectURL, and launchWebAuthFlow in a sign-in window of Mini's (main/extensions.js).
  getAuthToken, Chrome's own Google sign-in, can't be had outside Chrome: it says so.

A call is answered by a promise, or by its callback with chrome.runtime.lastError set when it failed, as in Chrome.
*/
const { ipcRenderer, contextBridge } = require('electron')

const inWorker = process.type === 'service-worker'
const inPage = !inWorker && typeof location !== 'undefined' && location.protocol === 'chrome-extension:'

if ((inWorker || inPage) && contextBridge.executeInMainWorld) {
  // the first time this file runs here (before the library), or the second (after)
  const phase = globalThis.__miniExtensionPhase ? 2 : 1
  globalThis.__miniExtensionPhase = phase
  if (phase === 1) {
    contextBridge.exposeInMainWorld('__miniExtensionBridge', {
      call: (name, args) => ipcRenderer.invoke('miniExtensionAPI', String(name), args),
      onEvent: function (fn) {
        ipcRenderer.on('miniExtensionEvent', (e, name, args) => fn(name, args))
      },
      callback: (id, args) => ipcRenderer.send('miniExtensionCallback', id, args),
      authFlow: (url, interactive) => ipcRenderer.invoke('miniIdentityAuthFlow', String(url || ''), !!interactive)
    })
  }
  // run in the extension's own world (as text: it sees nothing of this file's)
  contextBridge.executeInMainWorld({ func: standIns, args: [phase] })
}

function standIns (phase) {
  const chrome = globalThis.chrome
  const KEY = Symbol.for('mini.extensionStandIns')
  let kit
  if (phase === 1) {
    const bridge = globalThis.__miniExtensionBridge
    try { delete globalThis.__miniExtensionBridge } catch (e) {}
    if (!bridge) return
    kit = { bridge, events: new Map(), locals: new Map(), lastLocal: 0, webRequest: new Map() }
    try { Object.defineProperty(globalThis, KEY, { value: kit, configurable: true }) } catch (e) {}
  } else {
    kit = globalThis[KEY]
    try { delete globalThis[KEY] } catch (e) {}
    if (!kit) return
  }
  if (!chrome || !chrome.runtime || !chrome.runtime.id) return
  const bridge = kit.bridge
  const id = chrome.runtime.id
  let manifest = {}
  try { manifest = chrome.runtime.getManifest() || {} } catch (e) {}
  const wants = new Set([].concat(manifest.permissions || [], manifest.optional_permissions || []).filter(p => typeof p === 'string'))
  const permitted = function (permission) {
    if (permission === null) return true
    if (permission === 'omnibox') return !!(manifest.omnibox && manifest.omnibox.keyword)
    return [].concat(permission).some(p => wants.has(p))
  }

  // ---- calls ----

  // what crosses to the main process: no functions
  const plain = function (value, depth = 0) {
    if (typeof value === 'function') return undefined
    if (!value || typeof value !== 'object' || depth > 20) return value
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Date) return value
    if (Array.isArray(value)) return value.map(v => plain(v, depth + 1))
    const out = {}
    for (const k of Object.keys(value)) {
      if (typeof value[k] !== 'function') out[k] = plain(value[k], depth + 1)
    }
    return out
  }
  // what comes back: a Blob (pageCapture's), as one
  const revive = function (value) {
    if (value && typeof value === 'object' && typeof value.__miniBlob === 'string') {
      const bytes = Uint8Array.from(atob(value.__miniBlob), c => c.charCodeAt(0))
      return new Blob([bytes], { type: value.type || '' })
    }
    return value
  }
  const ask = function (name, args) {
    return Promise.resolve(bridge.call(name, plain(args))).then(function (answer) {
      if (answer && answer.error) throw new Error(answer.error)
      return revive(answer ? answer.value : undefined)
    })
  }
  // a callback, with runtime.lastError set while it runs when the call failed
  const withLastError = function (error, callback, args = []) {
    const runtime = chrome.runtime
    let set = false
    try {
      Object.defineProperty(runtime, 'lastError', { value: { message: String((error && error.message) || error) }, configurable: true, writable: true })
      set = true
    } catch (e) {}
    try {
      callback(...args)
    } finally {
      if (set) try { delete runtime.lastError } catch (e) {}
    }
  }
  // Chrome's: a promise when there's no callback; the callback, else
  const answer = function (callback, promise, spread) {
    if (!callback) return promise
    promise.then(function (value) {
      if (spread && Array.isArray(value)) callback(...value)
      else callback(value)
    }, e => withLastError(e, callback))
  }
  const method = function (name, options = {}) {
    return function (...args) {
      const callback = typeof args[args.length - 1] === 'function' ? args.pop() : null
      let promise
      try {
        promise = options.run ? Promise.resolve(options.run(args)) : ask(name, options.prepare ? options.prepare(args) : args)
      } catch (e) {
        promise = Promise.reject(e)
      }
      if (options.after) promise = promise.then(options.after)
      return answer(callback, promise)
    }
  }

  // ---- events ----

  const callbackOf = function (marker) {
    return function (...args) { bridge.callback(marker.__miniCallback, plain(args)) }
  }
  const incoming = function (args) {
    return (Array.isArray(args) ? args : []).map(a => (a && typeof a === 'object' && typeof a.__miniCallback === 'number') ? callbackOf(a) : revive(a))
  }
  class MiniEvent {
    constructor (name) {
      this.name = name
      this.listeners = []
    }

    addListener (fn) {
      if (typeof fn === 'function' && !this.listeners.includes(fn)) this.listeners.push(fn)
    }

    removeListener (fn) {
      const i = this.listeners.indexOf(fn)
      if (i !== -1) this.listeners.splice(i, 1)
    }

    hasListener (fn) { return this.listeners.includes(fn) }
    hasListeners () { return this.listeners.length > 0 }
    dispatch (args) {
      for (const fn of this.listeners.slice()) {
        try { fn(...args) } catch (e) { console.error(e) }
      }
    }
  }
  const event = function (name) {
    if (!kit.events.has(name)) kit.events.set(name, new MiniEvent(name))
    return kit.events.get(name)
  }
  if (phase === 1) {
    bridge.onEvent(function (name, args) {
      if (name === 'webRequest.miniDispatch') {
        // [subscription, details, reply?]
        const listener = kit.webRequest.get(args[0])
        if (!listener) return
        const reply = args[2] ? callbackOf(args[2]) : null
        let result
        try {
          result = reply && listener.async ? listener.fn(args[1], reply) : listener.fn(args[1])
        } catch (e) {
          console.error(e)
        }
        if (reply && !listener.async) Promise.resolve(result).then(v => reply(v || {}), () => reply({}))
        return
      }
      if (name === 'tts.miniUtteranceEvent') {
        const fn = kit.locals.get(args[0])
        if (fn) try { fn(args[1]) } catch (e) { console.error(e) }
        if (args[1] && ['end', 'interrupted', 'cancelled', 'error'].includes(args[1].type)) kit.locals.delete(args[0])
        return
      }
      const target = kit.events.get(name)
      if (target) target.dispatch(incoming(args))
    })
  }

  // ---- namespaces ----

  const build = function (ns, spec) {
    const api = {}
    for (const m of spec.methods || []) api[m] = method(ns + '.' + m, (spec.special || {})[m])
    for (const e of spec.events || []) api[e] = event(ns + '.' + e)
    return Object.assign(api, spec.consts || {}, spec.extra || {})
  }
  const define = function (target, name, value) {
    try {
      Object.defineProperty(target, name, { value, enumerable: true, configurable: true, writable: true })
    } catch (e) {}
  }
  // Chrome's types.ChromeSetting, answered under namespace with key (privacy's, proxy's)
  const setting = function (ns, key) {
    return {
      get: method(ns + '.get', { prepare: args => [key, args[0] || {}] }),
      set: method(ns + '.set', { prepare: args => [key, args[0] || {}] }),
      clear: method(ns + '.clear', { prepare: args => [key, args[0] || {}] }),
      onChange: event(ns + '.' + key + '.onChange')
    }
  }
  const contentSetting = function (type) {
    return {
      get: method('contentSettings.get', { prepare: args => [type, args[0] || {}] }),
      set: method('contentSettings.set', { prepare: args => [type, args[0] || {}] }),
      clear: method('contentSettings.clear', { prepare: args => [type, args[0] || {}] }),
      getResourceIdentifiers: method('contentSettings.getResourceIdentifiers')
    }
  }

  const SCHEMA = {
    sidePanel: {
      permission: 'sidePanel',
      methods: ['setOptions', 'getOptions', 'setPanelBehavior', 'getPanelBehavior', 'open', 'close'],
      events: ['onOpened', 'onClosed'],
      consts: { Side: { LEFT: 'left', RIGHT: 'right' } },
      extra: { getLayout: method('sidePanel.getLayout', { run: () => ({ side: 'right' }) }) }
    },
    tabGroups: {
      permission: 'tabGroups',
      methods: ['get', 'query', 'update', 'move'],
      events: ['onCreated', 'onUpdated', 'onRemoved', 'onMoved'],
      consts: {
        TAB_GROUP_ID_NONE: -1,
        Color: { GREY: 'grey', BLUE: 'blue', RED: 'red', YELLOW: 'yellow', GREEN: 'green', PINK: 'pink', PURPLE: 'purple', CYAN: 'cyan', ORANGE: 'orange' }
      }
    },
    debugger: {
      permission: 'debugger',
      methods: ['attach', 'detach', 'sendCommand', 'getTargets'],
      events: ['onEvent', 'onDetach'],
      consts: {
        DetachReason: { CANCELED_BY_USER: 'canceled_by_user', TARGET_CLOSED: 'target_closed' },
        TargetInfoType: { PAGE: 'page', BACKGROUND_PAGE: 'background_page', WORKER: 'worker', OTHER: 'other' }
      }
    },
    sessions: {
      permission: 'sessions',
      methods: ['getRecentlyClosed', 'getDevices', 'restore'],
      events: ['onChanged'],
      consts: { MAX_SESSION_RESULTS: 25 }
    },
    bookmarks: {
      permission: 'bookmarks',
      methods: ['get', 'getChildren', 'getRecent', 'getTree', 'getSubTree', 'search', 'create', 'update', 'move', 'remove', 'removeTree'],
      events: ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportBegan', 'onImportEnded'],
      consts: {
        MAX_WRITE_OPERATIONS_PER_HOUR: 1000000,
        MAX_SUSTAINED_WRITE_OPERATIONS_PER_MINUTE: 1000000,
        FolderType: { BOOKMARKS_BAR: 'bookmarks-bar', OTHER: 'other', MOBILE: 'mobile', MANAGED: 'managed' },
        BookmarkTreeNodeUnmodifiable: { MANAGED: 'managed' }
      }
    },
    history: {
      permission: 'history',
      methods: ['search', 'getVisits', 'addUrl', 'deleteUrl', 'deleteRange', 'deleteAll'],
      events: ['onVisited', 'onVisitRemoved'],
      consts: {
        TransitionType: { LINK: 'link', TYPED: 'typed', AUTO_BOOKMARK: 'auto_bookmark', AUTO_SUBFRAME: 'auto_subframe', MANUAL_SUBFRAME: 'manual_subframe', GENERATED: 'generated', AUTO_TOPLEVEL: 'auto_toplevel', FORM_SUBMIT: 'form_submit', RELOAD: 'reload', KEYWORD: 'keyword', KEYWORD_GENERATED: 'keyword_generated' }
      }
    },
    readingList: {
      permission: 'readingList',
      methods: ['addEntry', 'removeEntry', 'updateEntry', 'query'],
      events: ['onEntryAdded', 'onEntryRemoved', 'onEntryUpdated']
    },
    search: {
      permission: 'search',
      methods: ['query'],
      consts: { Disposition: { CURRENT_TAB: 'CURRENT_TAB', NEW_TAB: 'NEW_TAB', NEW_WINDOW: 'NEW_WINDOW' } }
    },
    tts: {
      permission: 'tts',
      methods: ['speak', 'stop', 'pause', 'resume', 'isSpeaking', 'getVoices'],
      events: ['onVoicesChanged'],
      special: {
        // its onEvent stays here, told of each event by the main process
        speak: {
          prepare: function (args) {
            const options = Object.assign({}, args[1] || {})
            let local = null
            if (typeof options.onEvent === 'function') {
              local = { __miniLocal: ++kit.lastLocal }
              kit.locals.set(local.__miniLocal, options.onEvent)
            }
            delete options.onEvent
            return [args[0], options, local]
          }
        }
      },
      consts: {
        EventType: { START: 'start', END: 'end', WORD: 'word', SENTENCE: 'sentence', MARKER: 'marker', INTERRUPTED: 'interrupted', CANCELLED: 'cancelled', ERROR: 'error', PAUSE: 'pause', RESUME: 'resume' },
        VoiceGender: { MALE: 'male', FEMALE: 'female' }
      }
    },
    ttsEngine: {
      permission: 'ttsEngine',
      methods: ['updateVoices', 'sendTtsEvent', 'sendTtsAudio', 'updateLanguage'],
      events: ['onSpeak', 'onStop', 'onPause', 'onResume', 'onSpeakWithAudioStream', 'onInstallLanguageRequest', 'onLanguageStatusRequest', 'onUninstallLanguageRequest'],
      consts: { VoiceGender: { MALE: 'male', FEMALE: 'female' }, LanguageInstallStatus: { NOT_INSTALLED: 'notInstalled', INSTALLING: 'installing', INSTALLED: 'installed', FAILED: 'failed' } }
    },
    fontSettings: {
      permission: 'fontSettings',
      methods: ['getFont', 'setFont', 'clearFont', 'getFontList', 'getDefaultFontSize', 'setDefaultFontSize', 'clearDefaultFontSize', 'getDefaultFixedFontSize', 'setDefaultFixedFontSize', 'clearDefaultFixedFontSize', 'getMinimumFontSize', 'setMinimumFontSize', 'clearMinimumFontSize'],
      events: ['onFontChanged', 'onDefaultFontSizeChanged', 'onDefaultFixedFontSizeChanged', 'onMinimumFontSizeChanged'],
      consts: { GenericFamily: { STANDARD: 'standard', SANSSERIF: 'sansserif', SERIF: 'serif', FIXED: 'fixed', CURSIVE: 'cursive', FANTASY: 'fantasy', MATH: 'math' }, LevelOfControl: { NOT_CONTROLLABLE: 'not_controllable', CONTROLLED_BY_OTHER_EXTENSIONS: 'controlled_by_other_extensions', CONTROLLABLE_BY_THIS_EXTENSION: 'controllable_by_this_extension', CONTROLLED_BY_THIS_EXTENSION: 'controlled_by_this_extension' } }
    },
    proxy: {
      permission: 'proxy',
      events: ['onProxyError'],
      consts: { Mode: { DIRECT: 'direct', AUTO_DETECT: 'auto_detect', PAC_SCRIPT: 'pac_script', FIXED_SERVERS: 'fixed_servers', SYSTEM: 'system' }, Scheme: { HTTP: 'http', HTTPS: 'https', QUIC: 'quic', SOCKS4: 'socks4', SOCKS5: 'socks5' } },
      extra: { settings: setting('proxy', 'settings') }
    },
    contentSettings: {
      permission: 'contentSettings',
      extra: Object.fromEntries(['automaticDownloads', 'autoVerify', 'camera', 'clipboard', 'cookies', 'images', 'javascript', 'location', 'microphone', 'mouselock', 'notifications', 'plugins', 'popups', 'unsandboxedPlugins'].map(t => [t, contentSetting(t)])),
      consts: { Scope: { REGULAR: 'regular', INCOGNITO_SESSION_ONLY: 'incognito_session_only' } }
    },
    browsingData: {
      permission: 'browsingData',
      methods: ['settings', 'remove', 'removeAppcache', 'removeCache', 'removeCacheStorage', 'removeCookies', 'removeDownloads', 'removeFileSystems', 'removeFormData', 'removeHistory', 'removeIndexedDB', 'removeLocalStorage', 'removePasswords', 'removePluginData', 'removeServiceWorkers', 'removeWebSQL']
    },
    pageCapture: {
      permission: 'pageCapture',
      methods: ['saveAsMHTML']
    },
    tabCapture: {
      permission: 'tabCapture',
      methods: ['getMediaStreamId', 'getCapturedTabs'],
      events: ['onStatusChanged'],
      consts: { TabCaptureState: { PENDING: 'pending', ACTIVE: 'active', STOPPED: 'stopped', ERROR: 'error' } },
      extra: {
        // a page's own: the stream itself, from the tab's stream id
        capture: function (options, callback) {
          const opts = options || {}
          ask('tabCapture.getMediaStreamId', [{}]).then(function (streamId) {
            const source = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } }
            return navigator.mediaDevices.getUserMedia({ audio: opts.audio ? source : false, video: opts.video ? source : false })
          }).then(stream => callback && callback(stream), e => callback && withLastError(e, callback, [null]))
        }
      }
    },
    desktopCapture: {
      permission: 'desktopCapture',
      methods: ['cancelChooseDesktopMedia'],
      consts: { DesktopCaptureSourceType: { SCREEN: 'screen', WINDOW: 'window', TAB: 'tab', AUDIO: 'audio' } },
      extra: {
        // a request's id at once; the choice, later, to the callback: (streamId, { canRequestAudioTrack })
        chooseDesktopMedia: function (sources, targetTab, callback) {
          if (typeof targetTab === 'function') callback = targetTab
          const requestId = ++kit.lastLocal
          ask('desktopCapture.chooseDesktopMedia', [sources]).then(function (result) {
            if (callback) callback((result && result.streamId) || '', { canRequestAudioTrack: !!(result && result.canRequestAudioTrack) })
          }, () => callback && callback(''))
          return requestId
        }
      }
    },
    userScripts: {
      permission: 'userScripts',
      methods: ['register', 'update', 'unregister', 'getScripts', 'configureWorld', 'getWorldConfigurations', 'resetWorldConfiguration', 'execute'],
      consts: { ExecutionWorld: { MAIN: 'MAIN', USER_SCRIPT: 'USER_SCRIPT' } }
    },
    power: {
      permission: 'power',
      methods: ['requestKeepAwake', 'releaseKeepAwake', 'reportActivity'],
      consts: { Level: { SYSTEM: 'system', DISPLAY: 'display' } }
    },
    gcm: {
      permission: 'gcm',
      methods: ['register', 'unregister', 'send'],
      events: ['onMessage', 'onMessagesDeleted', 'onSendError'],
      consts: { MAX_MESSAGE_SIZE: 4096 }
    },
    instanceID: {
      permission: 'gcm',
      methods: ['getID', 'getCreationTime', 'getToken', 'deleteToken', 'deleteID'],
      events: ['onTokenRefresh']
    },
    omnibox: {
      permission: 'omnibox',
      methods: ['setDefaultSuggestion'],
      events: ['onInputStarted', 'onInputChanged', 'onInputEntered', 'onInputCancelled', 'onDeleteSuggestion', 'onActionExecuted'],
      consts: {
        OnInputEnteredDisposition: { CURRENT_TAB: 'currentTab', NEW_FOREGROUND_TAB: 'newForegroundTab', NEW_BACKGROUND_TAB: 'newBackgroundTab' },
        DescriptionStyleType: { URL: 'url', MATCH: 'match', DIM: 'dim' }
      }
    }
  }
  const SYSTEM = {
    cpu: { permission: 'system.cpu', methods: ['getInfo'] },
    memory: { permission: 'system.memory', methods: ['getInfo'] },
    storage: { permission: 'system.storage', methods: ['getInfo', 'ejectDevice', 'getAvailableCapacity'], events: ['onAttached', 'onDetached'], consts: { StorageUnitType: { FIXED: 'fixed', REMOVABLE: 'removable', UNKNOWN: 'unknown' }, EjectDeviceResultCode: { SUCCESS: 'success', IN_USE: 'in_use', NO_SUCH_DEVICE: 'no_such_device', FAILURE: 'failure' } } },
    display: { permission: 'system.display', methods: ['getInfo', 'getDisplayLayout'], events: ['onDisplayChanged'] }
  }

  // declarativeContent: its rules, its conditions and actions as Chrome makes them
  const declarativeContent = function () {
    const typed = (type) => function (options) { Object.assign(this, options || {}, { instanceType: 'declarativeContent.' + type }) }
    const onPageChanged = {
      addRules: (list, callback) => answer(callback, ask('declarativeContent.addRules', [list])),
      removeRules: function (ids, callback) {
        if (typeof ids === 'function') { callback = ids; ids = null }
        return answer(callback, ask('declarativeContent.removeRules', [ids]))
      },
      getRules: function (ids, callback) {
        if (typeof ids === 'function') { callback = ids; ids = null }
        return answer(callback, ask('declarativeContent.getRules', [ids]))
      },
      addListener: function () { throw new Error('This event does not support listeners.') },
      removeListener: function () {},
      hasListener: () => false,
      hasListeners: () => false
    }
    return {
      PageStateMatcher: typed('PageStateMatcher'),
      ShowAction: typed('ShowAction'),
      ShowPageAction: typed('ShowPageAction'),
      SetIcon: typed('SetIcon'),
      RequestContentScript: typed('RequestContentScript'),
      onPageChanged
    }
  }

  if (phase === 1) {
    // ours even where Chromium has one: its dormant ones (proxy, system.display…) only refuse
    for (const ns of Object.keys(SCHEMA)) {
      if (!permitted(SCHEMA[ns].permission)) continue
      define(chrome, ns, build(ns, SCHEMA[ns]))
    }
    const system = {}
    for (const part of Object.keys(SYSTEM)) {
      if (permitted(SYSTEM[part].permission)) system[part] = build('system.' + part, SYSTEM[part])
    }
    if (Object.keys(system).length) define(chrome, 'system', system)
    if (permitted('declarativeContent')) define(chrome, 'declarativeContent', declarativeContent())

    if (permitted('identity') && !chrome.identity) {
      define(chrome, 'identity', {
        getRedirectURL: function (path) {
          return 'https://' + id + '.chromiumapp.org/' + String(path || '').replace(/^\//, '')
        },
        launchWebAuthFlow: function (details, callback) {
          return answer(typeof callback === 'function' ? callback : null, Promise.resolve().then(function () {
            if (!details || !details.url) throw new Error('A URL is needed')
            return Promise.resolve(bridge.authFlow(details.url, details.interactive)).then(function (result) {
              if (result && result.error) throw new Error(result.error)
              return result ? result.value : undefined
            })
          }))
        },
        getAuthToken: method('identity.getAuthToken', { run: () => { throw new Error('Signing in with the browser\'s Google account isn\'t available in Mini') } }),
        removeCachedAuthToken: method('identity.removeCachedAuthToken', { run: () => undefined }),
        clearAllCachedAuthTokens: method('identity.clearAllCachedAuthTokens', { run: () => undefined }),
        getAccounts: method('identity.getAccounts', { run: () => [] }),
        getProfileUserInfo: method('identity.getProfileUserInfo', { run: () => ({ email: '', id: '' }) }),
        onSignInChanged: event('identity.onSignInChanged'),
        AccountStatus: { SYNC: 'SYNC', ANY: 'ANY' }
      })
    }

    // browser is chrome (all of it, the library's additions too, as they come)
    try {
      Object.defineProperty(globalThis, 'browser', { get: () => globalThis.chrome, set: function () {}, configurable: true, enumerable: true })
    } catch (e) {}
    return
  }

  // ---- phase 2: what the library made, filled in ----

  const fill = function (api, values) {
    if (!api) return
    for (const k of Object.keys(values)) define(api, k, values[k])
  }

  // its events' hasListener and hasListeners threw ("not implemented"): kept count of here
  try {
    const sample = chrome.runtime.onMessage && chrome.tabs && chrome.tabs.onUpdated
    const proto = sample && Object.getPrototypeOf(sample)
    if (proto && proto !== Object.prototype && !proto.__miniCounted) {
      const heard = new WeakMap()
      const add = proto.addListener
      const remove = proto.removeListener
      const listOf = (target) => { if (!heard.has(target)) heard.set(target, []); return heard.get(target) }
      proto.addListener = function (fn, ...rest) {
        const list = listOf(this)
        if (!list.includes(fn)) list.push(fn)
        return add.call(this, fn, ...rest)
      }
      proto.removeListener = function (fn, ...rest) {
        const list = listOf(this)
        const i = list.indexOf(fn)
        if (i !== -1) list.splice(i, 1)
        return remove.call(this, fn, ...rest)
      }
      proto.hasListener = function (fn) { return listOf(this).includes(fn) }
      proto.hasListeners = function () { return listOf(this).length > 0 }
      Object.defineProperty(proto, '__miniCounted', { value: true })
    }
  } catch (e) {}

  if (chrome.tabs) {
    fill(chrome.tabs, {
      captureVisibleTab: method('tabs.captureVisibleTab'),
      move: method('tabs.move'),
      duplicate: method('tabs.duplicate'),
      discard: method('tabs.discard'),
      highlight: method('tabs.highlight'),
      group: method('tabs.group'),
      ungroup: method('tabs.ungroup'),
      onMoved: event('tabs.onMoved'),
      onHighlighted: event('tabs.onHighlighted'),
      TAB_ID_NONE: -1,
      TAB_INDEX_NONE: -1,
      MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND: 2,
      TabStatus: { UNLOADED: 'unloaded', LOADING: 'loading', COMPLETE: 'complete' },
      WindowType: { NORMAL: 'normal', POPUP: 'popup', PANEL: 'panel', APP: 'app', DEVTOOLS: 'devtools' },
      MutedInfoReason: { USER: 'user', CAPTURE: 'capture', EXTENSION: 'extension' },
      ZoomSettingsMode: { AUTOMATIC: 'automatic', MANUAL: 'manual', DISABLED: 'disabled' },
      ZoomSettingsScope: { PER_ORIGIN: 'per-origin', PER_TAB: 'per-tab' }
    })
    if (typeof chrome.tabs.detectLanguage !== 'function') define(chrome.tabs, 'detectLanguage', method('tabs.detectLanguage'))
  }
  if (chrome.windows) {
    fill(chrome.windows, {
      WindowType: { NORMAL: 'normal', POPUP: 'popup', PANEL: 'panel', APP: 'app', DEVTOOLS: 'devtools' },
      WindowState: { NORMAL: 'normal', MINIMIZED: 'minimized', MAXIMIZED: 'maximized', FULLSCREEN: 'fullscreen', LOCKED_FULLSCREEN: 'locked-fullscreen' },
      CreateType: { NORMAL: 'normal', POPUP: 'popup', PANEL: 'panel' }
    })
  }

  // runtime: the side panel among the extension's contexts; user scripts' messages
  if (chrome.runtime) {
    const getContexts = chrome.runtime.getContexts
    if (typeof getContexts === 'function') {
      define(chrome.runtime, 'getContexts', function (filter, callback) {
        const f = filter || {}
        const native = Promise.resolve(getContexts.call(chrome.runtime, f)).catch(() => [])
        const panels = permitted('sidePanel') && (!f.contextTypes || f.contextTypes.includes('SIDE_PANEL'))
          ? ask('sidePanel.contexts', []).catch(() => [])
          : Promise.resolve([])
        const all = Promise.all([native, panels]).then(function ([a, b]) {
          const list = (a || []).concat(b || [])
          return list.filter(c => (!f.contextIds || f.contextIds.includes(c.contextId)) && (!f.tabIds || f.tabIds.includes(c.tabId)) &&
            (!f.windowIds || f.windowIds.includes(c.windowId)) && (!f.documentUrls || f.documentUrls.includes(c.documentUrl)) &&
            (!f.documentOrigins || f.documentOrigins.includes(c.documentOrigin)) && (f.incognito === undefined || f.incognito === c.incognito))
        })
        return answer(typeof callback === 'function' ? callback : null, all)
      })
    }
    if (chrome.runtime.ContextType && !chrome.runtime.ContextType.SIDE_PANEL) {
      try { define(chrome.runtime, 'ContextType', Object.assign({}, chrome.runtime.ContextType, { SIDE_PANEL: 'SIDE_PANEL' })) } catch (e) {}
    }
    if (permitted('userScripts')) define(chrome.runtime, 'onUserScriptMessage', event('runtime.onUserScriptMessage'))
  }

  if (permitted('topSites') && chrome.topSites) define(chrome.topSites, 'get', method('topSites.get'))

  if (permitted('privacy') && chrome.privacy) {
    const group = (part, keys) => Object.fromEntries(keys.map(k => [k, setting('privacy', part + '.' + k)]))
    fill(chrome.privacy, {
      network: group('network', ['networkPredictionEnabled', 'webRTCIPHandlingPolicy']),
      services: group('services', ['alternateErrorPagesEnabled', 'autofillEnabled', 'autofillAddressEnabled', 'autofillCreditCardEnabled', 'passwordSavingEnabled', 'safeBrowsingEnabled', 'safeBrowsingExtendedReportingEnabled', 'searchSuggestEnabled', 'spellingServiceEnabled', 'translationServiceEnabled']),
      websites: group('websites', ['thirdPartyCookiesAllowed', 'hyperlinkAuditingEnabled', 'referrersEnabled', 'doNotTrackEnabled', 'protectedContentEnabled', 'topicsEnabled', 'fledgeEnabled', 'adMeasurementEnabled', 'relatedWebsiteSetsEnabled']),
      IPHandlingPolicy: { DEFAULT: 'default', DEFAULT_PUBLIC_AND_PRIVATE_INTERFACES: 'default_public_and_private_interfaces', DEFAULT_PUBLIC_INTERFACE_ONLY: 'default_public_interface_only', DISABLE_NON_PROXIED_UDP: 'disable_non_proxied_udp' }
    })
  }

  if (permitted('management') && chrome.management) {
    fill(chrome.management, {
      getAll: method('management.getAll'),
      get: method('management.get'),
      setEnabled: method('management.setEnabled'),
      uninstall: method('management.uninstall'),
      getPermissionWarningsById: method('management.getPermissionWarningsById'),
      launchApp: method('management.launchApp'),
      onInstalled: event('management.onInstalled'),
      onUninstalled: event('management.onUninstalled'),
      onEnabled: event('management.onEnabled'),
      onDisabled: event('management.onDisabled')
    })
  }

  // downloads: the library's only said "not yet implemented"
  if (permitted('downloads') && chrome.downloads) {
    fill(chrome.downloads, Object.assign(
      Object.fromEntries(['download', 'search', 'pause', 'resume', 'cancel', 'erase', 'removeFile', 'open', 'show', 'showDefaultFolder', 'getFileIcon', 'acceptDanger', 'setUiOptions', 'setShelfEnabled'].map(m => [m, method('downloads.' + m)])),
      {
        onCreated: event('downloads.onCreated'),
        onChanged: event('downloads.onChanged'),
        onErased: event('downloads.onErased'),
        onDeterminingFilename: event('downloads.onDeterminingFilename'),
        FilenameConflictAction: { UNIQUIFY: 'uniquify', OVERWRITE: 'overwrite', PROMPT: 'prompt' },
        InterruptReason: { FILE_FAILED: 'FILE_FAILED', NETWORK_FAILED: 'NETWORK_FAILED', USER_CANCELED: 'USER_CANCELED', USER_SHUTDOWN: 'USER_SHUTDOWN', CRASH: 'CRASH' },
        DangerType: { FILE: 'file', URL: 'url', CONTENT: 'content', UNCOMMON: 'uncommon', HOST: 'host', UNWANTED: 'unwanted', SAFE: 'safe', ACCEPTED: 'accepted' },
        State: { IN_PROGRESS: 'in_progress', INTERRUPTED: 'interrupted', COMPLETE: 'complete' },
        HttpMethod: { GET: 'GET', POST: 'POST' }
      }
    ))
  }

  // a button enabled or not, on a tab (the library's did nothing)
  for (const action of [chrome.action, chrome.browserAction]) {
    if (!action) continue
    fill(action, {
      enable: method('action.enable'),
      disable: method('action.disable'),
      isEnabled: method('action.isEnabled')
    })
  }

  // webRequest: each listener subscribes with its filter, and hears what matches it
  if (permitted('webRequest') && chrome.webRequest) {
    const requestEvent = function (name) {
      const subscriptions = new Map() // fn -> subscription id
      return {
        addListener: function (fn, filter, extraInfoSpec) {
          if (typeof fn !== 'function' || subscriptions.has(fn)) return
          const spec = [].concat(extraInfoSpec || [])
          subscriptions.set(fn, null)
          ask('webRequest.addListener', [name, filter, spec]).then(function (subscription) {
            if (!subscriptions.has(fn)) {
              ask('webRequest.removeListener', [subscription]).catch(() => {})
              return
            }
            subscriptions.set(fn, subscription)
            kit.webRequest.set(subscription, { fn, async: spec.includes('asyncBlocking') })
          }, function (e) {
            subscriptions.delete(fn)
            console.error('webRequest.' + name + '.addListener: ' + e.message)
          })
        },
        removeListener: function (fn) {
          const subscription = subscriptions.get(fn)
          subscriptions.delete(fn)
          if (subscription) {
            kit.webRequest.delete(subscription)
            ask('webRequest.removeListener', [subscription]).catch(() => {})
          }
        },
        hasListener: fn => subscriptions.has(fn),
        hasListeners: () => subscriptions.size > 0
      }
    }
    fill(chrome.webRequest, Object.assign(
      Object.fromEntries(['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred'].map(n => [n, requestEvent(n)])),
      {
        onActionIgnored: event('webRequest.onActionIgnored'),
        handlerBehaviorChanged: method('webRequest.handlerBehaviorChanged'),
        MAX_HANDLER_BEHAVIOR_CHANGED_CALLS_PER_10_MINUTES: 20,
        ResourceType: { MAIN_FRAME: 'main_frame', SUB_FRAME: 'sub_frame', STYLESHEET: 'stylesheet', SCRIPT: 'script', IMAGE: 'image', FONT: 'font', OBJECT: 'object', XMLHTTPREQUEST: 'xmlhttprequest', PING: 'ping', CSP_REPORT: 'csp_report', MEDIA: 'media', WEBSOCKET: 'websocket', WEBBUNDLE: 'webbundle', OTHER: 'other' },
        OnBeforeRequestOptions: { BLOCKING: 'blocking', REQUEST_BODY: 'requestBody', EXTRA_HEADERS: 'extraHeaders' },
        OnBeforeSendHeadersOptions: { REQUEST_HEADERS: 'requestHeaders', BLOCKING: 'blocking', EXTRA_HEADERS: 'extraHeaders' },
        OnHeadersReceivedOptions: { BLOCKING: 'blocking', RESPONSE_HEADERS: 'responseHeaders', EXTRA_HEADERS: 'extraHeaders' },
        OnAuthRequiredOptions: { RESPONSE_HEADERS: 'responseHeaders', BLOCKING: 'blocking', ASYNC_BLOCKING: 'asyncBlocking', EXTRA_HEADERS: 'extraHeaders' }
      }
    ))
  }
}
