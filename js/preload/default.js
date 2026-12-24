/* imports common modules */

var electron = require('electron')
var ipc = electron.ipcRenderer

/*
The page's window is as wide as the page. Mini's tabs down the side are part of the window but not of
the page, and with them shown, window.outerWidth (the whole window) was wider than innerWidth (the page)
by the column's width. Sites read outerWidth / innerWidth as the browser's zoom (Google's do: Gmail, the
sign-in page): 1180 / 948 looked like a page zoomed to 124%, and they laid themselves out for that,
dropping to their compact layouts. In Chrome the two only differ by what's above the page (the toolbar),
which stays so here too; only the width is the page's. Set in the page's own world before its scripts
run, and only for the page itself (a frame's outerWidth is its window's, as everywhere).
*/
/*
Google's sign-in sees Firefox, as its requests say (main/UASwitcher.js): it refuses browsers built on
Electron, and lets Firefox in only when the page's scripts agree. In the page's own world, before its
scripts run. Not with a user agent of your own (Settings).
*/
var signInAs = /^https:\/\/accounts\.(google|youtube)\.com\//.test(window.location.href) ? ipc.sendSync('firefoxUA') : null
if (signInAs) {
  try {
    electron.contextBridge.executeInMainWorld({
      func: function (ua) {
        // each read through the browser's own getter (a Proxy of it), so it reads as built in, as Firefox's are
        var nav = Navigator.prototype
        var native = Object.getOwnPropertyDescriptor(nav, 'userAgent').get
        var define = function (name, value) {
          try {
            var own = Object.getOwnPropertyDescriptor(nav, name)
            var getter = new Proxy((own && own.get) || native, { apply: function () { return value } })
            Object.defineProperty(nav, name, { configurable: true, enumerable: true, get: getter })
          } catch (e) {}
        }
        define('userAgent', ua)
        define('appVersion', '5.0 (Macintosh)')
        define('vendor', '')
        // Firefox has neither
        try { delete nav.userAgentData } catch (e) {}
        try { delete window.chrome } catch (e) {}
        define('oscpu', 'Intel Mac OS X 10.15')
        define('buildID', '20181001000000')
        define('productSub', '20100101')
      },
      args: [signInAs]
    })
  } catch (e) {}
}

/*
Picture-in-picture for Google Meet, as Chrome has it: Meet's "Open picture-in-picture" asks for a Document
Picture-in-Picture window (documentPictureInPicture.requestWindow) and moves its call into it. Chromium has
the API, but Electron never makes its window ("Internal error: no window"), so Meet's button did nothing.
Put in its place here, in the page's own world before Meet's scripts run: the
window is a pop-up of the page's own (same origin, empty), which Mini opens as a small window that floats
over every other (main/miniDocumentPip.js). Meet only, for now: other sites may want more of the API.
*/
if (process.isMainFrame && window.location.origin === 'https://meet.google.com') {
  try {
    electron.contextBridge.executeInMainWorld({
      func: function (frameName) {
        // of the same kind as Chromium's own (instanceof DocumentPictureInPicture), with its methods replaced
        var Kind = window.DocumentPictureInPicture
        var api = Kind ? Object.create(Kind.prototype) : new EventTarget()
        var events = new EventTarget()
        api.addEventListener = events.addEventListener.bind(events)
        api.removeEventListener = events.removeEventListener.bind(events)
        api.dispatchEvent = events.dispatchEvent.bind(events)
        var current = null
        var onenter = null
        var open = function () { return current && !current.closed ? current : null }
        Object.defineProperty(api, 'window', { get: open })
        Object.defineProperty(api, 'onenter', {
          get: function () { return onenter },
          set: function (fn) {
            if (onenter) api.removeEventListener('enter', onenter)
            onenter = typeof fn === 'function' ? fn : null
            if (onenter) api.addEventListener('enter', onenter)
          }
        })
        api.requestWindow = function (options) {
          options = options || {}
          // as Chrome: only on a click or key press, and one window at a time (a second replaces the first)
          if (navigator.userActivation && !navigator.userActivation.isActive) {
            return Promise.reject(new DOMException('Document Picture-in-Picture requires user activation', 'NotAllowedError'))
          }
          if (open()) open().close()
          var width = Math.round(Number(options.width) || 0)
          var height = Math.round(Number(options.height) || 0)
          var features = 'popup' + (width > 0 ? ',width=' + width : '') + (height > 0 ? ',height=' + height : '')
          var win = window.open('', frameName, features)
          if (!win) {
            return Promise.reject(new DOMException('The picture-in-picture window could not be opened', 'NotAllowedError'))
          }
          current = win
          try { win.document.title = document.title } catch (e) {}
          var event = new Event('enter')
          Object.defineProperty(event, 'window', { value: win })
          api.dispatchEvent(event)
          return Promise.resolve(win)
        }
        Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, enumerable: true, value: api })
      },
      args: ['mini-document-pip']
    })
  } catch (e) {}
}

