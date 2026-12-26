/*
Extensions' user scripts (chrome.userScripts: a user script manager's, main/extensionSystem.js keeps them), run
in the pages they match as each starts: in a world of their own (USER_SCRIPT, each extension's, or each of its
named worlds), with the content security policy the extension gave that world, or in the page's own (MAIN). A
world the extension allowed messaging has chrome.runtime.sendMessage, to the extension's
runtime.onUserScriptMessage. And userScripts.execute's scripts, run when asked.
*/
;(function () {
  if (!/^(https?|file):/.test(window.location.href)) return

  // a world of its own for each extension's world, kept clear of Electron's and the page's
  const worldIds = new Map()
  const worldOf = function (extensionId, worldId, config) {
    const key = extensionId + '/' + (worldId || '')
    if (worldIds.has(key)) return worldIds.get(key)
    let hash = 0
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0
    const id = 5000 + (Math.abs(hash) % 50000)
    worldIds.set(key, id)
    try {
      electron.webFrame.setIsolatedWorldInfo(id, { securityOrigin: 'chrome-extension://' + extensionId, csp: config.csp || "script-src 'self' 'unsafe-eval' 'unsafe-inline'", name: 'userScripts' })
    } catch (e) {}
    if (config.messaging) {
      try {
        electron.contextBridge.exposeInIsolatedWorld(id, '__miniUserScriptBridge', {
          send: (message) => ipc.invoke('miniExtensionUserScriptMessage', extensionId, message)
        })
        electron.webFrame.executeJavaScriptInIsolatedWorld(id, [{
          code: '(' + function (extensionId) {
            const bridge = globalThis.__miniUserScriptBridge
            try { delete globalThis.__miniUserScriptBridge } catch (e) {}
            const chrome = globalThis.chrome = globalThis.chrome || {}
            chrome.runtime = chrome.runtime || {}
            chrome.runtime.id = extensionId
            chrome.runtime.sendMessage = function (...args) {
              const callback = typeof args[args.length - 1] === 'function' ? args.pop() : null
              // (extensionId?, message, options?): only to its own extension
              const message = args.length > 1 && typeof args[0] === 'string' ? args[1] : args[0]
              const result = bridge.send(message)
              if (!callback) return result
              result.then(callback, () => callback())
            }
          }.toString() + ')(' + JSON.stringify(extensionId) + ')'
        }]).catch(() => {})
      } catch (e) {}
    }
    return id
  }

  const run = function (script) {
    if (script.world === 'MAIN') return electron.webFrame.executeJavaScript(script.code)
    const world = worldOf(script.extensionId, script.worldId, script.worldConfig || {})
    return electron.webFrame.executeJavaScriptInIsolatedWorld(world, [{ code: script.code }])
  }
  const runSafely = function (script) {
    try {
      Promise.resolve(run(script)).catch(e => console.warn('user script failed', e))
    } catch (e) {
      console.warn('user script failed', e)
    }
  }

  let scripts = []
  try {
    scripts = ipc.sendSync('miniExtensionUserScriptsFor', window.location.href, process.isMainFrame) || []
  } catch (e) {}
  if (scripts.length) {
    scripts.filter(s => s.runAt === 'document_start').forEach(runSafely)
    const atEnd = scripts.filter(s => s.runAt === 'document_end')
    const atIdle = scripts.filter(s => s.runAt !== 'document_start' && s.runAt !== 'document_end')
    window.addEventListener('DOMContentLoaded', function () {
      atEnd.forEach(runSafely)
      // idle: once the page has loaded, or a little after its content, as Chrome has it
      let ran = false
      const idle = function () {
        if (ran) return
        ran = true
        atIdle.forEach(runSafely)
      }
      window.addEventListener('load', idle, { once: true })
      setTimeout(idle, 200)
    }, { once: true })
  }

  // userScripts.execute
  ipc.on('miniExtensionUserScriptRun', function (e, request) {
    if (!request) return
    Promise.resolve().then(() => run(request)).then(function (value) {
      let plain
      try {
        plain = JSON.parse(JSON.stringify(value === undefined ? null : value))
      } catch (err) {
        plain = null
      }
      ipc.send('miniExtensionUserScriptDone', request.callback, { value: plain })
    }, function (err) {
      ipc.send('miniExtensionUserScriptDone', request.callback, { error: String((err && err.message) || err) })
    })
  })
})()
