/*
Chrome's webRequest for extensions (electron-chrome-extensions has only an onHeadersReceived that never fires).
Electron lets a session have one listener per event, and Mini has some of its own (main/filtering.js's
onBeforeRequest, main/UASwitcher.js's onBeforeSendHeaders, main/download.js's onHeadersReceived and
onBeforeRedirect), so each of those tells this file what it sees (observe), and this file listens itself for the
rest (onSendHeaders, onResponseStarted, onCompleted, onErrorOccurred).

An extension's listener subscribes with its filter (js/preload/extensionStandIns.js), and only the requests it
matches, on hosts the extension has access to, go to it. Watching only: as in Chrome since Manifest V3, an
extension changes requests with declarativeNetRequest (Electron's own), not here. Except onAuthRequired, which
answers a site's or a proxy's sign-in (webRequestAuthProvider: a proxy extension's credentials) before Mini asks.
*/
const extensionWebRequest = {
  subscriptions: new Map(), // id -> { extensionId, event, filter, spec, worker, frame }
  lastId: 0,
  observers: new Set(), // sessions listened to
  types: { mainFrame: 'main_frame', subFrame: 'sub_frame', xhr: 'xmlhttprequest', cspReport: 'csp_report', webSocket: 'websocket' },

  alive: function (sub) {
    try {
      if (sub.worker) return !sub.worker.isDestroyed()
      return !!sub.frame && !sub.frame.isDestroyed() && sub.frame.url.startsWith('chrome-extension://' + sub.extensionId + '/')
    } catch (e) {
      return false
    }
  },
  send: function (sub, args) {
    try {
      if (sub.worker) sub.worker.send('miniExtensionEvent', 'webRequest.miniDispatch', args)
      else sub.frame.send('miniExtensionEvent', 'webRequest.miniDispatch', args)
    } catch (e) {}
  },
  // the extension may see this address (its host permissions)
  hostAllowed: function (extensionId, url) {
    const extension = extensionAPI.loaded().get(extensionId)
    if (!extension) return false
    const manifest = extension.manifest || {}
    const patterns = [].concat(manifest.host_permissions || [], manifest.optional_host_permissions || [], (manifest.manifest_version === 2 ? manifest.permissions : []) || [])
      .filter(p => typeof p === 'string' && (p === '<all_urls>' || p.includes('://')))
    return patterns.some(p => extensionSystem.patternMatches(p, url))
  },
  matches: function (sub, details) {
    const filter = sub.filter || {}
    if (Array.isArray(filter.types) && filter.types.length && !filter.types.includes(details.type)) return false
    if (Number.isInteger(filter.tabId) && filter.tabId !== details.tabId) return false
    if (Number.isInteger(filter.windowId) && filter.windowId !== details.windowId) return false
    const urls = Array.isArray(filter.urls) ? filter.urls : []
    if (!urls.some(p => extensionSystem.patternMatches(p, details.url))) return false
    return extensionWebRequest.hostAllowed(sub.extensionId, details.url)
  },
  headers: function (object) {
    if (!object) return undefined
    const list = []
    for (const name of Object.keys(object)) {
      for (const value of [].concat(object[name])) list.push({ name, value: String(value) })
    }
    return list
  },
  // Electron's details, as Chrome's
  details: function (event, d) {
    let tabId = -1
    let windowId = -1
    let frameId = -1
    let parentFrameId = -1
    try {
      const contents = d.webContents || (d.webContentsId ? webContents.fromId(d.webContentsId) : null)
      if (contents && getTabIDFromWebContents(contents)) {
        tabId = contents.id
        const win = windows.windowFromContents(contents)
        if (win && win.win) windowId = win.win.id
      }
      if (d.frame) {
        frameId = d.frame === (contents && contents.mainFrame) ? 0 : d.frame.frameTreeNodeId
        parentFrameId = d.frame.parent ? (d.frame.parent === contents.mainFrame ? 0 : d.frame.parent.frameTreeNodeId) : -1
      } else if (d.resourceType === 'mainFrame') {
        frameId = 0
      }
    } catch (e) {}
    const out = {
      requestId: String(d.id),
      url: d.url,
      method: d.method,
      frameId,
      parentFrameId,
      tabId,
      windowId,
      type: extensionWebRequest.types[d.resourceType] || String(d.resourceType || 'other').toLowerCase(),
      timeStamp: d.timestamp || Date.now(),
      initiator: d.referrer ? (function () { try { return new URL(d.referrer).origin } catch (e) { return undefined } })() : undefined
    }
    if (event === 'onBeforeSendHeaders' || event === 'onSendHeaders') out.requestHeaders = extensionWebRequest.headers(d.requestHeaders)
    if (d.responseHeaders) out.responseHeaders = extensionWebRequest.headers(d.responseHeaders)
    if (d.statusCode !== undefined) {
      out.statusCode = d.statusCode
      out.statusLine = d.statusLine
    }
    if (d.fromCache !== undefined) out.fromCache = d.fromCache
    if (d.ip) out.ip = d.ip
    if (d.redirectURL) out.redirectUrl = d.redirectURL
    if (d.error) out.error = d.error
    if (event === 'onBeforeRequest' && d.uploadData) {
      out.requestBody = { raw: d.uploadData.filter(u => u.bytes).map(u => ({ bytes: u.bytes })) }
    }
    return out
  },
  // what Mini's own listeners, and this file's, have seen
  observe: function (event, d) {
    if (!extensionWebRequest.subscriptions.size) return
    let details = null
    for (const [id, sub] of extensionWebRequest.subscriptions) {
      if (sub.event !== event) continue
      if (!extensionWebRequest.alive(sub)) {
        extensionWebRequest.subscriptions.delete(id)
        continue
      }
      if (!details) details = extensionWebRequest.details(event, d)
      if (!extensionWebRequest.matches(sub, details)) continue
      extensionWebRequest.send(sub, [id, details])
    }
  },
  listen: function (ses) {
    if (extensionWebRequest.observers.has(ses)) return
    extensionWebRequest.observers.add(ses)
    const all = { urls: ['<all_urls>'] }
    ses.webRequest.onSendHeaders(all, d => extensionWebRequest.observe('onSendHeaders', d))
    ses.webRequest.onResponseStarted(all, d => extensionWebRequest.observe('onResponseStarted', d))
    ses.webRequest.onCompleted(all, d => extensionWebRequest.observe('onCompleted', d))
    ses.webRequest.onErrorOccurred(all, d => extensionWebRequest.observe('onErrorOccurred', d))
  },
  /*
  A sign-in a site or a proxy asks for, put to the extensions answering it (onAuthRequired, with blocking or
  asyncBlocking): the first to give credentials, or to cancel, decides. Null when none does.
  */
  authenticate: async function (contents, request, authInfo) {
    const subs = [...extensionWebRequest.subscriptions.entries()].filter(([id, sub]) => sub.event === 'onAuthRequired' && extensionWebRequest.alive(sub) &&
      [].concat(sub.spec || []).some(s => s === 'blocking' || s === 'asyncBlocking'))
    if (!subs.length) return null
    const details = extensionWebRequest.details('onAuthRequired', { id: 'auth-' + Date.now(), url: request.url, method: request.method || 'GET', webContents: contents, resourceType: 'mainFrame', referrer: request.referrer, statusCode: authInfo.isProxy ? 407 : 401 })
    details.isProxy = !!authInfo.isProxy
    details.scheme = authInfo.scheme
    details.realm = authInfo.realm
    details.challenger = { host: authInfo.host, port: authInfo.port }
    for (const [id, sub] of subs) {
      if (!authInfo.isProxy && !extensionWebRequest.matches(sub, details)) continue
      if (authInfo.isProxy && !(Array.isArray((sub.filter || {}).urls) && sub.filter.urls.some(p => extensionSystem.patternMatches(p, details.url)))) continue
      const answer = await new Promise(function (resolve) {
        const marker = extensionAPI.callback(resolve, { once: true, ttl: 60000, owner: sub.extensionId })
        setTimeout(() => resolve(undefined), 60000)
        extensionWebRequest.send(sub, [id, details, marker])
      })
      if (answer && (answer.cancel || answer.authCredentials)) return answer
    }
    return null
  }
}

extensionAPI.define('webRequest', 'webRequest', {
  addListener: function (ctx, event, filter, spec) {
    const events = ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred']
    if (!events.includes(event)) throw new Error('Unknown event')
    if (!filter || !Array.isArray(filter.urls)) throw new Error('A filter with urls is needed')
    if (event === 'onAuthRequired' && [].concat(spec || []).some(s => s === 'blocking' || s === 'asyncBlocking') &&
      !extensionAPI.permitted(ctx.extension, ['webRequestAuthProvider', 'webRequestBlocking'])) {
      throw new Error('You need to request webRequestAuthProvider permission to use \'blocking\' or \'asyncBlocking\' with onAuthRequired')
    }
    const id = ++extensionWebRequest.lastId
    extensionWebRequest.subscriptions.set(id, { extensionId: ctx.id, event, filter, spec, worker: ctx.worker, frame: ctx.frame })
    extensionWebRequest.listen(ctx.ses)
    return id
  },
  removeListener: function (ctx, id) {
    const sub = extensionWebRequest.subscriptions.get(id)
    if (sub && sub.extensionId === ctx.id) extensionWebRequest.subscriptions.delete(id)
  },
  handlerBehaviorChanged: function () {}
})
