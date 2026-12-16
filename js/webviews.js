var urlParser = require('util/urlParser.js')
var settings = require('util/settings/settings.js')

/* implements selecting webviews, switching between them, and creating new ones. */

var hasSeparateTitlebar = settings.get('useSeparateTitlebar')
var windowIsFullscreen = false

/*
Whether a page's connection is secure, for the not-secure mark on its tab (js/navbar/tabBar.js) and Site
Information: https, and pages that don't come over the network. Mini's own pages (Settings, History,
Bookmarks…) are left out altogether: null, neither. A local address over http (localhost, 127.0.0.1, ::1)
counts as secure unless Settings › Privacy › Advanced › Treat local addresses as secure is off. An https page whose
certificate didn't check out, gone on to all the same (main/siteCertificates.js), isn't: Chrome's
"Not secure".
*/
function isLocalAddress (url) {
  try {
    const host = new URL(url).hostname
    return host === 'localhost' || host.endsWith('.localhost') || /^127(\.\d{1,3}){3}$/.test(host) || host === '[::1]'
  } catch (e) {
    return false
  }
}

function pageSecurity (url) {
  if (/^(mini|min):\/\//.test(url)) return null
  if (/^(https:\/\/|about:|chrome:|file:\/\/)/.test(url)) return true
  return url.startsWith('http://') && isLocalAddress(url) && settings.get('localAddressesSecure') !== false
}

// the setting changed: local pages already open marked again
settings.listen('localAddressesSecure', function () {
  if (typeof tasks === 'undefined') return
  tasks.forEach(function (task) {
    task.tabs.forEach(function (tab) {
      if (tab.url.startsWith('http://') && isLocalAddress(tab.url)) {
        task.tabs.update(tab.id, { secure: pageSecurity(tab.url) })
      }
    })
  })
})

// called whenever a new page starts loading, or an in-page navigation occurs (in another task's page too:
// kept in its own task)
function onPageURLChange (tab, url) {
  const task = tasks.getTaskContainingTab(tab)
  if (task) {
    task.tabs.update(tab, {
      secure: pageSecurity(url),
      certificateError: false,
      url: url
    })
    // an https page: whether its certificate checked out, or was gone past
    if (url.startsWith('https://')) {
      let host
      try { host = new URL(url).hostname } catch (e) {}
      if (host) {
        ipc.invoke('siteCertificateInfo', host, tab).then(function (info) {
          const now = task.tabs.get(tab)
          if (now && now.url === url && info && info.has && !info.valid) {
            task.tabs.update(tab, { secure: false, certificateError: true })
          }
        }).catch(() => {})
      }
    }
  }

  webviews.callAsync(tab, 'setVisualZoomLevelLimits', [1, 3])
}

// called whenever a navigation finishes
function onNavigate (tabId, url, isInPlace, isMainFrame, frameProcessId, frameRoutingId) {
  if (isMainFrame) {
    onPageURLChange(tabId, url)
  }
}


/*
Listeners waiting on one tab's page (its scroll put back once it loads, its sound muted once it navigates):
each goes once it has done its work, or with the page if that goes first (closed, or the tab put to sleep,
js/tabSleep.js), so a page that never finishes loading leaves nothing behind each time it comes back.
*/
const waitingOnPage = {} // tabId -> [[event, listener]]
function bindForPage (tabId, event, listener) {
  (waitingOnPage[tabId] = waitingOnPage[tabId] || []).push([event, listener])
  webviews.bindEvent(event, listener)
}
function unbindForPage (tabId, event, listener) {
  webviews.unbindEvent(event, listener)
  if (waitingOnPage[tabId]) {
    waitingOnPage[tabId] = waitingOnPage[tabId].filter(w => w[1] !== listener)
    if (!waitingOnPage[tabId].length) delete waitingOnPage[tabId]
  }
}
function pageGone (tabId) {
  (waitingOnPage[tabId] || []).forEach(w => webviews.unbindEvent(w[0], w[1]))
  delete waitingOnPage[tabId]
}

function scrollOnLoad (tabId, scrollPosition) {
  const listener = function (eTabId) {
    if (eTabId === tabId) {
      // the scrollable content may not be available until some time after the load event, so attempt scrolling several times
      // but stop once we've successfully scrolled once so we don't overwrite user scroll attempts that happen later
      for (let i = 0; i < 3; i++) {
        var done = false
        setTimeout(function () {
          if (!done) {
            webviews.callAsync(tabId, 'executeJavaScript', `
            (function() {
              window.scrollTo(0, ${scrollPosition})
              return window.scrollY === ${scrollPosition}
            })()
            `, function (err, completed) {
              if (!err && completed) {
                done = true
              }
            })
          }
        }, 750 * i)
      }
      unbindForPage(tabId, 'did-finish-load', listener)
    }
  }
  bindForPage(tabId, 'did-finish-load', listener)
}

function setAudioMutedOnCreate (tabId, muted) {
  const listener = function (eTabId) {
    // this tab's page, not whichever navigated first
    if (eTabId !== tabId) return
    webviews.callAsync(tabId, 'setAudioMuted', muted)
    unbindForPage(tabId, 'did-navigate', listener)
  }
  bindForPage(tabId, 'did-navigate', listener)
}

const webviews = {
  viewFullscreenMap: {}, // tabId, isFullscreen
  selectedId: null,
  // what's asked for the page to be set back behind something (the address field, a dialog): while any
  // is, the page stays where it is, blurred and veiled, with the browser above it (requestBackdrop)
  backdropRequests: [],
  asyncCallbacks: {},
  internalPages: {
    error: 'mini://app/pages/error/index.html'
  },
  events: [],
  IPCEvents: [],
  hasViewForTab: function(tabId) {
    return tabId && tasks.getTaskContainingTab(tabId) && tasks.getTaskContainingTab(tabId).tabs.get(tabId).hasWebContents
  },
  bindEvent: function (event, fn) {
    webviews.events.push({
      event: event,
      fn: fn
    })
  },
  unbindEvent: function (event, fn) {
    for (var i = 0; i < webviews.events.length; i++) {
      if (webviews.events[i].event === event && webviews.events[i].fn === fn) {
        webviews.events.splice(i, 1)
        i--
      }
    }
  },
  emitEvent: function (event, tabId, args) {
    if (!webviews.hasViewForTab(tabId)) {
      // the view could have been destroyed between when the event was occured and when it was recieved in the UI process
      return
    }
    webviews.events.forEach(function (ev) {
      if (ev.event === event) {
        ev.fn.apply(this, [tabId].concat(args))
      }
    })
  },
  bindIPC: function (name, fn) {
    webviews.IPCEvents.push({
      name: name,
      fn: fn
    })
  },
  viewMargins: [0, 0, 0, 0], // top, right, bottom, left
  // the space the browser UI keeps around the page (set by sidebar.js):
  // the sidebar's width on the left, or the tab bar's height on top
  // (and the column's width on the right, with the tabs there; and a card's margin all round it,
  // Settings > Appearance > The page as a card)
  pageInsets: { left: 0, top: 0, right: 0, addressBar: 0, card: 0 },
  setPageInsets: function (insets, options) {
    Object.assign(webviews.pageInsets, insets)
    webviews.resize(options)
  },
  // on Windows and Linux the window's own buttons sit in a strip above the page; on macOS the traffic lights are in the sidebar
  // where the page starts: below the tab bar (or the window's own buttons), and below the address bar
  // when it's always shown (js/navbar/addressBar.js)
  getPageTop: function () {
    return webviews.getPageTopBeforeAddressBar() + (webviews.pageInsets.addressBar || 0)
  },
  getPageTopBeforeAddressBar: function () {
    // tabs across the top: the bar holds the window's controls too
    if (webviews.pageInsets.top) {
      return webviews.pageInsets.top
    }
    if (!hasSeparateTitlebar && (window.platformType === 'linux' || window.platformType === 'windows') && !windowIsFullscreen) {
      return 36
    }
    return 0
  },
  adjustMargin: function (margins) {
    for (var i = 0; i < margins.length; i++) {
      webviews.viewMargins[i] += margins[i]
    }
    webviews.resize()
  },
  getViewBounds: function () {
    if (webviews.viewFullscreenMap[webviews.selectedId]) {
      return {
        x: 0,
        y: 0,
        width: window.innerWidth,
        height: window.innerHeight
      }
    } else {
      const viewMargins = webviews.viewMargins
      const card = webviews.pageInsets.card || 0
      const left = webviews.pageInsets.left + card
      const right = (webviews.pageInsets.right || 0) + card
      const top = webviews.getPageTop() + card
      const bottom = card

      let position = {
        x: left + Math.round(viewMargins[3]),
        y: top + Math.round(viewMargins[0]),
        width: window.innerWidth - left - right - Math.round(viewMargins[1] + viewMargins[3]),
        height: window.innerHeight - top - bottom - Math.round(viewMargins[0] + viewMargins[2])
      }

      return position
    }
  },
  add: function (tabId, existingViewId) {
    var tabData = tabs.get(tabId)

    // needs to be called before the view is created to that its listeners can be registered
    if (tabData.scrollPosition) {
      scrollOnLoad(tabId, tabData.scrollPosition)
    }

    if (tabData.muted) {
      setAudioMutedOnCreate(tabId, tabData.muted)
    }

    var partition = webviews.partitionForTab(tabId)
    webviews.viewPartitions[tabId] = partition

    ipc.send('createView', {
      existingViewId,
      id: tabId,
      webPreferences: {
        partition: partition
      },
      boundsString: JSON.stringify(webviews.getViewBounds()),
      events: webviews.events.map(e => e.event).filter((i, idx, arr) => arr.indexOf(i) === idx)
    })

    if (!existingViewId) {
      // a tab coming back (a relaunch, a task returned to, a closed tab reopened): its back and forward too
      const history = require('navHistory.js').forTab(tabData)
      if (history) {
        ipc.send('restoreViewHistory', { id: tabData.id, index: history.index, entries: history.entries })
      } else if (tabData.url) {
        ipc.send('loadURLInView', { id: tabData.id, url: urlParser.parse(tabData.url) })
      } else if (tabData.private) {
        // workaround: a private tab with no URL would otherwise stay blank, so load the new tab page
        ipc.send('loadURLInView', { id: tabData.id, url: urlParser.parse('mini://newtab') })
      }
    }

    tasks.getTaskContainingTab(tabId).tabs.update(tabId, {
      hasWebContents: true
    })
  },
  /*
  Where a tab's cookies, sign-ins and site data are kept: a private tab's own, kept only while it's
  open (tab IDs are unique, so they name it); a signed-out task's own, kept between launches; and
  otherwise the store all the signed-in tasks share.
  */
  partitionForTab: function (tabId) {
    var task = tasks.getTaskContainingTab(tabId)
    var tabData = task && task.tabs.get(tabId)
    // a private task's tabs share one, kept only in memory (no persist: name)
    if (task && task.private) {
      return webviews.privateTaskPartition(task.id)
    }
    if (tabData && tabData.private === true) {
      return tabId.toString() // a number won't do as a partition name
    }
    if (task && task.signedOut) {
      return webviews.taskPartition(task.id)
    }
    return 'persist:webcontent'
  },
  taskPartition: function (taskId) {
    return 'persist:task-' + taskId
  },
  privateTaskPartition: function (taskId) {
    return 'private-task-' + taskId
  },
  // the partition each tab's page was opened with
  viewPartitions: {},
  setSelected: function (id, options) { // options.focus - whether to focus the view. Defaults to true.
    webviews.emitEvent('view-hidden', webviews.selectedId)

    // moved between a signed-in and a signed-out task since its page was opened: a page can't change
    // where its cookies are kept, so it opens again, at the same address, with the task's own
    if (webviews.hasViewForTab(id) && webviews.viewPartitions[id] && webviews.viewPartitions[id] !== webviews.partitionForTab(id)) {
      webviews.destroy(id)
    }

    webviews.selectedId = id

    // create the view if it doesn't already exist
    if (!webviews.hasViewForTab(id)) {
      webviews.add(id)
    }

    var setBack = webviews.backdropRequests.length > 0
    // set back, the browser keeps the keyboard
    var focus = !setBack && (!options || options.focus !== false)

    // a page of a split: its pages side by side (js/splitView.js); otherwise the one page
    if (!(webviews.stage && webviews.stage(id, focus))) {
      ipc.send('setView', {
        id: id,
        bounds: webviews.getViewBounds(),
        focus: focus
      })
    }
    if (setBack) {
      // another tab's page while something is over it: that one goes back too
      webviews.setBackdrop(id)
    } else {
      webviews.emitEvent('view-shown', id)
    }
  },
  update: function (id, url) {
    // noted: the tab has somewhere to go, though its address only arrives once the page starts loading
    webviews.lastLoadRequest = { id: id, time: Date.now() }
    ipc.send('loadURLInView', { id: id, url: urlParser.parse(url) })
  },
  lastLoadRequest: { id: null, time: 0 },
  destroy: function (id) {
    webviews.emitEvent('view-hidden', id)

    if (webviews.hasViewForTab(id)) {
      tasks.getTaskContainingTab(id).tabs.update(id, {
        hasWebContents: false
      })
    }
    //we may be destroying a view for which the tab object no longer exists, so this message should be sent unconditionally
    ipc.send('destroyView', id)
    pageGone(id)
    delete webviews.viewPartitions[id]

    delete webviews.viewFullscreenMap[id]
    if (webviews.selectedId === id) {
      webviews.selectedId = null
    }
  },
  /*
  The page set back behind something (the address field, a dialog), live: it stays where it is, blurred
  softly in its own renderer (main/viewManager.js, setViewBackdrop), with the browser raised over it,
  see-through, and its veil fading in. Nothing is captured, swapped or taken out of the window, so it
  goes back and comes forward smoothly, and stays current (a video plays on, blurred).
  */
  requestBackdrop: function (reason) {
    if (reason && !webviews.backdropRequests.includes(reason)) {
      webviews.backdropRequests.push(reason)
    }
    if (webviews.backdropRequests.length !== 1 || webviews.backdropShown) {
      return
    }
    webviews.backdropShown = true
    document.body.classList.add('backdrop-live')
    ipc.invoke('raiseBrowserUI', 'backdrop')
    webviews.setBackdrop(webviews.selectedId)
    // the keyboard comes to the browser (the field, the dialog)
    ipc.send('focusMainWebContents')
    webviews.emitEvent('view-hidden', webviews.selectedId)
  },
  releaseBackdrop: function (reason) {
    if (webviews.backdropRequests.includes(reason)) {
      webviews.backdropRequests.splice(webviews.backdropRequests.indexOf(reason), 1)
    }
    // something else still wants it set back
    if (webviews.backdropRequests.length > 0 || !webviews.backdropShown) {
      return
    }
    webviews.backdropShown = false
    webviews.setBackdrop(null)
    ipc.invoke('lowerBrowserUI', 'backdrop').then(function () {
      if (!webviews.backdropShown) {
        document.body.classList.remove('backdrop-live', 'backdrop-page')
      }
    })
    if (webviews.hasViewForTab(webviews.selectedId)) {
      ipc.send('focusView', webviews.selectedId)
      webviews.emitEvent('view-shown', webviews.selectedId)
    }
  },
  backdropShown: false,
  // the page blurred (one at a time: the one on screen), or none
  blurredView: null,
  setBackdrop: function (id) {
    if (webviews.blurredView && webviews.blurredView !== id) {
      ipc.send('setViewBackdrop', { id: webviews.blurredView, on: false })
    }
    // a tab with a page (an empty one has nothing to show through, so the browser stays as it is)
    var task = id && tasks.getTaskContainingTab(id)
    var tab = task && task.tabs.get(id)
    webviews.blurredView = tab && tab.url && webviews.hasViewForTab(id) ? id : null
    // in a split, another page on screen shows through too (js/splitView.js)
    document.body.classList.toggle('backdrop-page', !!webviews.blurredView || !!(id && webviews.splitShowsPage))
    if (webviews.blurredView) {
      ipc.send('setViewBackdrop', { id: webviews.blurredView, on: true })
    }
  },
  releaseFocus: function () {
    ipc.send('focusMainWebContents')
  },
  focus: function () {
    if (webviews.selectedId) {
      ipc.send('focusView', webviews.selectedId)
    }
  },
  // options.animate: eased to its new place (a margin changing), rather than jumping (main/pageChrome.js)
  // set by js/splitView.js: puts a split's pages on screen, or says the tab isn't in one
  stage: null,
  // a split is on screen with a page in it besides the selected one (js/splitView.js)
  splitShowsPage: false,
  resize: function (options) {
    if (webviews.stage && webviews.selectedId && webviews.stage(webviews.selectedId, false)) {
      return
    }
    ipc.send('setBounds', { id: webviews.selectedId, bounds: webviews.getViewBounds(), animate: !!(options && options.animate) })
  },
  goBackIgnoringRedirects: async function (id) {
    let navHistory
    try {
      navHistory = await webviews.getNavigationHistory(id)
    } catch (e) {}
    // If the current page is an internal page resulting from a redirect (error pages or reader mode), go back two pages

    var entry = navHistory && navHistory.entries && navHistory.entries[navHistory.activeIndex]
    var url = entry ? entry.url : ''

    if (url && urlParser.isInternalURL(url) && navHistory.activeIndex > 1 && navHistory.entries[navHistory.activeIndex - 1].url === urlParser.getSourceURL(url)) {
      webviews.callAsync(id, 'canGoToOffset', -2, function (err, result) {
        if (!err && result === true) {
          webviews.callAsync(id, 'goToOffset', -2)
        } else {
          webviews.callAsync(id, 'goBack')
        }
      })
    } else {
      webviews.callAsync(id, 'goBack')
    }
  },
  /*
  Can be called as
  callAsync(id, method, args, callback) -> invokes method with args, runs callback with (err, result)
  callAsync(id, method, callback) -> invokes method with no args, runs callback with (err, result)
  callAsync(id, property, value, callback) -> sets property to value
  callAsync(id, property, callback) -> reads property, runs callback with (err, result)
   */
  callAsync: function (id, method, argsOrCallback, callback) {
    var args = argsOrCallback
    var cb = callback
    if (argsOrCallback instanceof Function && !cb) {
      args = []
      cb = argsOrCallback
    }
    if (!(args instanceof Array)) {
      args = [args]
    }
    if (cb) {
      var callId = Math.random()
      webviews.asyncCallbacks[callId] = cb
    }
    ipc.send('callViewMethod', { id: id, callId: callId, method: method, args: args })
  },
  getNavigationHistory: function (id) {
    return ipc.invoke('getNavigationHistory', id)
  }
}

window.addEventListener('resize', throttle(function () {
  webviews.resize()
}, 75))

// leave HTML fullscreen when leaving window fullscreen
ipc.on('leave-full-screen', function () {
  // electron normally does this automatically (https://github.com/electron/electron/pull/13090/files), but it doesn't work for BrowserViews
  for (var view in webviews.viewFullscreenMap) {
    if (webviews.viewFullscreenMap[view]) {
      webviews.callAsync(view, 'executeJavaScript', 'document.exitFullscreen()')
    }
  }
})

webviews.bindEvent('enter-html-full-screen', function (tabId) {
  webviews.viewFullscreenMap[tabId] = true
  webviews.resize()
})

webviews.bindEvent('leave-html-full-screen', function (tabId) {
  webviews.viewFullscreenMap[tabId] = false
  webviews.resize()
})

ipc.on('enter-full-screen', function () {
  windowIsFullscreen = true
  webviews.resize()
})

ipc.on('leave-full-screen', function () {
  windowIsFullscreen = false
  webviews.resize()
})

webviews.bindEvent('did-start-navigation', onNavigate)
webviews.bindEvent('will-redirect', onNavigate)
webviews.bindEvent('did-navigate', function (tabId, url, httpResponseCode, httpStatusText) {
  onPageURLChange(tabId, url)
  pageTitleOnArrival(tabId)
})

/*
A new page's title, as it arrives: a page names itself ('page-title-updated') only if it has a <title>, so one
without kept the last page's name (Settings, say) in its tab and the window. Read from the page as it commits:
'' for a page that hasn't named itself (its address shows, js/navbar/tabBar.js), its own for one back from
the back-forward cache. A title the page sets meanwhile is left as it is.
*/
function pageTitleOnArrival (tabId) {
  const task = tasks.getTaskContainingTab(tabId)
  if (!task) return
  const before = task.tabs.get(tabId)?.title
  webviews.callAsync(tabId, 'executeJavaScript', ['document.title'], function (err, title) {
    const now = task.tabs.get(tabId)
    if (err || !now || now.title !== before || typeof title !== 'string') return
    if (title.trim() !== (before || '').trim()) task.tabs.update(tabId, { title: title.trim() })
  })
}


webviews.bindEvent('page-title-updated', function (tabId, title, explicitSet) {
  // its own task's (a page in another task goes on loading too)
  const task = tasks.getTaskContainingTab(tabId)
  if (task) task.tabs.update(tabId, { title: title })
})

webviews.bindEvent('did-fail-load', function (tabId, errorCode, errorDesc, validatedURL, isMainFrame) {
  if (errorCode && errorCode !== -3 && isMainFrame && validatedURL) {
    webviews.update(tabId, webviews.internalPages.error + '?ec=' + encodeURIComponent(errorCode) + '&url=' + encodeURIComponent(validatedURL))
  }
})

// the page's process ended ('crashed' was the old name of this event, and is no longer sent)
webviews.bindEvent('render-process-gone', function (tabId, details) {
  // a process ending normally, as when its page is closed, isn't a crash
  if (details && details.reason === 'clean-exit') {
    return
  }
  var url = tabs.get(tabId).url

  tabs.update(tabId, {
    url: webviews.internalPages.error + '?ec=crash&url=' + encodeURIComponent(url)
  })

  // the existing process has crashed, so we can't reuse it
  webviews.destroy(tabId)
  webviews.add(tabId)

  if (tabId === tabs.getSelected()) {
    webviews.setSelected(tabId)
  }
})

// the tab a settings page speaks from, in whichever task it's in (not only the one in front)
function settingsTabURL (tabId) {
  const task = tasks.getTaskContainingTab(tabId)
  const tab = task && task.tabs.get(tabId)
  return tab ? tab.url : ''
}

webviews.bindIPC('getSettingsData', function (tabId, args) {
  if (!urlParser.isInternalURL(settingsTabURL(tabId))) {
    throw new Error()
  }
  webviews.callAsync(tabId, 'send', ['receiveSettingsData', settings.list])
})
// Settings > General > Reset All Settings: asked first, then done in the main process, which starts Mini again
webviews.bindIPC('resetSettings', async function (tabId) {
  if (!urlParser.isInternalURL(settingsTabURL(tabId))) {
    throw new Error()
  }
  const answer = await ipc.invoke('miniDialog', {
    kind: 'warning',
    title: l('resetSettingsConfirm'),
    detail: l('resetSettingsDetail'),
    buttons: [l('dialogSkipButton'), l('resetSettingsButton')],
    defaultId: 1,
    cancelId: 0,
    danger: true
  }).catch(() => ({ response: 0 }))
  if (answer.response === 1) {
    ipc.invoke('resetSettings')
  }
})
webviews.bindIPC('setSetting', function (tabId, args) {
  if (!urlParser.isInternalURL(settingsTabURL(tabId))) {
    throw new Error()
  }
  settings.set(args[0].key, args[0].value)
})

settings.listen(function () {
  tasks.forEach(function (task) {
    task.tabs.forEach(function (tab) {
      if (tab.url.startsWith('mini://')) {
        try {
          webviews.callAsync(tab.id, 'send', ['receiveSettingsData', settings.list])
        } catch (e) {
          // webview might not actually exist
        }
      }
    })
  })
})

webviews.bindIPC('scroll-position-change', function (tabId, args) {
  tabs.update(tabId, {
    scrollPosition: args[0]
  })
})

// the certificate warning (pages/error/error.js): only from the warning itself, and the site is the one in
// its own address, not anything the page says
function warnedAbout (tabId) {
  const tab = tabs.get(tabId)
  if (!tab || !tab.url.startsWith(webviews.internalPages.error + '?')) return null
  const target = new URLSearchParams(tab.url.split('?')[1]).get('url')
  try {
    return target && target.startsWith('https://') ? { url: target, host: new URL(target).hostname } : null
  } catch (e) {
    return null
  }
}

webviews.bindIPC('proceedPastCertificate', function (tabId) {
  const site = warnedAbout(tabId)
  if (!site) return
  ipc.invoke('proceedPastCertificate', { tabId, host: site.host }).then(function (allowed) {
    if (allowed) webviews.update(tabId, site.url)
  })
})

// View Certificate: the certificate it was refused for, in the Mac's sheet
webviews.bindIPC('viewSiteCertificate', function (tabId) {
  const site = warnedAbout(tabId)
  if (site) ipc.send('showSiteCertificate', site.host)
})

// Back to Safety, as Chrome's: back to the nearest page before that isn't a warning, an error, or the site
// warned about (gone past once, its page is still in the list); with none, the tab closed
webviews.bindIPC('leaveUnsafePage', function (tabId) {
  const site = warnedAbout(tabId)
  if (!site) return
  const close = () => require('browserUI.js').closeTab(tabId)
  webviews.callAsync(tabId, 'getAllEntries', function (err, entries) {
    if (err || !Array.isArray(entries)) return close()
    webviews.callAsync(tabId, 'getActiveIndex', function (err, active) {
      if (err) return close()
      for (let i = active - 1; i >= 0; i--) {
        const url = entries[i] && entries[i].url
        let host = null
        try { host = new URL(url).hostname } catch (e) {}
        if (url && !url.startsWith(webviews.internalPages.error) && host !== site.host) {
          return webviews.callAsync(tabId, 'goToIndex', [i])
        }
      }
      close()
    })
  })
})

webviews.bindIPC('downloadFile', function (tabId, args) {
  if (tabs.get(tabId).url.startsWith('mini://')) {
    webviews.callAsync(tabId, 'downloadURL', [args[0]])
  }
})

ipc.on('view-event', function (e, args) {
  webviews.emitEvent(args.event, args.tabId, args.args)
})

ipc.on('async-call-result', function (e, args) {
  webviews.asyncCallbacks[args.callId](args.error, args.result)
  delete webviews.asyncCallbacks[args.callId]
})

ipc.on('view-ipc', function (e, args) {
  if (!webviews.hasViewForTab(args.id)) {
    // the view could have been destroyed between when the event was occured and when it was recieved in the UI process
    return
  }
  webviews.IPCEvents.forEach(function (item) {
    if (item.name === args.name) {
      item.fn(args.id, [args.data], args.frameId, args.frameURL)
    }
  })
})

/* focus the view when the window is focused */

ipc.on('windowFocus', function () {
  if (webviews.backdropRequests.length === 0 && document.activeElement.tagName !== 'INPUT') {
    webviews.focus()
  }
})

module.exports = webviews