/*
Google Chrome among the browser's brands (navigator.userAgentData) on the Chrome Web Store, or it says to
switch to Chrome; its requests say the same (main/UASwitcher.js). In the page's own world, before its
scripts run.
*/
if (process.isMainFrame && window.location.href.startsWith('https://chromewebstore.google.com/')) {
  try {
    electron.contextBridge.executeInMainWorld({
      func: function () {
    try {
      var real = navigator.userAgentData
      if (real && !real.brands.some(function (b) { return b.brand === 'Google Chrome' })) {
        var version = (real.brands.find(function (b) { return b.brand === 'Chromium' }) || { version: '0' }).version
        var brands = real.brands.concat([{ brand: 'Google Chrome', version: version }])
        var data = Object.create(Object.getPrototypeOf(real))
        Object.defineProperty(data, 'brands', { get: function () { return brands } })
        Object.defineProperty(data, 'mobile', { get: function () { return real.mobile } })
        Object.defineProperty(data, 'platform', { get: function () { return real.platform } })
        data.getHighEntropyValues = function (hints) {
          return real.getHighEntropyValues(hints).then(function (v) {
            if (v.fullVersionList) v.fullVersionList = v.fullVersionList.concat([{ brand: 'Google Chrome', version: v.uaFullVersion || version }])
            v.brands = brands
            return v
          })
        }
        data.toJSON = function () { return { brands: brands, mobile: real.mobile, platform: real.platform } }
        Object.defineProperty(Navigator.prototype, 'userAgentData', { configurable: true, get: function () { return data } })
      }
    } catch (e) {}
      }
    })
  } catch (e) {}
}

/*
The Chrome Web Store, for Settings > Extensions (main/extensions.js): its page looks for window.chrome, as
every Chrome page has; Mini's pages haven't one, so electron-chrome-web-store's own preload couldn't hang
the store's API (webstorePrivate) on it, and the store said to switch to Chrome. Made here, before the
store's scripts run; and the API hung on it if that preload has already run.
*/
if (process.isMainFrame && window.location.href.startsWith('https://chromewebstore.google.com')) {
  // synchronously, in the page's own world, before any of the page's scripts run (asynchronously, a
  // cached store page could check before it was in place, and grey its Add button out)
  try {
    electron.contextBridge.executeInMainWorld({
      func: function () {
    /*
    window.chrome, whichever object it is (Chromium puts in one of its own a moment into the page, over
    any made before), always has the store's API on it when it's read: the store looks for it as it
    starts, and says to switch to Chrome if it isn't there.
    */
    var attach = function (o) {
      if (o && typeof o === 'object' && window.electronWebstore && o.webstorePrivate !== window.electronWebstore) {
        try {
          o.webstorePrivate = window.electronWebstore
          o.runtime = Object.assign(o.runtime || {}, window.electronRuntime || {})
          o.management = Object.assign(o.management || {}, window.electronManagement || {})
        } catch (e) {}
      }
      return o
    }
    var current = window.chrome || {}
    try {
      Object.defineProperty(window, 'chrome', {
        configurable: true,
        enumerable: true,
        get: function () { return attach(current) },
        set: function (value) { current = value }
      })
    } catch (e) {}
      }
    })
  } catch (e) {
    console.warn('store hook', e)
  }
}

if (process.isMainFrame) {
  try {
    electron.contextBridge.executeInMainWorld({
      func: function () {
        var innerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth') || Object.getOwnPropertyDescriptor(Window.prototype, 'innerWidth')
        var readInner = innerWidth && innerWidth.get ? innerWidth.get.bind(window) : function () { return window.innerWidth }
        var outerWidth = function () { return readInner() }
        Object.defineProperty(outerWidth, 'name', { value: 'get outerWidth' })
        Object.defineProperty(window, 'outerWidth', { configurable: true, enumerable: true, get: outerWidth, set: function () {} })
      }
    })
  } catch (e) {}
}

