var viewMap = {} // id: view
var viewStateMap = {} // id: view state

var temporaryPopupViews = {} // id: view

/*
Closing a tab that opened others (a link to a new tab, a sign-in pop-up) closed them with it: Electron destroys
every page a page opened along with it. So a page whose tabs are still open is set aside instead, blank, silent
and out of sight, and destroyed once the last of them closes.
*/
const openedPages = new WeakMap() // a page's webContents -> the webContents it opened, still open
function opensStillOpen (contents) {
  const opened = openedPages.get(contents)
  if (!opened) return false
  opened.forEach(c => { if (c.isDestroyed()) opened.delete(c) })
  return opened.size > 0
}
function noteOpened (opener, contents) {
  if (!opener || opener.isDestroyed()) return
  if (!openedPages.has(opener)) openedPages.set(opener, new Set())
  openedPages.get(opener).add(contents)
}
// set aside until what it opened has closed, then destroyed (and so, in turn, the page that opened it)
function closeOpenerPage (contents) {
  if (!opensStillOpen(contents)) {
    contents.destroy()
    return
  }
  try {
    contents.setAudioMuted(true)
    contents.stop()
    contents.loadURL('about:blank').catch(() => {})
  } catch (e) {}
  // once the last closes: destroyed, which ends a page that opened this one in turn, if set aside too
  openedPages.get(contents).forEach(function (child) {
    child.once('destroyed', function () {
      if (!contents.isDestroyed() && !opensStillOpen(contents)) contents.destroy()
    })
  })
}

// rate limit on "open in app" requests
var globalLaunchRequests = 0

/*
A site may not open Mini's own pages (mini://): a navigation a page starts to one is refused. One of Mini's
own pages may, though: Settings' "Every version's notes" link opens What's New in a tab of its own, and
refused, that tab stayed blank until reloaded. So a mini:// page's own navigation goes ahead, and so does
the first load of a tab one of them opened (openedByMini: its address, as asked for, since a noopener link
says nothing of where it came from).
*/
function createWebContentsView (preferences, contents, openedByMini) {
  const view = new WebContentsView({ webPreferences: preferences, ...(contents ? { webContents: contents } : {}) })
  let firstFromMini = openedByMini || null
  view.webContents.on('will-frame-navigate', function (event) {
    const fromMini = firstFromMini
    firstFromMini = null
    if (!event.url?.startsWith('mini:')) return
    let byMini = false
    try { byMini = !!event.initiator && event.initiator.url.startsWith('mini:') } catch (e) {}
    if (byMini || (fromMini && event.isMainFrame && event.url === fromMini)) return
    event.preventDefault()
    console.warn('Blocked navigation to URL', event.url)
  })
  return view
}

function getDefaultViewWebPreferences () {
  return (
    {
      nodeIntegration: false,
      nodeIntegrationInSubFrames: true,
      scrollBounce: true,
      safeDialogs: true,
      safeDialogsMessage: 'Prevent this page from creating additional dialogs',
      preload: __dirname + '/dist/preload.js',
      contextIsolation: true,
      sandbox: true,
      enableRemoteModule: false,
      allowPopups: false,
      // partition: partition || 'persist:webcontent',
      enableWebSQL: false,
      /*
      Autoplay off (Settings) is Chrome's own rule: a page plays sound only once you've clicked or typed in
      it, and then may go on doing so (a video starting after its click, a playlist's next, YouTube starting
      its video once its stream is ready). Electron's 'user-gesture-required' allowed a start only within a
      moment of a click, so anything a page started a few seconds after one was refused.
      */
      autoplayPolicy: (settings.get('enableAutoplay') ? 'no-user-gesture-required' : 'document-user-activation-required'),
      // match Chrome's default for anti-fingerprinting purposes (Electron defaults to 0)
      minimumFontSize: 6,
      javascript: !(settings.get('filtering')?.contentTypes?.includes('script'))
    }
  )
}

/*
A page handed from one window or task to another (a tab's Move to New Window, Move to Task): its page goes on as it
was, a video playing on, rather than being closed and loaded again. The window it leaves says so first
('handOverView'), so its closing the tab takes the page out of that window without destroying it; the window
or task it goes to then asks for its view, and is given this one, already loaded, its first request to load an
address (the tab's own, or its history) passed over. Not taken within half a minute (the other side gone), it's
destroyed after all, so nothing plays on unseen.
*/
const handingOver = new Map() // tab id -> timer

ipc.on('handOverView', function (e, id) {
  if (!viewMap[id]) {
    e.returnValue = false
    return
  }
  clearTimeout(handingOver.get(id))
  handingOver.set(id, setTimeout(function () {
    handingOver.delete(id)
    if (viewStateMap[id] && viewStateMap[id].handedOver) destroyView(id)
  }, 30 * 1000))
  e.returnValue = true
})

