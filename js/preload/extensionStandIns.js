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
- chrome.sidePanel, for Phantom only (SIDE_PANEL_EXTENSIONS): open puts the panel's page in Mini's side panel, a
  column at the window's right as Brave's (main/sidePanel.js, js/sidePanel.js); close takes it away. Any other
  extension finds no chrome.sidePanel, as in a browser without one, and keeps its own way.
*/
const { ipcRenderer, contextBridge } = require('electron')

/*
The extensions Mini's side panel is for: Phantom, whose panel is how it's used in Brave. Others keep their own
ways without one (Solflare, finding no chrome.sidePanel, opens its pop-up, as it's meant to). The same list is
in main/extensions.js (sidePanelExtensions), which checks it again.
*/
const SIDE_PANEL_EXTENSIONS = [
  'bfnaelmomeimhlpmgjnjophhpkkoljpa' // Phantom
]

const inWorker = process.type === 'service-worker'
const inPage = !inWorker && typeof location !== 'undefined' && location.protocol === 'chrome-extension:'

if ((inWorker || inPage) && contextBridge.executeInMainWorld) {
  contextBridge.exposeInMainWorld('__miniStandIns', {
    authFlow: (url, interactive) => ipcRenderer.invoke('miniIdentityAuthFlow', String(url || ''), !!interactive),
    sidePanel: (what, path) => ipcRenderer.invoke('miniSidePanel', String(what), String(path || ''))
  })
  // run in the extension's own world, as text: what it needs from here comes as arguments
  contextBridge.executeInMainWorld({
    args: [SIDE_PANEL_EXTENSIONS],
    func: function (sidePanelExtensions) {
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

      // only the extensions Mini's side panel is for (main/extensions.js, sidePanelExtensions)
      if (wants.has('sidePanel') && sidePanelExtensions.includes(id)) {
        const opened = event()
        const closed = event()
        const state = { behavior: { openPanelOnActionClick: false }, path: (manifest.side_panel && manifest.side_panel.default_path) || '', enabled: true, tabs: {} }
        define('sidePanel', {
          setPanelBehavior: function (behavior, ...rest) {
            return answer(rest, () => { state.behavior = Object.assign({}, state.behavior, behavior || {}) })
          },
          getPanelBehavior: function (...args) { return answer(args, () => Object.assign({}, state.behavior)) },
          setOptions: function (options, ...rest) {
            return answer(rest, function () {
              options = options || {}
              const into = options.tabId != null ? (state.tabs[options.tabId] = state.tabs[options.tabId] || {}) : state
              if (typeof options.path === 'string') into.path = options.path
              if (typeof options.enabled === 'boolean') into.enabled = options.enabled
            })
          },
          getOptions: function (options, ...rest) {
            return answer(rest, function () {
              const own = options && options.tabId != null ? state.tabs[options.tabId] || {} : {}
              return { path: own.path || state.path, enabled: own.enabled !== undefined ? own.enabled : state.enabled }
            })
          },
          // the panel's page, in Mini's side panel (main/sidePanel.js)
          open: function (options, ...rest) {
            return answer(rest, async function () {
              const own = options && options.tabId != null ? state.tabs[options.tabId] || {} : {}
              const path = own.path || state.path
              if (!path) throw new Error('No side panel to open')
              await plainly(bridge.sidePanel('open', path))
              opened.dispatch({ windowId: options && options.windowId, tabId: options && options.tabId, path })
            })
          },
          close: function (options, ...rest) {
            return answer(rest, async function () {
              await plainly(bridge.sidePanel('close'))
              closed.dispatch(options || {})
            })
          },
          onOpened: { addListener: opened.addListener, removeListener: opened.removeListener, hasListener: opened.hasListener },
          onClosed: { addListener: closed.addListener, removeListener: closed.removeListener, hasListener: closed.hasListener }
        })
      }

      // browser is chrome (all of it, the library's additions too, as they come)
      try {
        Object.defineProperty(globalThis, 'browser', { get: () => globalThis.chrome, set: function () {}, configurable: true, enumerable: true })
      } catch (e) {}
    }
  })
}