var propertiesToClone = ['deltaX', 'deltaY', 'metaKey', 'ctrlKey', 'defaultPrevented', 'clientX', 'clientY']

function cloneEvent (e) {
  var obj = {}

  for (var i = 0; i < propertiesToClone.length; i++) {
    obj[propertiesToClone[i]] = e[propertiesToClone[i]]
  }
  return JSON.stringify(obj)
}

// workaround for Electron bug
setTimeout(function () {
  /*
  Used for pinch or mod+wheel zoom (js/webviewGestures.js); swiping back and forward is js/preload/swipe.js.
  Only those are sent on: ordinary scrolling is most wheel events, sixty or more a second, and sending
  each one to the main process kept busy the thread that hands input to pages. Passive, so scrolling never waits.
  */
  window.addEventListener('wheel', function (e) {
    if (e.ctrlKey || e.metaKey) {
      ipc.send('wheel-event', cloneEvent(e))
    }
  }, { passive: true })

  /*
  The pointer at the page's top or left edge, or leaving through one: with the tabs folded away,
  that brings them back (js/sidebar.js). Only the page itself, not its frames; and only a change
  is sent, never each movement. macOS keeps the window's outermost pixels for resizing, so
  "at the edge" is the last few pixels before it.
  */
  if (window.top === window) {
    var pointerEdge = null
    var edgeOf = function (x, y) {
      if (y <= 8) return 'top'
      if (x <= 6) return 'left'
      // the tabs can be down the right too
      if (x >= window.innerWidth - 7) return 'right'
      return null
    }
    // sent when it changes, and again now and then while the pointer stays at an edge: while the
    // browser UI was over the page (the task list, say) the page saw nothing, and may still think the
    // pointer is at the edge it was at before, which would otherwise never be announced again
    var lastEdgeSent = 0
    var setEdge = function (edge) {
      var now = Date.now()
      if (edge !== pointerEdge || (edge && now - lastEdgeSent > 250)) {
        pointerEdge = edge
        lastEdgeSent = now
        ipc.send('pointer-edge', edge)
      }
    }
    document.addEventListener('mousemove', function (e) {
      setEdge(edgeOf(e.clientX, e.clientY))
    }, { passive: true, capture: true })
    // (the page may not have its root element yet when this runs: then as soon as it has)
    var watchLeaving = function () {
      document.documentElement.addEventListener('mouseleave', function (e) {
        setEdge(edgeOf(e.clientX, e.clientY))
      }, { passive: true })
    }
    if (document.documentElement) {
      watchLeaving()
    } else {
      document.addEventListener('DOMContentLoaded', watchLeaving, { once: true })
    }
  }

  // a press in the page: in Split View, this page gets the keys (main/viewManager.js, js/splitView.js);
  // the pointer coming onto the page and leaving it: the split's controls over it (main/miniPaneControls.js)
  if (window.top === window) {
    window.addEventListener('mousedown', function () {
      ipc.send('page-pointerdown')
    }, { passive: true, capture: true })
    var hovering = false
    var setHover = function (on) {
      if (on !== hovering) {
        hovering = on
        ipc.send('page-hover', on)
      }
    }
    document.addEventListener('mouseover', function () { setHover(true) }, { passive: true, capture: true })
    document.addEventListener('mouseout', function (e) {
      if (!e.relatedTarget) setHover(false)
    }, { passive: true, capture: true })
    window.addEventListener('blur', function () {
      // the pointer may have left with the focus (another window), say so only if it's not over the page
      if (!document.hasFocus() && !document.querySelector(':hover')) setHover(false)
    })
  }

  // remembered to restore the scroll position later; sent once scrolling has stopped for a moment
  var scrollTimeout = null
  var lastScroll = 0

  window.addEventListener('scroll', function () {
    lastScroll = performance.now()
    if (scrollTimeout) {
      return
    }
    scrollTimeout = setTimeout(function check () {
      var idle = performance.now() - lastScroll
      if (idle < 200) {
        scrollTimeout = setTimeout(check, 200 - idle)
        return
      }
      scrollTimeout = null
      ipc.send('scroll-position-change', Math.round(window.scrollY))
    }, 200)
  }, { passive: true })
}, 0)