function createView (existingViewId, id, webPreferences, boundsString, events) {
  // a page handed over, its listeners still on it: taken as it is
  if (viewMap[id] && viewStateMap[id] && viewStateMap[id].handedOver) {
    clearTimeout(handingOver.get(id))
    handingOver.delete(id)
    viewStateMap[id].handedOver = false
    // only the load that comes with taking it: anything later (an address typed) goes ahead
    viewStateMap[id].skipNextLoad = true
    setTimeout(function () {
      if (viewStateMap[id]) viewStateMap[id].skipNextLoad = false
    }, 2000)
    return viewMap[id]
  }
  if (viewStateMap[id]) {
    console.warn("Creating duplicate view")
  }

  const viewPrefs = Object.assign({}, getDefaultViewWebPreferences(), webPreferences)

  viewStateMap[id] = {
    loadedInitialURL: false,
    hasJS: viewPrefs.javascript // need this later to see if we should swap the view for a JS-enabled one
  }

  let view
  if (existingViewId) {
    view = temporaryPopupViews[existingViewId]
    delete temporaryPopupViews[existingViewId]
    /*
    The pop-up closed itself before its tab came for it (a sign-in pop-up, done at once): no view for the
    tab, which is closed as a page that closes itself is. Taken as it was, it threw a moment later.
    */
    if (!viewAlive(view)) {
      delete viewStateMap[id]
      setImmediate(function () {
        windows.getAll().forEach(function (win) {
          getWindowWebContents(win)?.send('view-ipc', { id: id, name: 'close-window', data: null })
        })
      })
      return null
    }

    // the initial URL has already been loaded, so set the background color
    view.setBackgroundColor('#fff')
    viewStateMap[id].loadedInitialURL = true
  } else {
    view = createWebContentsView(viewPrefs)
  }

  events.forEach(function (event) {
    view.webContents.on(event, function (e) {
      // in a small window, it's no window's tab (main/miniSmallWindow.js hears it)
      if (view.small) return
      // its tab closed, the page set aside until what it opened closes (closeOpenerPage): no tab to tell
      if (viewMap[id] !== view) return
      var args = Array.prototype.slice.call(arguments).slice(1)

      const eventTarget = getWindowFromViewContents(view.webContents) || windows.getCurrent()

      if (!eventTarget) {
        //this can happen during shutdown - windows can be destroyed before the corresponding views, and the view can emit an event during that time
        return
      }

      getWindowWebContents(eventTarget)?.send('view-event', {
        tabId: id,
        event: event,
        args: args
      })
    })
  })

  /*
  The page gone without Mini closing it (it closed itself, as a sign-in popup does): out of the windows and
  the lists, and its tab closed. Left listed, the tab kept a dead view, and showing it or loading an address
  in it threw in the main process ("Can't add a destroyed child view", "reading 'loadURL'").
  */
  view.webContents.once('destroyed', function () {
    if (viewMap[id] !== view) return
    windows.getAll().forEach(function (win) {
      const state = windows.getState(win)
      const shown = state.selectedView === id || (state.paneViews && state.paneViews.includes(id))
      try { win.getContentView().removeChildView(view) } catch (e) {}
      if (state.selectedView === id) state.selectedView = null
      if (state.paneViews) state.paneViews = state.paneViews.filter(pane => pane !== id)
      if (shown) miniPaneControls.refresh(win)
    })
    clearTimeout(handingOver.get(id))
    handingOver.delete(id)
    delete viewMap[id]
    delete viewStateMap[id]
    windows.getAll().forEach(function (win) {
      const ui = getWindowWebContents(win)
      if (ui && !ui.isDestroyed()) ui.send('view-ipc', { id: id, name: 'close-window', data: null })
    })
  })

  view.webContents.on('select-bluetooth-device', function (event, deviceList, callback) {
    event.preventDefault()
    callback('')
  })

  const openerView = view
  view.webContents.setWindowOpenHandler(function (details) {
    if (details.url && !filterPopups(details.url)) {
      return {
        action: 'deny'
      }
    }

    // Google Meet's picture-in-picture: a floating window of its own, not a tab (main/miniDocumentPip.js)
    if (miniDocumentPip.asks(view.webContents, details)) {
      return miniDocumentPip.open(view.webContents, details)
    }

    /*
      Opening a popup with window.open() generally requires features to be set
      So if there are no features, the event is most likely from clicking on a link, which should open a new tab.
      Clicking a link can still have a "new-window" or "foreground-tab" disposition depending on which keys are pressed
      when it is clicked.

      It's made here, as a pop-up's is, and becomes a tab (as Chrome's): a page that opens it with window.open()
      gets the window back. Refused, and opened apart, it got nothing, and Gmail (a link in a mail, ⌘-clicked)
      took it for a pop-up blocker and said so.
    */
    let asTab = null
    if (details.url && details.url !== 'about:blank' && !details.features) {
      // a small window's link: a tab in Mini's window (main/miniSmallWindow.js)
      if (view.small) {
        miniSmallWindow.newTab(miniSmallWindow.of(view), details.url, details.disposition !== 'background-tab')
        return { action: 'deny' }
      }
      asTab = { foreground: details.disposition !== 'background-tab' }
    }

    return {
      action: 'allow',
      createWindow: function (options) {
        const openerURL = viewAlive(openerView) ? openerView.webContents.getURL() : ''
        if (viewAlive(openerView)) noteOpened(openerView.webContents, options.webContents)
        const view = createWebContentsView(getDefaultViewWebPreferences(), options.webContents,
          openerURL.startsWith('mini:') && details.url?.startsWith('mini:') ? details.url : null)

        var popupId = Math.random().toString()
        temporaryPopupViews[popupId] = view
        // closed before its tab took it (a sign-in pop-up done at once): not kept waiting
        view.webContents.once('destroyed', function () {
          if (temporaryPopupViews[popupId] === view) delete temporaryPopupViews[popupId]
        })

        // a small window's pop-up: a small window of its own (main/miniSmallWindow.js)
        const opener = miniSmallWindow.open.find(e => e.id === id)
        if (opener) {
          setImmediate(() => miniSmallWindow.popup(opener, popupId, details.url, { webPreferences, boundsString, events }, { width: options.width, height: options.height }))
          return view.webContents
        }

        const eventTarget = getWindowFromViewContents(view.webContents) || windows.getCurrent()

        getWindowWebContents(eventTarget)?.send('view-event', {
          tabId: id,
          event: 'did-create-popup',
          args: [popupId, details.url, asTab]
        })

        return view.webContents
      }
    }
  })

  // a page of a split pressed in: it's the one in front now, and the browser UI is told (js/splitView.js).
  // Watched, not taken: the click is still the page's, as in Search.
  let pressedAt = 0
  const paneFocused = function () {
    pressedAt = Date.now()
    windows.getAll().forEach(function (win) {
      const state = windows.getState(win)
      if (state.paneViews && state.paneViews.includes(String(id)) && state.selectedView !== String(id)) {
        state.selectedView = String(id)
        getWindowWebContents(win)?.send('paneFocused', String(id))
      }
    })
  }
  /*
  Only a press moves the keys. Chromium also gives a page the focus when it navigates by itself (a redirect,
  a site reloading itself), and a page of a split in the background took the keys and the typing from the
  one in front: given back to it, unless this page was pressed just now (the press and its focus can
  arrive in either order).
  */
  view.webContents.on('focus', function () {
    /*
    Nor while the address field is open (the browser raised over the pages for it, js/webviews.js
    requestBackdrop): a page loading under it, Mini's new tab page in a new private window or tab, took the
    keys as it finished, and what was typed went nowhere. The field keeps them.
    */
    const own = getWindowFromViewContents(view.webContents)
    if (own && raiseReasons(own).has('backdrop') && Date.now() - pressedAt >= 1000) {
      const ui = getWindowWebContents(own)
      if (ui && !ui.isDestroyed()) ui.focus()
      return
    }
    windows.getAll().forEach(function (win) {
      const state = windows.getState(win)
      if (!state.paneViews || !state.paneViews.includes(String(id)) || state.selectedView === String(id)) return
      if (Date.now() - pressedAt < 1000) return
      setTimeout(function () {
        if (Date.now() - pressedAt < 1000 || state.selectedView === String(id)) return
        const front = viewMap[state.selectedView]
        if (viewAlive(front) && !state.uiRaised) {
          front.webContents.focus()
        }
      }, 120)
    })
  })
  // the link under the pointer: where it goes, on a card at the page's corner (main/miniLinkStatus.js)
  view.webContents.on('update-target-url', function (e, url) {
    miniLinkStatus.update(view, url)
  })
  // a new document: the card's corners put into it again (main/pageChrome.js)
  view.webContents.on('did-navigate', function () {
    view.cornerCSS = null
    view.cornerKey = null
    pageChrome.mask(view)
  })
  // a page of a split gone somewhere else: the site's name on it changes (main/miniPaneLabels.js)
  view.webContents.on('did-navigate', function () {
    windows.getAll().forEach(function (win) {
      const state = windows.getState(win)
      if (state.paneViews && state.paneViews.includes(String(id))) {
        miniPaneLabels.refresh(win)
      }
    })
  })

  view.webContents.on('ipc-message', function (e, channel, data) {
    // in a small window: what has a meaning there (main/miniSmallWindow.js)
    if (view.small) {
      miniSmallWindow.message(miniSmallWindow.of(view), channel, data)
      return
    }
    // set aside, its tab closed (closeOpenerPage)
    if (viewMap[id] !== view) return
    // the swipe disc is the main process's own (main/miniSwipe.js)
    if (channel === 'swipe-pull') {
      return
    }
    // pressed in: in a split, the keys go to this page
    if (channel === 'page-pointerdown') {
      paneFocused()
      return
    }
    // the pointer come onto the page, or gone: the split's controls over it (main/miniPaneControls.js)
    if (channel === 'page-hover') {
      const win = getWindowFromViewContents(view.webContents)
      if (win) miniPaneControls.hover(win, String(id), !!data)
      return
    }
    var senderURL
    try {
      senderURL = e.senderFrame.url
    } catch (err) {
      // the frame can be destroyed before its message is handled, and reading its URL then throws
      console.warn('dropping message because senderFrame is destroyed', channel, data, err)
      return
    }

    const eventTarget = getWindowFromViewContents(view.webContents) || windows.getCurrent()

    if (!eventTarget) {
      //this can happen during shutdown - windows can be destroyed before the corresponding views, and the view can emit an event during that time
      return
    }

    getWindowWebContents(eventTarget)?.send('view-ipc', {
      id: id,
      name: channel,
      data: data,
      frameId: e.frameId,
      frameURL: senderURL
    })
  })

  // Open a login prompt when site asks for http authentication
  view.webContents.on('login', (event, authenticationResponseDetails, authInfo, callback) => {
    // an extension answering sign-ins (a proxy extension's credentials: main/extensionWebRequest.js) first
    if (extensionWebRequest.subscriptions.size) {
      event.preventDefault()
      extensionWebRequest.authenticate(view.webContents, authenticationResponseDetails, authInfo).then(function (answer) {
        if (answer && answer.authCredentials) callback(String(answer.authCredentials.username || ''), String(answer.authCredentials.password || ''))
        else if (answer && answer.cancel) callback()
        else askForLogin()
      }, () => askForLogin())
      return
    }
    if (authInfo.scheme !== 'basic') { // Only for basic auth
      return
    }
    event.preventDefault()
    askForLogin()
    function askForLogin () {
      if (authInfo.scheme !== 'basic') {
        callback()
        return
      }
      var title = l('loginPromptTitle').replace('%h', authInfo.host)
      createPrompt({
        text: title,
        values: [{ placeholder: l('username'), id: 'username', type: 'text' },
          { placeholder: l('password'), id: 'password', type: 'password' }],
        ok: l('dialogConfirmButton'),
        cancel: l('dialogSkipButton')
      }, function (result) {
        // resend request with auth credentials
        callback(result.username, result.password)
      })
    }
  })

  // show an "open in app" prompt for external protocols

  function handleExternalProtocol (e, url, isInPlace, isMainFrame, frameProcessId, frameRoutingId) {
    var knownProtocols = ['http', 'https', 'file', 'mini', 'min', 'about', 'data', 'javascript', 'chrome'] // TODO anything else? ('min' is the old name of mini://, still handled internally)
    if (!knownProtocols.includes(url.split(':')[0])) {
      var externalApp = app.getApplicationNameForProtocol(url)
      if (externalApp) {
        var sanitizedName = externalApp.replace(/[^a-zA-Z0-9.]/g, '')
        if (globalLaunchRequests < 2) {
          globalLaunchRequests++
          setTimeout(function () {
            globalLaunchRequests--
          }, 20000)
          miniDialog.show(windows.getCurrent(), {
            kind: 'app',
            title: l('openExternalApp').replace('%s', sanitizedName).replace(/\\/g, ''),
            detail: url.length > 160 ? url.substring(0, 160) + '...' : url,
            buttons: [l('dialogSkipButton'), l('openExternalAppButton').replace('%s', sanitizedName)],
            defaultId: 1,
            cancelId: 0
          }).then(function (result) {
            if (result.response === 1) {
              electron.shell.openExternal(url)
            }
          })
        }
      }
    }
  }

  view.webContents.on('did-start-navigation', handleExternalProtocol)
  /*
  It's possible for an HTTP request to redirect to an external app link
  (primary use case for this is OAuth from desktop app > browser > back to app)
  and did-start-navigation isn't (always?) emitted for redirects, so we need this handler as well
  */
  view.webContents.on('will-redirect', handleExternalProtocol)

  // a PDF file on this computer (a web one is caught by its headers, main/download.js): Mini's viewer,
  // unless Settings > Browsing > PDF viewer is the browser's own
  view.webContents.on('did-start-navigation', function (event) {
    if (event.isMainFrame && !event.isSameDocument && !view.small && event.url.startsWith('file://') && /\.pdf$/i.test(event.url.split(/[?#]/)[0]) && settings.get('pdfViewer') !== 'builtin') {
      /*
      Stopped a moment later, not here: stopping a navigation from inside its own did-start-navigation took Mini
      down (a native abort in the main process), every time a PDF on this computer was opened. As the swap below,
      it waits for the event to be done.
      */
      const url = event.url
      setTimeout(function () {
        if (view.webContents.isDestroyed()) return
        const win = getWindowFromViewContents(view.webContents)
        if (win) {
          view.webContents.stop()
          sendIPCToWindow(win, 'openPDF', { url: url, tabId: id })
        }
      }, 0)
    }
  })

  /*
  the JS setting can only be set when the view is created, so swap the view on navigation if the setting value changed
  This can occur if the user manually changed the setting, or if we are navigating between an internal page (always gets JS)
  and an external one
  */
  view.webContents.on('did-start-navigation', function (event) {
    if (event.isMainFrame && !event.isSameDocument && !view.small && viewStateMap[id]) {
      const hasJS = viewStateMap[id].hasJS
      const shouldHaveJS = (!(settings.get('filtering')?.contentTypes?.includes('script'))) || event.url.startsWith('mini://')
      if (hasJS !== shouldHaveJS) {
        setTimeout(function () {
          // the tab closed, or its page gone, in the meantime: nothing to swap
          if (viewMap[id] !== view || !viewAlive(view)) return
          view.webContents.stop()
          const currentWindow = getWindowFromViewContents(view.webContents)
          destroyView(id)
          // a fresh view: the pop-up it may have started as was taken once already
          const newView = createView(null, id, Object.assign({}, webPreferences, { javascript: shouldHaveJS }), boundsString, events)
          loadURLInView(id, event.url, currentWindow)

          if (currentWindow) {
            setView(id, getWindowWebContents(currentWindow))
            focusView(id)
          }
        }, 0)
      }
    }
  })

  try {
    view.setBounds(JSON.parse(boundsString))
  } catch (e) {}

  viewMap[id] = view

  return view
}

function destroyView (id) {
  if (!viewMap[id]) {
    return
  }
  // being handed over: out of its window, but kept (handOverView)
  const keep = handingOver.has(id) && viewStateMap[id] && !viewStateMap[id].handedOver

  windows.getAll().forEach(function (window) {
    const state = windows.getState(window)
    if (state.selectedView === id || (state.paneViews && state.paneViews.includes(id))) {
      window.getContentView().removeChildView(viewMap[id])
      if (state.selectedView === id) {
        state.selectedView = null
      }
      if (state.paneViews) {
        state.paneViews = state.paneViews.filter(pane => pane !== id)
      }
    }
  })
  if (keep) {
    viewStateMap[id].handedOver = true
    return
  }

  const view = viewMap[id]
  delete viewMap[id]
  delete viewStateMap[id]
  if (view.webContents && !view.webContents.isDestroyed()) closeOpenerPage(view.webContents)
}

// a view whose page is still there
function viewAlive (view) {
  return !!(view && view.webContents && !view.webContents.isDestroyed())
}

function destroyAllViews () {
  for (const id in viewMap) {
    destroyView(id)
  }
}

/*
A page view, added under the browser UI while that is raised (task list, tabs peeking, ⌘S fold) and on
top otherwise. Adding a view puts it on top, which would otherwise cover the raised UI.
*/
function addPageView (win, view) {
  if (!viewAlive(view)) return
  if (!win || win.isDestroyed()) return
  win.getContentView().addChildView(view)
  const ui = getWindowUIView(win)
  if (windows.getState(win).uiRaised && ui) {
    win.getContentView().addChildView(ui)
  }
  // the drag strip along the top (main/miniDragStrip.js) and a toast up (main/miniToast.js) stay above it
  miniDragStrip.refresh(win)
  miniToast.raise(win)
}

function setView (id, senderContents) {
  // the window gone as it asked, or the tab's page with it
  const win = windows.windowFromContents(senderContents)?.win
  if (!win || win.isDestroyed() || !viewMap[id]) return

  // changing views can cause flickering, so we only want to call it if the view is actually changing
  if (windows.getState(win).selectedView !== viewMap[id]) {
    //remove all prior views (everything but the browser UI)
    win.getContentView().children.filter(child => child !== getWindowUIView(win)).forEach(child => win.getContentView().removeChildView(child))
    if (viewStateMap[id] && viewStateMap[id].loadedInitialURL) {
      addPageView(win, viewMap[id])
    } else if (viewMap[id]) {
      win.getContentView().removeChildView(viewMap[id])
    }
    windows.getState(win).selectedView = id
    windows.getState(win).paneViews = null
    miniPaneControls.refresh(win)
    // every view but the browser's was taken off: the side panel (main/sidePanel.js: the new tab's own, or the
    // one for every tab), the drag strip (main/miniDragStrip.js) and a toast up (main/miniToast.js) go back, on top
    miniSidePanel.update(win)
    miniDragStrip.refresh(win)
    miniToast.raise(win)
    // the extensions' idea of the active tab follows (main/extensions.js)
    if (viewAlive(viewMap[id])) {
      miniExtensions.selectTab(viewMap[id].webContents)
    }
  }
}

function setBounds (id, bounds, animate) {
  if (viewAlive(viewMap[id]) && bounds) {
    // its corners, as a card or not (main/pageChrome.js)
    pageChrome.corners(viewMap[id])
    if (animate) {
      pageChrome.animateBounds(viewMap[id], bounds)
      // where the page ends up
      setTimeout(() => findBarFollows(id), 240)
      return
    }
    clearInterval(pageChrome.tweens.get(viewMap[id]))
    viewMap[id].setBounds(bounds)
    findBarFollows(id)
  }
}

// Find in Page's card moves with the page it's over (main/miniFindBar.js)
function findBarFollows (id) {
  if (!miniFindBar.views.size || !viewMap[id]) return
  const win = getWindowFromViewContents(viewMap[id].webContents)
  if (win && windows.getState(win).selectedView === id) miniFindBar.place(win)
}

function focusView (id) {
  // empty views can't be focused because they won't propogate keyboard events correctly
  // also, make sure the view exists, since it might not if the app is shutting down
  if (viewMap[id] && (viewMap[id].webContents.getURL() !== '' || viewMap[id].webContents.isLoading())) {
    viewMap[id].webContents.focus()
    return true
  } else if (getWindowFromViewContents(viewMap[id]?.webContents)) {
    getWindowWebContents(getWindowFromViewContents(viewMap[id]?.webContents))?.focus()
    return true
  }
}


function getView (id) {
  return viewMap[id]
}

function getTabIDFromWebContents (contents) {
  for (var id in viewMap) {
    if (viewMap[id].webContents && viewMap[id].webContents === contents) {
      return id
    }
  }
}

function getWindowFromViewContents (webContents) {
  if (!webContents) return undefined
  const viewId = Object.keys(viewMap).find(id => viewMap[id].webContents === webContents)
  return windows.getAll().find(win => windows.getState(win).selectedView === viewId) ||
    windows.getAll().find(win => (windows.getState(win).paneViews || []).includes(viewId))
}

ipc.on('createView', function (e, args) {
  const view = createView(args.existingViewId, args.id, args.webPreferences, args.boundsString, args.events)
  // known to the extensions' chrome.tabs API (main/extensions.js)
  const win = windows.windowFromContents(e.sender)?.win
  if (view && win) {
    miniExtensions.addTab(view.webContents, win)
  }
})

ipc.on('destroyView', function (e, id) {
  destroyView(id)
})

ipc.on('setView', function (e, args) {
  setView(args.id, e.sender)
  setBounds(args.id, args.bounds)
  if (args.focus && BrowserWindow.fromWebContents(e.sender) && BrowserWindow.fromWebContents(e.sender).isFocused()) {
    const couldFocus = focusView(args.id)
    if (!couldFocus) {
      e.sender.focus()
    }
  }
})

ipc.on('setBounds', function (e, args) {
  setBounds(args.id, args.bounds, args.animate)
})

/*
Split View (js/splitView.js): two to four pages side by side, each at its place, as Search's stage
(PaneStage.swift). The one with the keys is the window's selected view; the others are on screen with
it. A page that hasn't loaded anything yet isn't put up: the browser's own empty page shows there.
*/
function setPaneViews (win, panes, focused) {
  const state = windows.getState(win)
  const ids = panes.map(pane => String(pane.id))
  const wanted = new Set(ids.filter(id => viewMap[id] && viewStateMap[id].loadedInitialURL).map(id => viewMap[id]))
  // pages no longer on screen go; the browser UI, and what floats over pages (dialogs, tooltips), stay
  Object.keys(viewMap).forEach(function (id) {
    if (!wanted.has(viewMap[id]) && win.getContentView().children.includes(viewMap[id])) {
      win.getContentView().removeChildView(viewMap[id])
    }
  })
  panes.forEach(function (pane) {
    const id = String(pane.id)
    if (!viewMap[id]) return
    if (wanted.has(viewMap[id]) && !win.getContentView().children.includes(viewMap[id])) {
      addPageView(win, viewMap[id])
    }
    setBounds(id, pane.bounds)
  })
  state.selectedView = String(focused)
  state.paneViews = ids
  miniPaneControls.refresh(win)
  if (viewMap[focused]) {
    miniExtensions.selectTab(viewMap[focused].webContents)
  }
}

ipc.on('setPaneViews', function (e, args) {
  const win = windows.windowFromContents(e.sender)?.win
  if (!win || !Array.isArray(args.panes)) return
  setPaneViews(win, args.panes, args.focused)
  if (args.focus && win.isFocused()) {
    if (!focusView(String(args.focused))) {
      e.sender.focus()
    }
  }
})

// where each page of a split is, while a divider is dragged: only their places change
ipc.on('setPaneBounds', function (e, panes) {
  if (!Array.isArray(panes)) return
  const paneWin = windows.windowFromContents(e.sender)?.win
  if (paneWin) setImmediate(() => miniPaneControls.refresh(paneWin))
  panes.forEach(function (pane) {
    if (viewMap[pane.id]) {
      clearInterval(pageChrome.tweens.get(viewMap[pane.id]))
      viewMap[pane.id].setBounds(pane.bounds)
    }
  })
})

ipc.on('focusView', function (e, id) {
  focusView(id)
})

/*
With the tabs folded away and brought back out, they're drawn over the live page, as Search draws its
column: the browser UI goes above the page (transparent everywhere but the tabs) and back under after.
No picture of the page is taken, so nothing is blurred or soft, and nothing waits on a capture.
*/
/*
The browser UI goes above the page for several things at once (the tabs peeking or folding, the task
list), each raising it for its own reason. It goes back under the page only once none still needs it,
so one finishing can't pull it out from under another.
*/
function raiseReasons (win) {
  const state = windows.getState(win)
  state.uiRaisedFor = state.uiRaisedFor || new Set()
  return state.uiRaisedFor
}
/*
File > Export as PDF… (js/fileMenu.js), as Search's: the part of the page you see, as you see it, one page the
size of the view. It's taken at the screen's own sharpness and kept as a JPEG inside the PDF, which a PDF holds
as it is (DCTDecode), so no PDF library is needed.
*/
function pdfFromJPEG (jpeg, pixelWidth, pixelHeight, width, height) {
  const parts = []
  const offsets = []
  let length = 0
  const add = function (chunk) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'binary')
    parts.push(buffer)
    length += buffer.length
  }
  const object = function (n, body, stream) {
    offsets[n] = length
    add(n + ' 0 obj\n' + body + '\n')
    if (stream) {
      add('stream\n')
      add(stream)
      add('\nendstream\n')
    }
    add('endobj\n')
  }
  const draw = 'q ' + width + ' 0 0 ' + height + ' 0 0 cm /Im0 Do Q'
  add('%PDF-1.4\n%\xff\xff\xff\xff\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>')
  object(4, '<< /Type /XObject /Subtype /Image /Width ' + pixelWidth + ' /Height ' + pixelHeight + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>', jpeg)
  object(5, '<< /Length ' + draw.length + ' >>', draw)
  const xref = length
  add('xref\n0 6\n0000000000 65535 f \n' + [1, 2, 3, 4, 5].map(n => String(offsets[n]).padStart(10, '0') + ' 00000 n \n').join(''))
  add('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n')
  return Buffer.concat(parts)
}

// a name not taken yet in the folder: Page.pdf, else Page 2.pdf, Page 3.pdf…
function freePath (folder, name) {
  const fs = require('fs')
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let candidate = path.join(folder, name)
  for (let n = 2; fs.existsSync(candidate); n++) {
    candidate = path.join(folder, stem + ' ' + n + ext)
  }
  return candidate
}

// saved as a download is: into Downloads, without asking, told as one (the toast), and kept in the downloads list
ipc.handle('exportPageAsPDF', async function (e, data) {
  const view = data && viewMap[data.id]
  const win = windows.windowFromContents(e.sender)?.win
  if (!view) return false
  try {
    const image = await view.webContents.capturePage()
    const pixels = image.getSize()
    const bounds = view.getBounds()
    if (!pixels.width || !pixels.height || !bounds.width || !bounds.height) return false
    const pdf = pdfFromJPEG(image.toJPEG(95), pixels.width, pixels.height, bounds.width, bounds.height)
    const name = String(data.name || 'Page').replace(/[/\\:]/g, '-').trim().slice(0, 200) || 'Page'
    const file = freePath(app.getPath('downloads'), name + '.pdf')
    await require('fs').promises.writeFile(file, pdf)
    if (win) {
      miniToast.show(win, l('downloadToastSaved').replace('%s', path.basename(file)), file)
      sendIPCToWindow(win, 'download-info', {
        path: file,
        name: path.basename(file),
        status: 'completed',
        url: view.webContents.getURL(),
        size: { received: pdf.length, total: pdf.length }
      })
    }
    return true
  } catch (err) {
    console.warn('export as PDF failed', err)
    return false
  }
})

ipc.handle('raiseBrowserUI', function (e, reason = 'default') {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) {
    raiseReasons(win).add(reason)
    windows.getState(win).uiRaised = true
    // adding a view the window already has moves it to the top
    const ui = getWindowUIView(win)
    if (ui) win.getContentView().addChildView(ui)
    miniDragStrip.refresh(win)
    miniToast.raise(win)
    miniPaneControls.refresh(win)
  }
})
ipc.handle('lowerBrowserUI', function (e, reason = 'default') {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) {
    const reasons = raiseReasons(win)
    reasons.delete(reason)
    if (reasons.size === 0) {
      windows.getState(win).uiRaised = false
      const ui = getWindowUIView(win)
      if (ui) win.getContentView().addChildView(ui, 0)
      miniDragStrip.refresh(win)
      miniPaneControls.refresh(win)
    }
  }
})
// where the pointer is, relative to the window's content: the browser UI can't see it over a page,
// over the window's drag areas, or while the window is being dragged
ipc.handle('cursorInWindow', function (e) {
  const win = windows.windowFromContents(e.sender)?.win
  if (!win) {
    return null
  }
  const point = electron.screen.getCursorScreenPoint()
  const bounds = win.getContentBounds()
  return { x: point.x - bounds.x, y: point.y - bounds.y }
})


