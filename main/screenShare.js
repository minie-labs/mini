/*
Screen sharing, as Search does it: a site calling getDisplayMedia (a call's "share screen") gets a toast over
its page, "meet.google.com wants to share your screen", with Don't allow, Share Screen (Share a Tab comes out
beside it while the pointer is on it) and Share a Window, filled in (main/permissionToast.js draws it). Nothing is shared
until one of them is pressed:

- Share Screen and Share a Window open macOS's own picker (ScreenCaptureKit's, the one Search's WebKit shows),
  with its own Cancel: Share Screen on the entire screen, tinted, with its switch to an app's windows (an app
  picked shares its frontmost window); Share a Window on the windows. It opens afresh every time, so a second
  share never goes to whatever was shared last.
- While something is shared, a bar says so, with Stop; it can be dragged anywhere (screenShareBar, below).
- Share a Tab opens Mini's own list of the tabs in the task you're in (pages/screenShare): the tab is shared as its
  page (with its sound, when the site asks for sound), so it follows the tab, not the window it's in.

Closing the tab or leaving the page refuses it, and puts away whatever was asking.

Chromium can open macOS's picker itself, but only gives it ten seconds (VideoCaptureImpl::kCaptureStartTimeout)
before the call is told it failed. So the picker is shown apart from Chromium (macOS's own osascript, through
the system's ScreenCaptureKit), and what's picked handed to it as a window or a screen to share, which starts at
once. Elsewhere than a Mac, and on a Mac before macOS 14, a menu of the screens or windows stands in for it.
*/
const childProcess = require('child_process')

// macOS's picker, in JavaScript for Automation: shows it in the mode asked for, and prints what was picked
// (window:<id>:0, screen:<id>:0, as desktopCapturer names them), "cancel", or "fail"
const macPickerScript = `
ObjC.import('CoreGraphics')
// an app picked: its frontmost window on screen (Chromium shares one window, not a whole app)
function frontWindowOf (pid) {
  // on screen (1), front to back, leaving out the desktop (16); else any of its windows (0: on another desktop,
  // or minimised)
  var options = [1 | 16, 0]
  for (var o = 0; o < options.length; o++) {
    var list = ObjC.castRefToObject($.CGWindowListCopyWindowInfo(options[o], 0))
    for (var i = 0; i < list.count; i++) {
      var info = list.objectAtIndex(i)
      if (info.objectForKey('kCGWindowOwnerPID').intValue !== pid) continue
      if (info.objectForKey('kCGWindowLayer').intValue !== 0) continue
      return 'window:' + info.objectForKey('kCGWindowNumber').intValue + ':0'
    }
  }
  return 'fail'
}

function run (argv) {
  $.NSBundle.bundleWithPath('/System/Library/Frameworks/ScreenCaptureKit.framework').load
  var Picker = $.NSClassFromString($('SCContentSharingPicker'))
  var Configuration = $.NSClassFromString($('SCContentSharingPickerConfiguration'))
  if (!Picker || !Configuration) return 'unavailable'
  var result = null
  ObjC.registerSubclass({
    name: 'MiniSharePickerObserver',
    protocols: ['SCContentSharingPickerObserver'],
    methods: {
      'contentSharingPicker:didUpdateWithFilter:forStream:': {
        types: ['void', ['id', 'id', 'id']],
        implementation: function (picker, filter) {
          try {
            var windows = filter.includedWindows
            var apps = filter.includedApplications
            var displays = filter.includedDisplays
            if (windows && windows.count > 0) result = 'window:' + windows.objectAtIndex(0).windowID + ':0'
            else if (apps && apps.count > 0) result = frontWindowOf(apps.objectAtIndex(0).processID)
            else if (displays && displays.count > 0) result = 'screen:' + displays.objectAtIndex(0).displayID + ':0'
            else result = 'fail'
          } catch (e) { result = 'fail' }
        }
      },
      'contentSharingPicker:didCancelForStream:': {
        types: ['void', ['id', 'id']],
        implementation: function () { result = 'cancel' }
      },
      'contentSharingPickerStartDidFailWithError:': {
        types: ['void', ['id']],
        implementation: function () { result = 'fail' }
      }
    }
  })
  var picker = Picker.sharedPicker
  var observer = $.MiniSharePickerObserver.alloc.init
  picker.addObserver(observer)
  var configuration = Configuration.alloc.init
  // SCContentSharingPickerMode: Share Screen, the entire screen (single display, 16), with its switch to an
  // app's windows (single application, 4); Share a Window, one window (1)
  var screen = argv[0] === 'screen'
  configuration.allowedPickerModes = screen ? 16 | 4 : 1
  picker.defaultConfiguration = configuration
  picker.active = true
  // opened on the entire screen (SCShareableContentStyleDisplay, 2): the whole screen to click, tinted, as Search's
  if (screen) picker.presentPickerUsingContentStyle(2)
  else picker.present
  while (result === null) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1))
  }
  picker.active = false
  picker.removeObserver(observer)
  return result
}
`