/* Used for picture in picture item in context menu */
ipc.on('getContextMenuData', function (event, data) {
  // check for video element to show picture-in-picture menu
  var hasVideo = Array.from(document.elementsFromPoint(data.x, data.y)).some(el => el.tagName === 'VIDEO')
  ipc.send('contextMenuData', { hasVideo })
})

/*
Block Element, from the page's menu: what was pressed on (the picture, for a picture's menu) is hidden now, and a
rule for it goes to the custom filters (js/webviewMenu.js, main/filtering.js), so it stays hidden on this site
wherever content blocking is on. The rule names it as plainly as it can: a picture by its address, else by its id,
else by the path down to it.
*/
function blockElementSelector (el) {
  const unique = sel => { try { return document.querySelectorAll(sel).length === 1 } catch (e) { return false } }
  const src = el.tagName === 'IMG' && el.getAttribute('src')
  if (src && src.length <= 400 && !/^(data|blob):/i.test(src)) {
    const sel = 'img[src="' + src.replace(/["\\]/g, '\\$&') + '"]'
    if (unique(sel)) return sel
  }
  const parts = []
  for (let node = el; node && node.nodeType === 1 && node !== document.documentElement; node = node.parentElement) {
    // an id that reads as a name, not one made up afresh each visit (digits in a run)
    if (node.id && /^[A-Za-z][\w-]*$/.test(node.id) && !/\d{3,}/.test(node.id) && unique('#' + CSS.escape(node.id))) {
      parts.unshift('#' + CSS.escape(node.id))
      break
    }
    let part = node.tagName.toLowerCase()
    const classes = Array.from(node.classList).filter(c => /^[A-Za-z_-][\w-]*$/.test(c) && !/\d{3,}/.test(c)).slice(0, 2)
    part += classes.map(c => '.' + CSS.escape(c)).join('')
    const parent = node.parentElement
    if (parent && Array.from(parent.children).filter(c => c.tagName === node.tagName).length > 1) {
      part += ':nth-of-type(' + (Array.from(parent.children).filter(c => c.tagName === node.tagName).indexOf(node) + 1) + ')'
    }
    parts.unshift(part)
    if (node === document.body || unique(parts.join(' > '))) break
  }
  return parts.join(' > ')
}

ipc.on('blockElement', function (event, data) {
  const stack = Array.from(document.elementsFromPoint(data.x, data.y))
  const el = (data.image && stack.find(e => e.tagName === 'IMG')) || stack[0]
  if (!el || el === document.body || el === document.documentElement) return
  const selector = blockElementSelector(el)
  if (!selector) return
  try {
    document.querySelectorAll(selector).forEach(e => e.style.setProperty('display', 'none', 'important'))
  } catch (e) {
    return
  }
  const host = location.hostname.replace(/^www\./i, '')
  ipc.send('blockElementRule', { rule: host + '##' + selector })
})

window.addEventListener('message', function (e) {
  if (!e.origin.startsWith('mini://')) {
    return
  }

  // Settings › General › Downloads › Change… (main/download.js asks for the folder)
  if (e.data?.message === 'chooseDownloadFolder') {
    ipc.send('chooseDownloadFolder')
  }

  if (e.data?.message === 'showCredentialList') {
    ipc.send('showCredentialList')
  }

  // Settings › Passwords › Delete All Saved Passwords (main/keychainService.js asks first)
  if (e.data?.message === 'deleteAllPasswords') {
    ipc.send('deleteAllPasswords')
  }
  if (e.data?.message === 'deleteAllPasskeys') {
    ipc.send('deleteAllPasskeys')
  }

  // Settings › Privacy › Custom filters: open customFilters.txt, or show it in the folder (main/filtering.js)
  if (e.data?.message === 'customFilters' && ['open', 'reveal'].includes(e.data.action)) {
    ipc.send('customFilters', e.data.action)
  }

  if (e.data?.message === 'showUserscriptDirectory') {
    ipc.send('showUserscriptDirectory')
  }

  // the certificate warning (pages/error): Back to Safety, View Certificate, Proceed to the site (unsafe); the browser checks
  // it's the warning page asking (js/webviews.js)
  if (['leaveUnsafePage', 'proceedPastCertificate', 'viewSiteCertificate'].includes(e.data?.message)) {
    ipc.send(e.data.message)
  }

  if (e.data?.message === 'downloadFile') {
    ipc.send('downloadFile', e.data.url)
  }
})