function loadURLInView (id, url, win) {
  // the tab closed, or its page gone, before the load came
  if (!viewAlive(viewMap[id]) || !viewStateMap[id]) return
  // wait until the first URL is loaded to set the background color so that new tabs can use a custom background
  if (!viewStateMap[id].loadedInitialURL) {
    /*
    Until the site draws, a page's own ground, white (Mini's dark one in dark mode): a view with none showed
    what was behind it, the window's grey (or the desktop, with glass), for as long as the site took to
    start, and with the tabs out above the page (raised, see-through) it came between the page left and
    the new one as a flash.
    */
    viewMap[id].setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#1c1c1c' : '#ffffff')
    // Give the site a chance to display something before setting the background, in case it has its own dark theme
    const view = viewMap[id]
    view.webContents.once('dom-ready', function () {
      view.setBackgroundColor('#fff')
    })
    // If the view has no URL, it won't be attached yet
    if (win && (id === windows.getState(win).selectedView || (windows.getState(win).paneViews || []).includes(id))) {
      addPageView(win, viewMap[id])
    }
  }
  viewMap[id].webContents.loadURL(url)
  viewStateMap[id].loadedInitialURL = true
}

// a tab coming back with its back and forward history (js/navHistory.js): the list, opened where it was
ipc.on('restoreViewHistory', function (e, args) {
  const win = windows.windowFromContents(e.sender)?.win
  const view = viewMap[args.id]
  if (!viewAlive(view) || !viewStateMap[args.id]) return
  // a page handed over has its history already
  if (viewStateMap[args.id] && viewStateMap[args.id].skipNextLoad) {
    viewStateMap[args.id].skipNextLoad = false
    return
  }
  const entries = (args.entries || []).filter(entry => entry && typeof entry.url === 'string' && /^(https?|file|mini|chrome-extension):/i.test(entry.url))
  if (entries.length !== (args.entries || []).length || !entries.length) {
    // something in it a page can't be opened at: just the page it was on
    const current = args.entries && args.entries[args.index]
    if (current && typeof current.url === 'string') loadURLInView(args.id, current.url, win)
    return
  }
  if (!viewStateMap[args.id].loadedInitialURL) {
    view.webContents.once('dom-ready', () => view.setBackgroundColor('#fff'))
    if (win && (args.id === windows.getState(win).selectedView || (windows.getState(win).paneViews || []).includes(args.id))) {
      addPageView(win, view)
    }
  }
  viewStateMap[args.id].loadedInitialURL = true
  const index = Math.min(Math.max(0, args.index | 0), entries.length - 1)
  view.webContents.navigationHistory.restore({
    index: index,
    entries: entries.map(entry => ({ url: entry.url, title: String(entry.title || '') }))
  }).catch(function () {
    loadURLInView(args.id, entries[index].url, win)
  })
})

