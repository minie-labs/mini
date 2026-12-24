/*
Chrome's extension APIs that Electron doesn't have, stood in for, in every extension's background service worker
and its own pages (main/extensions.js registers it, before electron-chrome-extensions' preload, which freezes
chrome once it has added its APIs to it). Without them, an extension that touches one as it starts stops there:
Phantom reads chrome.identity.getRedirectURL as its worker starts, the worker fails to register, and the wallet
never runs.

- browser: Chromium makes a browser object of its own for extensions, of the APIs Electron has itself only
  (no commands, windows, contextMenus, notifications…, which the library adds to chrome). An extension built
  with webextension-polyfill uses a browser it finds, so Solflare's browser.commands.update threw as it
  started. As in Chrome, browser is chrome.
- chrome.identity (for an extension that asks for it): getRedirectURL, and launchWebAuthFlow in a sign-in window
  of Mini's, which ends at the extension's own https://<id>.chromiumapp.org/ address (main/extensions.js).
  getAuthToken, Chrome's own Google sign-in, can't be had outside Chrome: it says so.

There's no chrome.sidePanel: an extension finds none, as in a browser without a side panel, and uses its pop-up
(Phantom and Solflare check for it first).
*/
const { ipcRenderer, contextBridge } = require('electron')

const inWorker = process.type === 'service-worker'
const inPage = !inWorker && typeof location !== 'undefined' && location.protocol === 'chrome-extension:'

if ((inWorker || inPage) && contextBridge.executeInMainWorld) {
  contextBridge.exposeInMainWorld('__miniStandIns', {
    authFlow: (url, interactive) => ipcRenderer.invoke('miniIdentityAuthFlow', String(url || ''), !!interactive)
  })
  // run in the extension's own world (as text: it sees nothing of this file's)
  contextBridge.executeInMainWorld({
    func: function () {
      const chrome = globalThis.chrome
      const bridge = globalThis.__miniStandIns
      try { delete globalThis.__miniStandIns } catch (e) {}
      if (!chrome || !chrome.runtime || !chrome.runtime.id) return
      const id = chrome.runtime.id
      let manifest = {}
      try { manifest = chrome.runtime.getManifest() || {} } catch (e) {}
      const wants = new Set([].concat(manifest.permissions || [], manifest.optional_permissions || []))

      // an API call answered by a promise, or by a callback when one is given (as Chrome's)
      const answer = function (args, work) {
        const callback = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null
        const result = Promise.resolve().then(work)
        if (!callback) return result
        result.then(value => callback(value), e => { console.warn(e && e.message ? e.message : e); callback() })
      }
      const event = function () {
        const heard = []
        return {
          addListener: fn => { if (typeof fn === 'function' && !heard.includes(fn)) heard.push(fn) },
          removeListener: fn => { const i = heard.indexOf(fn); if (i !== -1) heard.splice(i, 1) },
          hasListener: fn => heard.includes(fn),
          hasListeners: () => heard.length > 0,
          dispatch: (...a) => heard.slice().forEach(fn => { try { fn(...a) } catch (e) { console.error(e) } })
        }
      }
      // the main process's answer: { value } or { error }, as Chrome's words
      const plainly = async function (asked) {
        const answer = await asked
        if (answer && answer.error) throw new Error(answer.error)
        return answer ? answer.value : undefined
      }
      const define = function (name, value) {
        if (chrome[name]) return
        try {
          Object.defineProperty(chrome, name, { value, enumerable: true, configurable: true })
        } catch (e) {}
      }

      if (wants.has('identity')) {
        const signInChanged = event()
        define('identity', {
          getRedirectURL: function (path) {
            return 'https://' + id + '.chromiumapp.org/' + String(path || '').replace(/^\//, '')
          },
          launchWebAuthFlow: function (details, ...rest) {
            return answer(rest, function () {
              if (!details || !details.url) throw new Error('A URL is needed')
              return plainly(bridge.authFlow(details.url, details.interactive))
            })
          },
          getAuthToken: function (...args) {
            return answer(args, function () {
              throw new Error('Signing in with the browser\'s Google account isn\'t available in Mini')
            })
          },
          removeCachedAuthToken: function (...args) { return answer(args, () => undefined) },
          clearAllCachedAuthTokens: function (...args) { return answer(args, () => undefined) },
          getAccounts: function (...args) { return answer(args, () => []) },
          getProfileUserInfo: function (...args) { return answer(args.filter(a => typeof a === 'function'), () => ({ email: '', id: '' })) },
          onSignInChanged: { addListener: signInChanged.addListener, removeListener: signInChanged.removeListener, hasListener: signInChanged.hasListener }
        })
      }

      // browser is chrome (all of it, the library's additions too, as they come)
      try {
        Object.defineProperty(globalThis, 'browser', { get: () => globalThis.chrome, set: function () {}, configurable: true, enumerable: true })
      } catch (e) {}
    }
  })
}