const screenShare = {
  views: new Map(), // win -> { view, ready }: the tab list
  pending: new Map(), // key -> { finish, contents, win, view, host, request, picker }
  nextId: 1,
  // macOS 14 or later: its picker (SCContentSharingPicker)
  macPicker: process.platform === 'darwin' && parseInt(require('os').release(), 10) >= 23,
  handle: function (request, callback) {
    const frame = request.frame
    const contents = frame && webContents.fromFrame(frame)
    const view = contents && Object.values(viewMap).find(v => v.webContents === contents)
    const win = contents && getWindowFromViewContents(contents)
    if (!contents || !view || !win || !request.videoRequested) {
      callback(null)
      return
    }
    let host = ''
    try {
      host = new URL(contents.getURL()).hostname
    } catch (e) {}

    // one question at a time in a window: one still open is refused
    for (const [, other] of screenShare.pending) {
      if (other.win === win) other.finish(null)
    }

    const key = 'screen:' + screenShare.nextId++
    const finish = function (streams) {
      const pending = screenShare.pending.get(key)
      if (!pending) {
        return
      }
      screenShare.pending.delete(key)
      if (pending.picker) {
        try { pending.picker.kill() } catch (e) {}
      }
      contents.removeListener('did-start-navigation', onNavigate)
      contents.removeListener('destroyed', onGone)
      permissionToast.hide()
      screenShare.hideTabs(win)
      try {
        callback(streams)
      } catch (e) {}
      // a question it stood in front of (the microphone, say) comes back
      sendIPCToWindow(win, 'permissionPromptRefresh')
    }
    // leaving the page, or closing it: no
    const onNavigate = function (e, url, isInPlace, isMainFrame) {
      if (isMainFrame && !isInPlace) {
        finish(null)
      }
    }
    const onGone = () => finish(null)
    contents.on('did-start-navigation', onNavigate)
    contents.once('destroyed', onGone)
    screenShare.pending.set(key, { finish, contents, win, view, host, request, picker: null })

    permissionToast.show(win, {
      key: key,
      icons: ['screen'],
      text: l('screenShareWants').replace('%s', host || l('screenShareThisSite')),
      actions: [
        { id: 'deny', label: l('sitePermissionDontAllow'), cancel: true },
        // Share Screen, with Share a Tab coming out beside it while it's hovered (pages/permissionToast), and
        // Share a Window filled in: the screen shows everything on it, so it isn't the one offered first
        { id: 'screen', label: l('screenShareScreen'), style: 'plain', more: { id: 'tab', label: l('screenShareTab') } },
        { id: 'window', label: l('screenShareWindow'), style: 'primary' }
      ],
      dark: nativeTheme.shouldUseDarkColors,
      page: view.getBounds()
    })
  },
  // the toast's answer (main/permissionToast.js)
  answer: async function (key, action) {
    const pending = screenShare.pending.get(key)
    if (!pending) {
      return
    }
    permissionToast.hide()
    if (action === 'tab') {
      screenShare.showTabs(key)
    } else if ((action === 'screen' || action === 'window') && screenShare.macPicker) {
      screenShare.pickOnMac(key, action)
    } else if (action === 'screen' || action === 'window') {
      screenShare.pickFromMenu(key, action)
    } else {
      pending.finish(null)
    }
  },

  // macOS's picker, apart from Chromium (see above)
  pickOnMac: function (key, kind) {
    const pending = screenShare.pending.get(key)
    if (!pending) return
    const picker = childProcess.execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macPickerScript, kind], { timeout: 10 * 60 * 1000 }, function (err, stdout) {
      if (pending.picker === picker) pending.picker = null
      if (!screenShare.pending.has(key)) return
      const picked = String(stdout || '').trim()
      if (!err && /^(window|screen):\d+:0$/.test(picked)) {
        pending.finish({ video: { id: picked, name: '' } })
      } else if (!err && picked === 'unavailable') {
        // no picker on this Mac after all: the menu
        screenShare.pickFromMenu(key, kind)
      } else {
        pending.finish(null)
      }
    })
    pending.picker = picker
  },

  // a menu of the screens or windows, where there's no picker of macOS's
  pickFromMenu: async function (key, kind) {
    const pending = screenShare.pending.get(key)
    if (!pending) return
    let sources = []
    try {
      sources = await desktopCapturer.getSources({
        types: [kind],
        fetchWindowIcons: kind === 'window',
        thumbnailSize: { width: 0, height: 0 }
      })
    } catch (e) {
      console.warn('screen sharing: no sources', e)
    }
    if (!screenShare.pending.has(key)) return
    if (kind === 'window') {
      // not the window the call is in (its tab is under Share a Tab), and none without a title
      const own = pending.win.getMediaSourceId ? pending.win.getMediaSourceId() : null
      sources = sources.filter(s => s.name && s.id !== own)
    }
    if (sources.length === 0) {
      pending.finish(null)
      return
    }
    // always asked, even with one to share
    let chosen = null
    await new Promise(function (resolve) {
      const menu = Menu.buildFromTemplate([
        { label: kind === 'window' ? l('screenShareChooseWindow') : l('screenShareChooseScreen'), enabled: false },
        { type: 'separator' }
      ].concat(sources.map(function (source) {
        const item = { label: source.name, click: () => { chosen = source } }
        if (source.appIcon && !source.appIcon.isEmpty()) {
          item.icon = source.appIcon.resize({ width: 16, height: 16 })
        }
        return item
      })))
      menu.on('menu-will-close', () => setTimeout(resolve, 0))
      const b = pending.view.getBounds()
      menu.popup({ window: pending.win, x: Math.round(b.x + b.width / 2 - 120), y: Math.round(b.y + b.height - 140) })
    })
    pending.finish(chosen ? { video: chosen } : null)
  },

  // Share a Tab: the tabs of the task you're in, over the page (pages/screenShare)
  showTabs: async function (key) {
    const pending = screenShare.pending.get(key)
    if (!pending) return
    const win = pending.win
    const entry = windowOverlay(screenShare.views, win, 'screenShare')
    const view = entry.view
    if (!entry.fit) {
      // Esc: no tab, caught here as well as by the list, so it works wherever the keyboard is in it
      view.webContents.on('before-input-event', function (e, input) {
        if (input.type !== 'keyDown' || input.key !== 'Escape') return
        e.preventDefault()
        for (const [, other] of screenShare.pending) {
          if (other.win === win) other.finish(null)
        }
      })
      entry.fit = function () {
        if (!win.isDestroyed()) {
          const b = win.getContentBounds()
          view.setBounds({ x: 0, y: 0, width: b.width, height: b.height })
        }
      }
      win.on('resize', entry.fit)
    }
    win.getContentView().addChildView(view)
    entry.fit()
    const tabs = await screenShare.tabsOf(pending)
    await entry.ready
    if (view.webContents.isDestroyed() || !screenShare.pending.has(key)) return
    view.webContents.send('screenShareTabs', {
      page: pending.view.getBounds(),
      dark: nativeTheme.shouldUseDarkColors,
      tabs: tabs,
      strings: {
        title: l('screenShareChooseTab'),
        share: l('screenShareShare'),
        cancel: l('screenShareCancel'),
        thisTab: l('screenShareThisTab'),
        notLoaded: l('screenShareNotLoaded')
      }
    })
    view.webContents.focus()
    // the toast it came from was just taken away, and the window gives its own UI the keys back as that
    // settles: the list takes them again after it, so Esc, Enter and the arrows reach it
    setTimeout(function () {
      if (!view.webContents.isDestroyed() && screenShare.pending.has(key)) view.webContents.focus()
    }, 80)
  },
  hideTabs: function (win) {
    const entry = screenShare.views.get(win)
    if (!entry || win.isDestroyed()) return
    let shown = false
    try { shown = win.getContentView().children.includes(entry.view) } catch (e) {}
    if (!shown) return
    try { win.getContentView().removeChildView(entry.view) } catch (e) {}
    // put away from here (Esc, the page gone): cleared, so the next time doesn't show this one's list first
    if (!entry.view.webContents.isDestroyed()) entry.view.webContents.send('screenShareTabsHide')
    // the keyboard back to the window's own UI, which gives it to the page
    const contents = getWindowWebContents(win)
    if (contents && !contents.isDestroyed()) contents.focus()
  },
  // from the window's own UI (js/browserUI.js): the task's tabs, in its order
  tabRequests: new Map(),
  nextTabRequest: 1,
  tabsOf: function (pending) {
    return new Promise(function (resolve) {
      const requestId = screenShare.nextTabRequest++
      const timeout = setTimeout(function () {
        screenShare.tabRequests.delete(requestId)
        resolve([])
      }, 3000)
      screenShare.tabRequests.set(requestId, function (list) {
        clearTimeout(timeout)
        resolve((Array.isArray(list) ? list : []).map(function (tab) {
          const page = viewMap[tab.id]
          const loaded = viewAlive(page) && !page.small
          return {
            id: String(tab.id),
            title: String(tab.title || ''),
            url: String(tab.url || ''),
            favicon: typeof tab.favicon === 'string' && /^(https?|data):/.test(tab.favicon) ? tab.favicon : null,
            current: loaded && page.webContents === pending.contents,
            loaded
          }
        }))
      })
      getWindowWebContents(pending.win)?.send('screenShareTabs', requestId)
    })
  },
  tabsPickerOf: function (sender) {
    for (const [win, entry] of screenShare.views) {
      if (entry.view.webContents === sender) {
        for (const [key, pending] of screenShare.pending) {
          if (pending.win === win) return { key, pending }
        }
      }
    }
    return null
  },
  shareTab: function (key, id) {
    const pending = screenShare.pending.get(key)
    if (!pending) return
    const page = viewMap[id]
    if (!viewAlive(page) || page.small) {
      pending.finish(null)
      return
    }
    const frame = page.webContents.mainFrame
    pending.finish(pending.request.audioRequested ? { video: frame, audio: frame } : { video: frame })
  }
}