ipc.on('loadURLInView', function (e, args) {
  const win = windows.windowFromContents(e.sender)?.win
  // a page handed over is loaded already
  if (viewStateMap[args.id] && viewStateMap[args.id].skipNextLoad) {
    viewStateMap[args.id].skipNextLoad = false
    return
  }
  loadURLInView(args.id, args.url, win)
})

/*
The page's back/forward history moved to webContents.navigationHistory (the methods on webContents
itself are deprecated, and will be removed): the browser UI still asks for them by their usual names
(webviews.callAsync(id, 'goBack')), and they're answered from there.
*/
const navigationHistoryMethods = ['canGoBack', 'canGoForward', 'canGoToOffset', 'goBack', 'goForward', 'goToIndex', 'goToOffset', 'clearHistory', 'getActiveIndex', 'getAllEntries', 'length']

ipc.on('callViewMethod', function (e, data) {
  var error, result
  try {
    var webContents = viewMap[data.id].webContents
    var target = navigationHistoryMethods.includes(data.method) ? webContents.navigationHistory : webContents
    var methodOrProp = target[data.method]
    if (methodOrProp instanceof Function) {
      // call function
      result = methodOrProp.apply(target, data.args)
    } else {
      // set property
      if (data.args && data.args.length > 0) {
        target[data.method] = data.args[0]
      }
      // read property
      result = methodOrProp
    }
  } catch (e) {
    error = e
  }
  // zoomed (one site's pages zoom together): the card's corners kept the same size on screen
  if (data.method === 'zoomFactor' && data.args && data.args.length) {
    pageChrome.remaskAll()
  }
  // the answer, unless the window that asked has gone meanwhile (sending to it then threw)
  const answer = function (message) {
    if (data.callId && !e.sender.isDestroyed()) e.sender.send('async-call-result', message)
  }
  if (result instanceof Promise) {
    // one handler for both: a .then of its own left a rejection unhandled each time the call failed
    result.then(function (result) {
      answer({ callId: data.callId, error: null, result })
    }, function (error) {
      answer({ callId: data.callId, error, result: null })
    })
  } else {
    answer({ callId: data.callId, error, result })
  }
})

