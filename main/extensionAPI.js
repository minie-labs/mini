/*
Chrome's extension APIs that neither Electron nor electron-chrome-extensions has, answered here for extensions'
workers and pages (js/preload/extensionStandIns.js puts them in the extension's chrome, and calls here). The
APIs themselves are in main/extensionTabs.js, main/extensionPlaces.js and main/extensionSystem.js, each
registered with extensionAPI.define.

  extensionAPI.define(namespace, permission, { method: async function (ctx, ...args) {} })
    ctx: { ses, id (the extension's), extension, sender (its page's webContents, or null for its worker),
           frame, worker }. A permission of null: any extension may call it; else the extension must ask for it
    in its manifest (permissions or optional_permissions), as Chrome requires.
  extensionAPI.emit(id, 'namespace.onEvent', [args], { ses }) — to that extension's worker and pages
  extensionAPI.emitAll('namespace.onEvent', [args], permission) — to every extension asking for permission
  extensionAPI.callback(fn) — a function for a listener to call (omnibox.onInputChanged's suggest,
    ttsEngine.onSpeak's sendTtsEvent): put among an event's arguments, the listener gets a function, and
    calling it calls fn here
  extensionAPI.ask(id, 'namespace.onEvent', reply => [args, reply]) — the worker woken first if it has
    stopped (as Chrome starts it for an event it listens for), and the first reply comes back

An answer goes back as { value } or { error } (miniExtensions.answerPlainly): Electron's own wrapping of a thrown
error ("Error invoking remote method…") isn't what extensions look for. A call from a page is told apart by its
frame's address (chrome-extension://<id>/), a worker's by its scope, so no page can call as an extension.
*/
const extensionAPI = {
  handlers: Object.create(null), // 'namespace.method' -> { permission, fn }
  workers: new Map(), // extension id -> Set of ServiceWorkerMain, running
  callbacks: new Map(), // callback id -> { fn, timer }
  lastCallback: 0,

  define: function (namespace, permission, methods) {
    for (const name of Object.keys(methods)) {
      extensionAPI.handlers[namespace + '.' + name] = { permission, fn: methods[name] }
    }
  },

  extension: function (ses, id) {
    try {
      return (ses.extensions || ses).getExtension(id) || null
    } catch (e) {
      return null
    }
  },
  // what the extension asks for in its manifest (an optional permission counts: Chrome would ask the user,
  // permissions.request, and Mini grants what's asked for once the extension is added)
  permissions: function (extension) {
    const manifest = (extension && extension.manifest) || {}
    const list = [].concat(manifest.permissions || [], manifest.optional_permissions || [])
    return new Set(list.filter(p => typeof p === 'string'))
  },
  permitted: function (extension, permission) {
    if (!permission) return true
    if (!extension) return false
    const manifest = extension.manifest || {}
    // the omnibox is a manifest key, not a permission
    if (permission === 'omnibox') return !!(manifest.omnibox && manifest.omnibox.keyword)
    return [].concat(permission).some(p => extensionAPI.permissions(extension).has(p))
  },

  call: async function (ctx, name, args) {
    const handler = extensionAPI.handlers[name]
    if (!handler) throw new Error('chrome.' + name + ' isn\'t available')
    if (!extensionAPI.permitted(ctx.extension, handler.permission)) {
      throw new Error('This extension hasn\'t the ' + [].concat(handler.permission).join(' or ') + ' permission')
    }
    return handler.fn(ctx, ...(Array.isArray(args) ? args : []))
  },
  answer: function (ctx, name, args) {
    return miniExtensions.answerPlainly(extensionAPI.call(ctx, name, args))
  },

  // ---- reaching the extensions ----

  // every session extensions are loaded in (the shared one, and signed-out tasks')
  sessions: function () {
    const found = new Set()
    if (miniExtensions.ses) found.add(miniExtensions.ses)
    for (const contents of webContents.getAllWebContents()) {
      try {
        if (contents.session && contents.session.isPersistent() && contents.session !== session.defaultSession) found.add(contents.session)
      } catch (e) {}
    }
    return Array.from(found)
  },
  // the frames showing one of the extension's pages (its pop-up, its tabs, its side panel, its offscreen page)
  framesOf: function (id, ses) {
    const prefix = 'chrome-extension://' + id + '/'
    const frames = []
    for (const contents of webContents.getAllWebContents()) {
      if (contents.isDestroyed() || (ses && contents.session !== ses)) continue
      let all = []
      try {
        all = contents.mainFrame.framesInSubtree
      } catch (e) {
        continue
      }
      for (const frame of all) {
        try {
          if (frame.url && frame.url.startsWith(prefix)) frames.push(frame)
        } catch (e) {}
      }
    }
    return frames
  },
  emit: function (id, event, args = [], options = {}) {
    for (const worker of extensionAPI.workers.get(id) || []) {
      try {
        if (!worker.isDestroyed() && (!options.ses || worker.session === options.ses)) worker.send('miniExtensionEvent', event, args)
      } catch (e) {}
    }
    for (const frame of extensionAPI.framesOf(id, options.ses)) {
      try {
        frame.send('miniExtensionEvent', event, args)
      } catch (e) {}
    }
  },
  // the extensions loaded, by id, with what they ask for
  loaded: function () {
    const found = new Map()
    for (const ses of extensionAPI.sessions()) {
      let all = []
      try {
        all = (ses.extensions || ses).getAllExtensions()
      } catch (e) {}
      for (const extension of all) {
        if (!found.has(extension.id)) found.set(extension.id, extension)
      }
    }
    return found
  },
  emitAll: function (event, args = [], permission = null) {
    for (const [id, extension] of extensionAPI.loaded()) {
      if (extensionAPI.permitted(extension, permission)) extensionAPI.emit(id, event, args)
    }
  },
  // kept until called once (once: true) or for a while; only its owner (an extension's id, or a page's
  // 'contents:<id>') may call it
  callback: function (fn, options = {}) {
    const id = ++extensionAPI.lastCallback
    const timer = setTimeout(() => extensionAPI.callbacks.delete(id), options.ttl || 10 * 60 * 1000)
    extensionAPI.callbacks.set(id, { fn, timer, once: !!options.once, owner: options.owner || null })
    return { __miniCallback: id }
  },
  runCallback: function (id, args, from) {
    const entry = extensionAPI.callbacks.get(id)
    if (!entry || !entry.owner || entry.owner !== from) return
    if (entry.once) {
      clearTimeout(entry.timer)
      extensionAPI.callbacks.delete(id)
    }
    try {
      entry.fn(...(Array.isArray(args) ? args : []))
    } catch (e) {
      console.warn('extension callback', e.message)
    }
  },
  /*
  As emit, but woken first if its worker has stopped (Chrome starts an extension's worker for an event it
  listens for: an address typed into the omnibox, a message from its user script), and the first reply comes
  back (undefined once none has in time).
  */
  ask: async function (id, event, makeArgs, timeout = 5000) {
    await extensionAPI.wake(id)
    return new Promise(function (resolve) {
      let marker = null
      const timer = setTimeout(function () {
        if (marker) extensionAPI.callbacks.delete(marker.__miniCallback)
        resolve(undefined)
      }, timeout)
      marker = extensionAPI.callback(function (value) {
        clearTimeout(timer)
        resolve(value)
      }, { once: true, ttl: timeout + 1000, owner: id })
      extensionAPI.emit(id, event, makeArgs(marker))
    })
  },
  wake: async function (id) {
    if ((extensionAPI.workers.get(id) || new Set()).size > 0) return
    const ses = miniExtensions.ses
    const extension = ses && extensionAPI.extension(ses, id)
    if (!extension || !extension.manifest.background || !extension.manifest.background.service_worker) return
    await ses.serviceWorkers.startWorkerForScope('chrome-extension://' + id + '/').catch(() => {})
    // running, and its listeners added
    for (let i = 0; i < 40 && !(extensionAPI.workers.get(id) || new Set()).size; i++) {
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    await new Promise(resolve => setTimeout(resolve, 150))
  },

  // ---- the extensions' workers, as they run ----

  watchWorkers: function (ses) {
    ses.serviceWorkers.on('running-status-changed', function ({ runningStatus, versionId }) {
      const worker = ses.serviceWorkers.getWorkerFromVersionID(versionId)
      const m = worker && /^chrome-extension:\/\/([a-p]{32})\//.exec(worker.scope || '')
      if (!m) {
        // gone: taken out of whichever extension's it was
        if (runningStatus === 'stopped' || runningStatus === 'stopping') {
          for (const set of extensionAPI.workers.values()) {
            for (const w of set) if (w.versionId === versionId || w.isDestroyed()) set.delete(w)
          }
        }
        return
      }
      const id = m[1]
      if (runningStatus === 'starting') {
        worker.ipc.removeHandler('miniExtensionAPI')
        worker.ipc.handle('miniExtensionAPI', function (e, name, args) {
          const extension = extensionAPI.extension(ses, id)
          return extensionAPI.answer({ ses, id, extension, sender: null, frame: null, worker }, String(name), args)
        })
        worker.ipc.removeAllListeners('miniExtensionCallback')
        worker.ipc.on('miniExtensionCallback', (e, callbackId, args) => extensionAPI.runCallback(callbackId, args, id))
      } else if (runningStatus === 'running') {
        if (!extensionAPI.workers.has(id)) extensionAPI.workers.set(id, new Set())
        extensionAPI.workers.get(id).add(worker)
      } else if (runningStatus === 'stopping' || runningStatus === 'stopped') {
        const set = extensionAPI.workers.get(id)
        if (set) set.delete(worker)
      }
    })
  }
}

// from an extension's own page (its pop-up, a tab of its, its side panel, its offscreen page)
ipc.handle('miniExtensionAPI', function (e, name, args) {
  const m = /^chrome-extension:\/\/([a-p]{32})\//.exec((e.senderFrame && e.senderFrame.url) || '')
  if (!m) return { error: 'Only an extension can ask for this' }
  const ses = e.sender.session
  const extension = extensionAPI.extension(ses, m[1])
  if (!extension) return { error: 'No such extension' }
  return extensionAPI.answer({ ses, id: m[1], extension, sender: e.sender, frame: e.senderFrame, worker: null }, String(name), args)
})
ipc.on('miniExtensionCallback', function (e, callbackId, args) {
  const m = /^chrome-extension:\/\/([a-p]{32})\//.exec((e.senderFrame && e.senderFrame.url) || '')
  if (m) extensionAPI.runCallback(callbackId, args, m[1])
})