// the tab list's answer (pages/screenShare): a tab's id, or none
ipc.on('screenShareTab', function (e, id) {
  const of = screenShare.tabsPickerOf(e.sender)
  if (!of) return
  if (typeof id === 'string' && id) {
    screenShare.shareTab(of.key, id)
  } else {
    of.pending.finish(null)
  }
})
ipc.on('screenShareTabsReply', function (e, requestId, list) {
  const answer = screenShare.tabRequests.get(requestId)
  if (answer) {
    screenShare.tabRequests.delete(requestId)
    answer(list)
  }
})

/*
While a page has your screen (a screen, a window or a tab), a bar says so, as Search's: "meet.google.com is
sharing your screen", with Stop, which ends it, and ×, which puts the bar away (the sharing goes on; it's back the
next time the page shares). The page tells when its sharing starts and ends (js/preload/screenShare.js); its
closing, or going to another page, ends it too. The bar is a small window of its own (pages/shareBar), above the
others and on every desktop, so it can be dragged anywhere on the screen: it first comes at the foot of the page
that's sharing, and stays wherever it's dragged to after that.
*/
const screenShareBar = {
  live: new Map(), // webContents id -> { contents, frames: Map(frame key -> WebFrameMain), host, dismissed, since }
  win: null,
  ready: null,
  showing: null, // the live entry the bar is about
  placedAt: null, // where Mini last put it, [x, y]: a move to anywhere else is a drag
  moved: null, // where it was dragged to, [x, y]
  GAP: 22,

  set: function (contents, frame, on) {
    const id = contents.id
    let entry = screenShareBar.live.get(id)
    const frameKey = frame.processId + ':' + frame.routingId
    if (on) {
      if (!entry) {
        let host = ''
        try { host = new URL(contents.getURL()).hostname } catch (e) {}
        entry = { contents, frames: new Map(), host, dismissed: false, since: Date.now() }
        screenShareBar.live.set(id, entry)
        const end = () => screenShareBar.end(id)
        const leave = function (e, url, isInPlace, isMainFrame) {
          if (isMainFrame && !isInPlace) end()
        }
        contents.once('destroyed', end)
        contents.on('did-start-navigation', leave)
        entry.unwatch = function () {
          contents.removeListener('destroyed', end)
          contents.removeListener('did-start-navigation', leave)
        }
      }
      entry.frames.set(frameKey, frame)
      entry.dismissed = false
      entry.since = Date.now()
    } else if (entry) {
      entry.frames.delete(frameKey)
      if (entry.frames.size === 0) {
        screenShareBar.end(id)
        return
      }
    }
    screenShareBar.update()
  },
  end: function (id) {
    const entry = screenShareBar.live.get(id)
    if (!entry) return
    screenShareBar.live.delete(id)
    if (entry.unwatch && !entry.contents.isDestroyed()) entry.unwatch()
    screenShareBar.update()
  },
  // the one the bar is about: the latest still sharing, not put away
  current: function () {
    let best = null
    for (const entry of screenShareBar.live.values()) {
      if (!entry.dismissed && (!best || entry.since > best.since)) best = entry
    }
    return best
  },
  window: function () {
    if (screenShareBar.win && !screenShareBar.win.isDestroyed()) return screenShareBar.win
    const bar = new BrowserWindow({
      width: 360,
      height: 80,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      acceptFirstMouse: true,
      webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false }
    })
    bar.setAlwaysOnTop(true, 'floating')
    bar.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    bar.webContents.on('will-navigate', e => e.preventDefault())
    // macOS tells of Mini's own placing as a move too: only a move away from where it was put is a drag
    bar.on('moved', function () {
      if (bar.isDestroyed()) return
      const at = bar.getPosition()
      const put = screenShareBar.placedAt
      if (!put || Math.abs(at[0] - put[0]) > 1 || Math.abs(at[1] - put[1]) > 1) screenShareBar.moved = at
    })
    bar.on('closed', function () {
      if (screenShareBar.win === bar) {
        screenShareBar.win = null
        screenShareBar.ready = null
      }
    })
    screenShareBar.win = bar
    screenShareBar.placedAt = null
    screenShareBar.ready = bar.loadURL('mini://app/pages/shareBar/index.html').catch(() => {})
    return bar
  },
  update: async function () {
    const showing = screenShareBar.current()
    if (!showing) {
      const bar = screenShareBar.win
      screenShareBar.showing = null
      if (!bar || bar.isDestroyed()) return
      // gone, not hidden: a hidden window would keep Mini open after its last window closes. Out of focus
      // first, when it's up
      if (!bar.isVisible()) {
        bar.destroy()
        return
      }
      bar.webContents.send('shareBarHide')
      setTimeout(function () {
        if (!screenShareBar.showing && !bar.isDestroyed()) bar.destroy()
      }, 220)
      return
    }
    const bar = screenShareBar.window()
    const fresh = screenShareBar.showing !== showing
    screenShareBar.showing = showing
    await screenShareBar.ready
    if (bar.isDestroyed() || screenShareBar.showing !== showing || !fresh) return
    const site = showing.host || l('screenShareThisSite')
    bar.webContents.send('shareBarShow', {
      site,
      text: l('screenShareSharing').replace('%s', site),
      stop: l('screenShareStop'),
      close: l('screenShareHideBar'),
      dark: nativeTheme.shouldUseDarkColors
    })
  },
  // the page has measured itself: where it was dragged to, or at the foot of the page that's sharing
  place: function (size) {
    const bar = screenShareBar.win
    const showing = screenShareBar.showing
    if (!bar || bar.isDestroyed() || !showing) return
    const width = Math.ceil(size.width)
    const height = Math.ceil(size.height)
    let x, y
    if (screenShareBar.moved) {
      ;[x, y] = screenShareBar.moved
      // still on a screen: else back at the foot of the page
      const on = electron.screen.getDisplayMatching({ x, y, width, height }).workArea
      if (x + width < on.x + 20 || x > on.x + on.width - 20 || y < on.y || y > on.y + on.height - 20) x = null
    }
    if (x == null) {
      const win = !showing.contents.isDestroyed() && getWindowFromViewContents(showing.contents)
      let area
      if (win && !win.isDestroyed()) {
        const content = win.getContentBounds()
        const page = miniToast.pageBounds(win)
        area = { x: content.x + page.x, y: content.y + page.y, width: page.width, height: page.height }
      } else {
        area = electron.screen.getPrimaryDisplay().workArea
      }
      x = area.x + (area.width - width) / 2
      y = area.y + area.height - screenShareBar.GAP - height
    }
    screenShareBar.placedAt = [Math.round(x), Math.round(y)]
    bar.setBounds({ x: Math.round(x), y: Math.round(y), width, height })
    if (!bar.isVisible()) bar.showInactive()
  },
  stop: function () {
    const live = screenShareBar.showing
    if (!live) return
    live.frames.forEach(function (frame) {
      try { frame.send('screenShareStop') } catch (err) {}
    })
  },
  close: function () {
    const live = screenShareBar.showing
    if (!live) return
    live.dismissed = true
    screenShareBar.update()
  }
}

// from the page (js/preload/screenShare.js): its sharing started, or the last of it ended
ipc.on('screenShareLive', function (e, on) {
  if (!e.senderFrame || e.sender.isDestroyed()) return
  screenShareBar.set(e.sender, e.senderFrame, !!on)
})
// from the bar (pages/shareBar)
const fromBar = e => screenShareBar.win && !screenShareBar.win.isDestroyed() && e.sender === screenShareBar.win.webContents
ipc.on('shareBarSize', function (e, size) {
  if (fromBar(e) && size) screenShareBar.place(size)
})
ipc.on('shareBarStop', function (e) {
  if (fromBar(e)) screenShareBar.stop()
})
ipc.on('shareBarClose', function (e) {
  if (fromBar(e)) screenShareBar.close()
})

function registerScreenShare (ses) {
  ses.setDisplayMediaRequestHandler(screenShare.handle)
}

app.whenReady().then(function () {
  registerScreenShare(session.defaultSession)
})
app.on('session-created', function (ses) {
  registerScreenShare(ses)
})