/*
Picture in Picture, from the page's menu (js/webviewMenu.js): the video pressed (or, in a frame inside the page, its
frame's playing one) asked to float, as if clicked: a page's own script can only do it in answer to a click or a key,
and a message from Mini's menu isn't one, so it was refused. Run in the frame the menu was opened on, with a user
gesture. A second time, on the video already floating, brings it back.
*/
ipc.on('pictureInPicture', function (e, data) {
  if (!windows.windowFromContents(e.sender)) return
  const contents = viewMap[data && data.id]?.webContents
  if (!contents || contents.isDestroyed()) return
  const params = extensionMenus.params.get(contents)
  let frame = null
  try { frame = params && params.frame } catch (err) {}
  if (!frame || frame.isDestroyed?.()) frame = contents.mainFrame
  const atPoint = frame === contents.mainFrame && Number.isFinite(data.x) && Number.isFinite(data.y)
  const code = '(function (x, y) {' +
    'var videos = Array.from(document.querySelectorAll("video"));' +
    'var v = x === null ? null : document.elementsFromPoint(x, y).find(function (el) { return el.tagName === "VIDEO" });' +
    'if (!v) v = videos.filter(function (el) { return el.readyState > 0 }).sort(function (a, b) {' +
    '  return (b.paused ? 0 : 1) - (a.paused ? 0 : 1) || (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight) })[0];' +
    'if (!v) return "none";' +
    'if (document.pictureInPictureElement === v) return document.exitPictureInPicture().then(function () { return "closed" });' +
    'v.disablePictureInPicture = false;' +
    'return v.requestPictureInPicture().then(function () { return "open" }, function (err) { return "refused: " + err.message })' +
    '})(' + (atPoint ? Math.round(data.x) + ', ' + Math.round(data.y) : 'null, null') + ')'
  frame.executeJavaScript(code, true).then(function (result) {
    if (result !== 'open' && result !== 'closed') console.warn('Picture in Picture:', result)
  }).catch(function (err) {
    console.warn('Picture in Picture:', err && err.message)
  })
})

ipc.handle('getNavigationHistory', function (e, id) {
  if (!viewMap[id]?.webContents) {
    return null
  }
  const entries = []
  const activeIndex = viewMap[id].webContents.navigationHistory.getActiveIndex()
  const size = viewMap[id].webContents.navigationHistory.length()

  for (let i = 0; i < size; i++) {
    entries.push(viewMap[id].webContents.navigationHistory.getEntryAtIndex(i))
  }

  return {
    activeIndex,
    entries
  }
})

/*
A page set back behind the address field or a dialog (js/webviews.js, requestBackdrop): blurred where it
is, in its own renderer on the GPU, easing in and back out; no picture of it is taken. The rules go in as
the browser's own styles (insertCSS), which a page's Content-Security-Policy doesn't touch.
*/
const backdropCSS = new Map() // view id -> { ease, blur } keys of the inserted rules

/*
Requests for a page are applied one after another, each to the state last asked for: inserting the rules
takes a moment, and a page blurred and released at once (switching tabs from the address field, which
then closes) would otherwise find nothing to remove yet, and be left blurred when the rule landed.
*/
function applyViewBackdrop (id, keys) {
  const contents = viewMap[id]?.webContents
  if (!contents || contents.isDestroyed()) {
    return Promise.resolve()
  }
  return (async function () {
    if (keys.wanted) {
      if (!keys.ease) {
        keys.ease = await contents.insertCSS('html { transition: filter 0.2s cubic-bezier(0.2, 0.8, 0.2, 1) !important; }', { cssOrigin: 'user' })
      }
      if (!keys.blur && keys.wanted) {
        keys.blur = await contents.insertCSS('html { filter: blur(14px) saturate(1.15) !important; }', { cssOrigin: 'user' })
      }
    }
    // released (before, or while, the rules went in): the blur comes off
    if (!keys.wanted && keys.blur) {
      const blur = keys.blur
      keys.blur = null
      await contents.removeInsertedCSS(blur)
      // the easing rule stays a moment, for the blur to ease off, then goes too
      setTimeout(function () {
        if (!keys.wanted && !keys.blur && keys.ease && !contents.isDestroyed()) {
          contents.removeInsertedCSS(keys.ease).catch(() => {})
          keys.ease = null
        }
      }, 260)
    }
  })().catch(function () {
    // the page went away meanwhile
  })
}

ipc.on('setViewBackdrop', function (e, { id, on }) {
  const keys = backdropCSS.get(id) || { wanted: false, queue: Promise.resolve() }
  backdropCSS.set(id, keys)
  keys.wanted = !!on
  keys.queue = keys.queue.then(() => applyViewBackdrop(id, keys))
})

ipc.on('saveViewCapture', function (e, data) {
  var view = viewMap[data.id]
  // the tab closed meanwhile
  if (!viewAlive(view)) return

  view.webContents.capturePage().then(function (image) {
    if (viewAlive(view)) view.webContents.downloadURL(image.toDataURL())
  }).catch(function () {
    // the page went away meanwhile
  })
})

global.getView = getView

/*
A private tab's site icon (Settings > Privacy > Show site icons in private tabs, js/navbar/tabFavicon.js): fetched
through the tab's own private session, so the request, its cookies and its cache stay with the private tab and in
memory, and handed to the browser as a data URL. The browser loading the icon itself would ask the site with your
ordinary sign-ins and keep it on disk. Only an image, and not a large one.
*/
ipc.handle('privateFavicon', async function (e, data) {
  const view = data && viewMap[data.id]
  if (!view || view.webContents.isDestroyed() || typeof data.url !== 'string' || !/^https?:\/\//i.test(data.url)) return null
  try {
    const response = await view.webContents.session.fetch(data.url, { signal: AbortSignal.timeout(10000) })
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!response.ok || !/^image\//.test(type)) return null
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length === 0 || bytes.length > 512 * 1024) return null
    return 'data:' + type + ';base64,' + bytes.toString('base64')
  } catch (err) {
    return null
  }
})
