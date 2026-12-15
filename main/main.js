const electron = require('electron')
const fs = require('fs')
const fsPromises = require("fs/promises")
const path = require('path')

const {
  app, // Module to control application life.
  protocol, // Module to control protocol handling
  BaseWindow, // Module to create native browser window.
  BrowserWindow,
  webContents,
  session,
  ipcMain: ipc,
  Menu, MenuItem,
  crashReporter,
  dialog,
  nativeTheme,
  desktopCapturer,
  shell,
  net,
  WebContentsView,
  clipboard,
  ClipboardItem
} = electron

/*
A page closing or navigating while something was being done to it (a script run in it, CSS put in by an
extension's tabs.insertCSS, which electron-chrome-extensions doesn't wait on) rejects with "Render frame was
disposed": nothing is wrong, the page is just gone, so it isn't reported. Every other unhandled rejection is,
as Node would.
*/
process.on('unhandledRejection', function (reason) {
  if (reason && /Render frame was disposed/.test(reason.message || String(reason))) return
  console.error('Unhandled promise rejection:', reason)
})

crashReporter.start({
  submitURL: 'https://github.com/minie-labs/mini',
  uploadToServer: false,
  compress: true
})

// mini -h, --help: how it's used, printed, and Mini quits (with --version, before anything opens)
if (process.argv.some(arg => arg === '-h' || arg === '--help')) {
  console.log(`Mini ${app.getVersion()}, a fast, minimal browser.

Usage:
  mini [options] [<url> | <file> ...]
  mini -s <words>

Opens each address or file in a new tab of the window in front, starting Mini if
it isn't running. With Mini already open, it's handed what was typed.

Arguments:
  <url>                 an address with its scheme: https://, http://, file://, mini://
  <file>                a page on this computer (.html, .htm, .mht, .mhtml, .pdf),
                        relative to the folder you're in

Options:
  -s <words>            searches the words with your search engine
                        (quote several: -s "two words"; give -s again for more)
  -h, --help            prints this and quits
  -v, --version         prints Mini's and Chromium's versions and quits
  --development-mode    Mini with data of its own and the developer menu

Examples:
  mini https://minibrowser.app
  mini index.html notes.pdf
  mini -s "moon landing"
  mini https://example.com -s "two words"

More: https://minibrowser.app/guide/#command-line`)
  process.exit()
}

if (process.argv.some(arg => arg === '-v' || arg === '--version')) {
  console.log('Mini: ' + app.getVersion())
  console.log('Chromium: ' + process.versions.chrome)
  process.exit()
}

/*
Started from a terminal (Mini -s "words"), Mini lets the terminal go at once, as `open` does: it starts again
on its own, away from the terminal, and this one ends. (A second launch with Mini already running hands its
arguments over and ends anyway.) Not while developing, where its output is wanted in the terminal.
*/
if (process.platform !== 'win32' && app.isPackaged && process.stdout.isTTY && !process.env.MINI_DETACHED) {
  try {
    require('child_process').spawn(process.execPath, process.argv.slice(1), {
      detached: true,
      stdio: 'ignore',
      cwd: process.cwd(),
      env: Object.assign({}, process.env, { MINI_DETACHED: '1' })
    }).unref()
    process.exit(0)
  } catch (e) {
    console.warn('could not start away from the terminal', e)
  }
}

let isInstallerRunning = false
const isDevelopmentMode = process.argv.some(arg => arg === '--development-mode')
const isDebuggingEnabled = process.argv.some(arg => arg === '--debug-browser')

function clamp (n, min, max) {
  return Math.max(Math.min(n, max), min)
}

if (process.platform === 'win32') {
  (async function () {
    var squirrelCommand = process.argv[1]
    if (squirrelCommand === '--squirrel-install' || squirrelCommand === '--squirrel-updated') {
      isInstallerRunning = true
      await registryInstaller.install()
    }
    if (squirrelCommand === '--squirrel-uninstall') {
      isInstallerRunning = true
      await registryInstaller.uninstall()
    }
    // what electron-squirrel-startup did (archived, so kept here): the Windows installer (Squirrel) starts Mini
    // with one of these after installing, updating or before removing it; Mini makes or removes its shortcuts
    // with the installer's Update.exe, then quits rather than opening a window
    const squirrelShortcut = {
      '--squirrel-install': '--createShortcut',
      '--squirrel-updated': '--createShortcut',
      '--squirrel-uninstall': '--removeShortcut'
    }[squirrelCommand]
    if (squirrelShortcut) {
      const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe')
      require('child_process').spawn(updateExe, [squirrelShortcut + '=' + path.basename(process.execPath)], { detached: true })
        .on('close', () => app.quit())
        .on('error', () => app.quit())
    } else if (squirrelCommand === '--squirrel-obsolete') {
      app.quit()
    }
  })()
}

if (isDevelopmentMode) {
  app.setPath('userData', app.getPath('userData') + '-development')
}

// workaround for flicker when focusing app (https://github.com/electron/electron/issues/17942)
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows', 'true')
// animated wheel scrolling on Windows and Linux; macOS already scrolls with native momentum
app.commandLine.appendSwitch('enable-smooth-scrolling')

/*
Mini was called Air. On its first launch, a Mini with no data of its own takes Air's (settings, history,
bookmarks, tabs, extensions, passwords: ~/Library/Application Support/Air, or Air-development, copied
beside it as Mini), its own pages' old air:// addresses in the saved tabs and settings rewritten to
mini://, and on a Mac the key Air's passwords and sites' cookies are locked with ("Air Safe Storage",
in the keychain) copied as Mini's, so nothing is lost and no one is signed out. macOS may ask once to let
it read that key. Air's own folder and key are left where they are. These are the only places Mini still
names Air (and air://): it's the old name being read.
*/
function carryOverFromAir (userData) {
  const fromAir = path.join(path.dirname(userData), path.basename(userData).replace(/^Mini/, 'Air'))
  if (fromAir === userData || fs.existsSync(path.join(userData, 'settings.json')) || !fs.existsSync(fromAir)) {
    return
  }
  try {
    fs.cpSync(fromAir, userData, { recursive: true, force: false, errorOnExist: false })
    // its own pages' addresses, in what's saved as text
    for (const name of ['sessionRestore.json', 'settings.json']) {
      const file = path.join(userData, name)
      if (fs.existsSync(file)) {
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('air://').join('mini://'))
      }
    }
    console.log('carried over from ' + fromAir)
  } catch (e) {
    console.warn('could not carry over from ' + fromAir, e.message)
  }
  // (tests carry a made-up profile over and leave the keychain alone)
  if (process.platform === 'darwin' && process.env.MINI_TEST_NO_KEYCHAIN !== '1') {
    const { spawnSync } = require('child_process')
    const has = spawnSync('/usr/bin/security', ['find-generic-password', '-s', 'Mini Safe Storage', '-a', 'Mini Key'])
    if (has.status === 0) return
    const old = spawnSync('/usr/bin/security', ['find-generic-password', '-s', 'Air Safe Storage', '-a', 'Air Key', '-w'], { encoding: 'utf8' })
    const secret = old.status === 0 ? old.stdout.trim() : ''
    // handed over on its input, so the key is never on a command line where other processes could read it
    if (secret && /^[A-Za-z0-9+/=]+$/.test(secret)) {
      spawnSync('/usr/bin/security', ['-i'], { input: 'add-generic-password -s "Mini Safe Storage" -a "Mini Key" -w "' + secret + '"\n' })
    }
  }
}
carryOverFromAir(app.getPath('userData'))

var userDataPath = app.getPath('userData')

settings.initialize(userDataPath)

if (settings.get('userSelectedLanguage')) {
  app.commandLine.appendSwitch('lang', settings.get('userSelectedLanguage'))
}

const browserPage = 'mini://app/index.html'

var mainMenu = null
var secondaryMenu = null
var appIsReady = false

// a second launch hands the running Mini its own arguments as typed, and where it was run (second-instance):
// the argv Chromium gives there has its switches added and moved first, so -s lost the words after it
const isFirstInstance = app.requestSingleInstanceLock({ argv: process.argv, cwd: process.cwd() })

if (!isFirstInstance) {
  app.quit()
  return
}

// the window's size and place (as it is when not maximized or full screen), and whether it's maximized,
// for the next launch: createWindow opens the first window as it was
var saveWindowBounds = function (win = windows.getCurrent()) {
  if (win && !win.isDestroyed()) {
    var bounds = Object.assign(win.getNormalBounds(), {
      maximized: win.isMaximized()
    })
    try {
      fs.writeFileSync(path.join(userDataPath, 'windowBounds.json'), JSON.stringify(bounds))
    } catch (e) {
      console.warn('window size not saved', e.message)
    }
  }
}

function sendIPCToWindow (window, action, data) {
  if (window && window.isDestroyed()) {
    console.warn('ignoring message ' + action + ' sent to destroyed window')
    return
  }
  // a small window in front (main/miniSmallWindow.js): the page's commands are its page's, the rest Mini's window's
  if (window && miniSmallWindow.ofWindow(window) && miniSmallWindow.menuAction(window, action)) {
    return
  }

  if (window && getWindowWebContents(window).isLoadingMainFrame()) {
    // immediately after a did-finish-load event, isLoading can still be true,
    // so wait a bit to confirm that the page is really loading
    setTimeout(function() {
      if (getWindowWebContents(window).isLoadingMainFrame()) {
        getWindowWebContents(window).once('did-finish-load', function () {
          getWindowWebContents(window).send(action, data || {})
        })
      } else {
         getWindowWebContents(window).send(action, data || {})
      }
    }, 0)
  } else if (window) {
    getWindowWebContents(window).send(action, data || {})
  } else {
    // a window opened for a page: the page in the task you were in, not a new one (js/sessionRestore.js)
    var window = createWindow(action === 'addTab' && data && data.url ? { opening: true } : {})
    getWindowWebContents(window).once('did-finish-load', function () {
      getWindowWebContents(window).send(action, data || {})
    })
  }
}

function openTabInWindow (url) {
  sendIPCToWindow(windows.getCurrent(), 'addTab', {
    url: url
  })
}

/*
Command line arguments, as Min's (https://github.com/minbrowser/min/wiki#command-line-arguments):

  Mini <url>              opens the address in a new tab (any scheme: https://, file://, mini://)
  Mini <file>             a local page (.html, .htm, .mht, .mhtml, .pdf), relative to where it was run
  Mini -s <words>         searches the words with the chosen search engine (quote several: -s "two words")
  Mini -h, --help         prints how it's used and quits (at the top of this file)
  Mini -v, --version      prints Mini's and Chromium's versions and quits (at the top of this file)
  Mini --development-mode Mini with its own data (Mini-development) and the developer menu

With Mini already running, a second launch hands its arguments to the running one (second-instance) and
quits, so they open in the window in front; relative files then resolve against the second launch's folder.
*/
// what the arguments ask to open: [{ url, search }]
function commandLineItems (argv, workingDir = process.cwd()) {
  const items = []
  if (!argv) {
    return items
  }
  argv.forEach(function (arg, idx) {
    if (!arg || idx === 0 || arg.toLowerCase() === __dirname.toLowerCase()) {
      return
    }
    if (argv[idx - 1] === '-s' && !arg.startsWith('-')) {
      // search: the words given to the search engine (js/menuRenderer.js)
      items.push({ url: arg, search: true })
    } else if (arg.startsWith('-')) {
      // a flag (-s, --development-mode, Chromium's own), not something to open
    } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(arg)) {
      // URL
      items.push({ url: arg })
    } else if (/\.(m?ht(ml?)?|pdf)$/i.test(arg) && fs.existsSync(path.resolve(workingDir, arg))) {
      // local files (.html, .htm, .mht, .mhtml, .pdf)
      items.push({ url: require('url').pathToFileURL(path.resolve(workingDir, arg)).href })
    }
  })
  return items
}

/*
To the window something was just opened in (`mini <url>`, `mini -s words`), from wherever you are: Mini shown
if it was hidden (⌘H), the window out of the Dock and in front, and Mini the app with the keys. On a Mac,
focusing a window doesn't make Mini the active app while Terminal is, so it takes the keys from it (steal).
*/
function bringForward (win) {
  if (!win || win.isDestroyed()) return
  if (process.platform === 'darwin') app.show()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (process.platform === 'darwin') app.focus({ steal: true })
  // on Windows, a window may only flash its taskbar button when another app has the keys: up top for a moment
  else if (process.platform === 'win32' && !win.isFocused()) {
    win.setAlwaysOnTop(true)
    win.focus()
    win.setAlwaysOnTop(false)
  }
}

// each in a new tab of the window in front (the "ready" event must occur before this can be used)
function handleCommandLineArguments (argv, workingDir = process.cwd(), win = windows.getCurrent()) {
  commandLineItems(argv, workingDir).forEach(item => sendIPCToWindow(win, 'addTab', item))
}

// the size every window opens at, as Search's do (App.swift: .defaultSize(width: 1180, height: 780))
const defaultWindowSize = { width: 1180, height: 780 }

// css/base.css, --frame, light and dark
// the window's frame: its own grey, or (Settings › Appearance › Advanced › Column in the page's colour) the
// page's, the column and the frame round a card one surface either way (css/barOptions.css)
function windowFrameColor () {
  if (settings.get('columnPageColor') === true) {
    return nativeTheme.shouldUseDarkColors ? '#1c1c1c' : '#ffffff'
  }
  return nativeTheme.shouldUseDarkColors ? '#131313' : '#f4f4f4'
}

// the theme changed (Settings › Appearance, or the system's): every window's background with it, or a
// see-through moment (the folded tabs out, over a card) shows the old one round the page
/*
Mini's version and build number (the commit count it was built from: scripts/buildNumber.js, kept in
dist/whatsnew.json at build time, since a packaged Mini has no history to count), as 0.1.0-rc.0 (3453):
macOS's About panel says it that way, and the other About (Windows, Linux) does too.
*/
function miniBuildNumber () {
  try {
    const build = JSON.parse(fs.readFileSync(path.join(__dirname, 'dist/whatsnew.json'), 'utf8')).build
    return /^\d+$/.test(String(build)) ? String(build) : null
  } catch (e) {
    return null
  }
}
/*
View › Full Screen once, as Search has it: macOS puts an item of its own (fn F) in every View menu beside Mini's
(⌃⌘F) unless told not to, before the menu is made.
*/
if (process.platform === 'darwin') {
  electron.systemPreferences.setUserDefault('NSFullScreenMenuItemEverywhere', 'boolean', false)
}

function miniVersionString () {
  const build = miniBuildNumber()
  return app.getVersion() + (build ? ' (' + build + ')' : '')
}
app.whenReady().then(function () {
  if (process.platform === 'darwin') {
    const build = miniBuildNumber()
    app.setAboutPanelOptions({ applicationName: 'Mini', applicationVersion: app.getVersion(), version: build || '' })
  }
})

app.whenReady().then(function () {
  const recolour = function () {
    windows.getAll().forEach(function (win) {
      if (!win.isDestroyed()) win.setBackgroundColor(windowFrameColor())
    })
  }
  nativeTheme.on('updated', recolour)
  // the frame's colour changed by the setting: the windows, and the frame round each card's corners
  let first = true
  settings.listen('columnPageColor', function () {
    if (first) {
      first = false
      return
    }
    recolour()
    pageChrome.remaskAll()
  })
})

function createWindow (customArgs = {}) {
  // which display to open on: the one Mini was last on, if it's still connected
  var lastBounds = null
  try {
    lastBounds = JSON.parse(fs.readFileSync(path.join(userDataPath, 'windowBounds.json'), 'utf-8'))
  } catch (e) {}

  // a second window takes the size of the one in front, a little down and to the right of it, as Search's do
  var front = windows.getCurrent()
  var frontBounds = (front && !front.isDestroyed() && !front.isFullScreen()) ? front.getBounds() : null

  // a tab dragged out to a point on the screen (js/navbar/tabBar.js): the window there, the tab under the pointer
  var at = customArgs.at && Number.isFinite(customArgs.at.x) && Number.isFinite(customArgs.at.y) ? customArgs.at : null

  var display = at
    ? electron.screen.getDisplayNearestPoint(at)
    : frontBounds
    ? electron.screen.getDisplayMatching(frontBounds)
    : (lastBounds ? electron.screen.getDisplayMatching(lastBounds) : electron.screen.getPrimaryDisplay())
  var area = display.workArea

  // the first window: the size it was left at last time (none saved: the default)
  var saved = !frontBounds && lastBounds && lastBounds.width > 0 && lastBounds.height > 0 ? lastBounds : null
  var size = frontBounds || saved || defaultWindowSize
  var width = Math.min(size.width, area.width)
  var height = Math.min(size.height, area.height)

  var x, y
  if (at) {
    x = at.x - 120
    y = at.y - 20
  } else if (frontBounds) {
    x = frontBounds.x + 28
    y = frontBounds.y + 28
  } else if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    // where it was too (kept on the screen below)
    x = saved.x
    y = saved.y
  } else {
    // centred on that display
    x = Math.round(area.x + (area.width - width) / 2)
    y = Math.round(area.y + (area.height - height) / 2)
  }

  // keep it on the screen
  var bounds = {
    x: clamp(x, area.x, (area.x + area.width) - width),
    y: clamp(y, area.y, (area.y + area.height) - height),
    width: width,
    height: height,
    maximized: !!(saved && saved.maximized)
  }

  return createWindowWithBounds(bounds, customArgs)
}

function createWindowWithBounds (bounds, customArgs) {
  const newWin = new BaseWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: (process.platform === 'win32' ? 400 : 320), // controls take up more horizontal space on Windows
    minHeight: 350,
    titleBarStyle: settings.get('useSeparateTitlebar') ? 'default' : 'hidden',
    trafficLightPosition: { x: 16, y: 15 }, // centred in the sidebar's top row; js/sidebar.js moves them for the top bar
    icon: appIconPath(), // Settings > Appearance > App icon (main/appIcon.js)
    frame: settings.get('useSeparateTitlebar'),
    alwaysOnTop: settings.get('windowAlwaysOnTop'),
    // the frame's colour (css/base.css, --frame): no white flash in dark mode, and it's what shows round a
    // card while the folded tabs are out and the browser UI over the page is see-through (js/sidebar.js)
    backgroundColor: windowFrameColor(),
  })

  // windows and linux always use a menu button in the upper-left corner instead
  // if frame: false is set, this won't have any effect, but it does apply on Linux if "use separate titlebar" is enabled
  if (process.platform !== 'darwin') {
    newWin.setMenuBarVisibility(false)
  }

  const mainView = new WebContentsView({
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      nodeIntegrationInWorker: true, // used by ProcessSpawner
      additionalArguments: [
        '--user-data-path=' + userDataPath,
        '--app-version=' + app.getVersion(),
        '--app-name=' + app.getName(),
        ...((isDevelopmentMode ? ['--development-mode'] : [])),
        '--window-id=' + windows.nextId,
        ...((windows.getAll().length === 0 ? ['--initial-window'] : [])),
        ...(windows.hasEverCreatedWindow ? [] : ['--launch-window']),
        ...(customArgs.initialTask ? ['--initial-task=' + customArgs.initialTask] : []),
        // New Private Window: it opens on a private task of its own (js/sessionRestore.js)
        ...(customArgs.privateWindow ? ['--private-window'] : []),
        // opened with something to open (a command line, a link): it goes in the last task, not a new one
        ...(customArgs.opening ? ['--opening'] : [])
      ]
    }
  })
  mainView.webContents.loadURL(browserPage)

  if (bounds.maximized) {
    newWin.maximize()

    mainView.webContents.once('did-finish-load', function () {
      sendIPCToWindow(newWin, 'maximize')
    })
  }

  const winBounds = newWin.getContentBounds()

  mainView.setBounds({x: 0, y: 0, width: winBounds.width, height: winBounds.height})
  // the browser UI paints its own background; transparent here so that, raised above the page while
  // the folded tabs are out, it shows the live page through everywhere but the tabs (js/sidebar.js)
  mainView.setBackgroundColor('#00000000')
  newWin.contentView.addChildView(mainView)
  // kept by name: the UI isn't always the bottom view any more
  newWin.minUIView = mainView

  // sometimes getContentBounds doesn't provide correct bounds until after the window has finished loading
  mainView.webContents.once('did-finish-load', function () {
    const winBounds = newWin.getContentBounds()
    mainView.setBounds({x: 0, y: 0, width: winBounds.width, height: winBounds.height})
  })

  mainView.webContents.ipc.on('set-window-title', function(e, title) {
    newWin.title = title
  })

  newWin.on('resize', function () {
    // The result of getContentBounds doesn't update until the next tick
    setTimeout(function () {
      const winBounds = newWin.getContentBounds()
      mainView.setBounds({x: 0, y: 0, width: winBounds.width, height: winBounds.height})
    }, 0)
  })

  // its size and place kept for the next launch: as it's resized or moved (the one used last wins, however
  // Mini is quit), and as it closes
  let savingBounds = null
  const keepBounds = function () {
    clearTimeout(savingBounds)
    savingBounds = setTimeout(() => saveWindowBounds(newWin), 400)
  }
  newWin.on('resized', keepBounds)
  newWin.on('moved', keepBounds)
  newWin.on('maximize', keepBounds)
  newWin.on('unmaximize', keepBounds)
  newWin.on('close', function () {
    clearTimeout(savingBounds)
    saveWindowBounds(newWin)
  })

  newWin.on('focus', function () {
    if (!windows.getState(newWin).isMinimized) {
      sendIPCToWindow(newWin, 'windowFocus')
    }
  })

  newWin.on('minimize', function () {
    sendIPCToWindow(newWin, 'minimize')
    windows.getState(newWin).isMinimized = true
  })

  newWin.on('restore', function () {
    windows.getState(newWin).isMinimized = false
  })

  newWin.on('maximize', function () {
    sendIPCToWindow(newWin, 'maximize')
  })

  newWin.on('unmaximize', function () {
    sendIPCToWindow(newWin, 'unmaximize')
  })
  
  newWin.on('focus', function () {
    sendIPCToWindow(newWin, 'focus')
    updateNewTaskItem(newWin)
    updateFileMenuItems(newWin)
  })

  newWin.on('blur', function () {
    // if the devtools for this window are focused, this check will be false, and we keep the focused class on the window
    if (BaseWindow.getFocusedWindow() !== newWin) {
      sendIPCToWindow(newWin, 'blur')
    }
  })

  // the window's top edge, to drag it by, while the tabs are folded away (main/miniDragStrip.js)
  miniDragStrip.watch(newWin)

  newWin.on('enter-full-screen', function () {
    sendIPCToWindow(newWin, 'enter-full-screen')
  })

  newWin.on('leave-full-screen', function () {
    sendIPCToWindow(newWin, 'leave-full-screen')
    // leaving fullscreen can bring the menu bar back; keep it hidden
    newWin.setMenuBarVisibility(false)
  })

  newWin.on('enter-html-full-screen', function () {
    sendIPCToWindow(newWin, 'enter-html-full-screen')
  })

  newWin.on('leave-html-full-screen', function () {
    sendIPCToWindow(newWin, 'leave-html-full-screen')
    // leaving HTML fullscreen can bring the menu bar back; keep it hidden
    newWin.setMenuBarVisibility(false)
  })

  /*
  Handles events from mouse buttons
  Unsupported on macOS, and on Linux, there is a default handler already,
  so registering a handler causes events to happen twice.
  See: https://github.com/electron/electron/issues/18322
  */
  if (process.platform === 'win32') {
    newWin.on('app-command', function (e, command) {
      if (command === 'browser-backward') {
        sendIPCToWindow(newWin, 'goBack')
      } else if (command === 'browser-forward') {
        sendIPCToWindow(newWin, 'goForward')
      }
    })
  }

  // prevent remote pages from being loaded using drag-and-drop, since they would have node access
  mainView.webContents.on('will-navigate', function (e, url) {
    if (url !== browserPage) {
      e.preventDefault()
    }
  })

  mainView.webContents.on('before-input-event', function(e, input) {
    sendIPCToWindow(newWin, 'before-input-event', input)
  })

  // just after: the window and its page are already on their way, and the Touch Bar isn't needed in
  // the first moments
  setImmediate(function () {
    if (!newWin.isDestroyed()) {
      newWin.setTouchBar(buildTouchBar())
    }
  })

  windows.addWindow(newWin)
  // a private window's tasks are all private: the menu bar's New Task greyed out while it's in front (main/menu.js)
  windows.getState(newWin).privateWindow = !!customArgs.privateWindow

  return newWin
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
/*
Widevine (Netflix, Spotify): castLabs' Electron (package.json) fetches it at startup, as Chrome does, in the
background. The first window doesn't wait for it: it's made first, as Mini is ready, before anything else
can want a window. Made after a wait, a page's response in the meantime (main/download.js) opened a window of
its own before mini:// was registered, blank, beside Mini's (seen on the first launch after an update,
while Widevine downloaded). Once it's there, in milliseconds; on the launch that fetches it, a DRM tab
opened in its first seconds plays after a reload.
*/
if (electron.components) {
  app.whenReady().then(() => electron.components.whenReady()).catch(e => console.warn('Widevine unavailable:', e))
}

app.whenReady().then(function () {
  settings.set('restartNow', false)
  appIsReady = true

  /* the installer launches the app to install registry items and shortcuts,
  but if that's happening, we shouldn't display anything */
  if (isInstallerRunning) {
    return
  }

  registerBundleProtocol(session.defaultSession)

  // launched to open something (a command line, a link): it goes in the task you were last in
  const newWin = createWindow({ opening: commandLineItems(process.argv).length > 0 || !!global.URLToOpen })

  getWindowWebContents(newWin).once('did-finish-load', function () {
    // if a URL was passed as a command line argument (probably because Mini is set as the default browser on Linux), open it.
    handleCommandLineArguments(process.argv, process.cwd(), newWin)
    // started from a terminal (`mini <url>`), away from it: macOS doesn't put Mini in front by itself
    if (commandLineItems(process.argv).length > 0) {
      bringForward(newWin)
    }

    // there is a URL from an "open-url" event (on Mac)
    if (global.URLToOpen) {
      // if there is a previously set URL to open (probably from opening a link on macOS), open it
      sendIPCToWindow(newWin, 'addTab', {
        url: global.URLToOpen
      })
      global.URLToOpen = null
    }
  })

  mainMenu = buildAppMenu()
  Menu.setApplicationMenu(mainMenu)
  updateFileMenuItems()
  createDockMenu()
})

app.on('open-url', function (e, url) {
  if (appIsReady) {
    sendIPCToWindow(windows.getCurrent(), 'addTab', {
      url: url
    })
  } else {
    global.URLToOpen = url // this will be handled later in the createWindow callback
  }
})

// handoff support for macOS
app.on('continue-activity', function(e, type, userInfo, details) {
  if (type === 'NSUserActivityTypeBrowsingWeb' && details.webpageURL) {
    e.preventDefault()
    sendIPCToWindow(windows.getCurrent(), 'addTab', {
      url: details.webpageURL
    })
  }
})

app.on('second-instance', function (e, argv, workingDir, additionalData) {
  // the second launch's arguments as it was given them, if it sent them
  if (additionalData && Array.isArray(additionalData.argv)) {
    argv = additionalData.argv
    workingDir = additionalData.cwd || workingDir
  }
  if (windows.getCurrent()) {
    // add a tab with the new URL, and take you to it
    handleCommandLineArguments(argv, workingDir)
    bringForward(windows.getCurrent())
  } else if (appIsReady) {
    // every window closed (Mini still running, on macOS): one opened for them
    const win = createWindow({ opening: commandLineItems(argv, workingDir).length > 0 })
    getWindowWebContents(win).once('did-finish-load', () => {
      handleCommandLineArguments(argv, workingDir, win)
      bringForward(win)
    })
  }
})

/**
 * Emitted when the application is activated, which usually happens when clicks on the applications's dock icon
 * https://github.com/electron/electron/blob/master/docs/api/app.md#event-activate-os-x
 *
 * Opens a new tab when all tabs are closed, and Mini is still open by clicking on the application dock icon
 */
app.on('activate', function (/* e, hasVisibleWindows */) {
  if (!windows.getCurrent() && appIsReady) { // sometimes, the event will be triggered before the app is ready, and creating new windows will fail
    createWindow()
  }
})

// quitting: each window, closing, lets its browser UI say goodbye first, then the quit carries on (main/windowManagement.js)
app.on('before-quit', function () {
  windows.quitting = true
})

// which window keeps the session saved (js/sessionRestore.js)
ipc.on('isSessionSaver', function (e) {
  e.returnValue = windows.isSessionSaver(e.sender)
})

// the keys to the browser of the window that asked (a new window wasn't always yet the one in front)
ipc.on('focusMainWebContents', function (e) {
  const asking = windows.windowFromContents(e.sender)
  const contents = asking ? getWindowWebContents(asking.win) : getWindowWebContents(windows.getCurrent())
  if (contents && !contents.isDestroyed()) contents.focus()
})

/*
A tab dragged out of a window and let go (js/navbar/tabBar.js): the other window of Mini's under the point,
the one used last if they overlap there, or none
*/
ipc.handle('windowAtPoint', function (e, at) {
  const source = windows.windowFromContents(e.sender)
  const found = windows.openWindows
    .filter(w => !w.closed && w !== source && !w.win.isDestroyed() && w.win.isVisible() && !w.win.isMinimized())
    .filter(function (w) {
      const b = w.win.getBounds()
      return at && at.x >= b.x && at.x < b.x + b.width && at.y >= b.y && at.y < b.y + b.height
    })
    .sort((a, b) => (b.state.lastFocused || 0) - (a.state.lastFocused || 0))[0]
  return found ? found.id : null
})

// a tab given to another window (js/navbar/tabContextMenu.js moveToWindow): shown there, the window in front
ipc.on('showTabInWindow', function (e, data) {
  const target = data && windows.openWindows.find(w => w.id === data.windowId && !w.closed)
  if (!target || target.win.isDestroyed()) return
  getWindowWebContents(target.win).send('showTab', data.tabId)
  target.win.focus()
})

// what a window has for the File menu's items to act on (main/menu.js updateFileMenuItems)
ipc.on('menuState', function (e, state) {
  const source = windows.windowFromContents(e.sender)
  if (!source) return
  windows.getState(source.win).menuState = state || {}
  if (source.win === windows.getCurrent()) updateFileMenuItems(source.win)
})

ipc.on('showSecondaryMenu', function (event, data) {
  if (!secondaryMenu) {
    secondaryMenu = buildAppMenu({ secondary: true })
  }
  updateFileMenuItems(windows.windowFromContents(event.sender)?.win, secondaryMenu)
  secondaryMenu.popup({
    x: data.x,
    y: data.y
  })
})

ipc.on('handoffUpdate', function(e, data) {
  if (app.setUserActivity && data.url && data.url.startsWith('http')) {
    app.setUserActivity('NSUserActivityTypeBrowsingWeb', {}, data.url)
  } else if (app.invalidateCurrentActivity) {
    app.invalidateCurrentActivity()
  }
})

ipc.on('quit', function () {
  app.quit()
})

ipc.on('tab-state-change', function(e, events) {
  const sourceWindowId = windows.windowFromContents(e.sender)?.id
  if (!sourceWindowId) {
    console.warn('warning: received tab state update from window after destruction, ignoring')
    return
  }
  windows.getAll().forEach(function(window) {
    if (getWindowWebContents(window).id !== e.sender.id) {
      getWindowWebContents(window).send('tab-state-change-receive', {
        sourceWindowId,
        events
      })
    }
  })
})

/*
A window closing on its own takes its tasks with it (js/sessionRestore.js): the other windows let them go,
and their pages are closed. Not as Mini quits, when every window closes in turn: the tasks are kept for
next time, and a window still to close mustn't save the session without them.
*/
ipc.on('window-tasks-closing', function (e, data) {
  // quitting, or the browser reloading (Developer › Reload Browser): every task kept for the next window
  if (windows.quitting || windows.reloadingBrowser || !data || !Array.isArray(data.events)) {
    return
  }
  const source = windows.windowFromContents(e.sender)
  // only a window really closing (main/windowManagement.js marks it first): not its page reloading
  if (!source || !source.win.uiClosing) {
    return
  }
  const sourceWindowId = source.id
  const others = windows.getAll().filter(w => getWindowWebContents(w) && getWindowWebContents(w).id !== e.sender.id)
  if (others.length === 0) {
    // the last window: nothing to tell, and its tasks stay for when a window opens again
    return
  }
  others.forEach(function (window) {
    getWindowWebContents(window).send('tab-state-change-receive', { sourceWindowId, events: data.events })
  })
  ;(data.tabIds || []).forEach(id => destroyView(id))
})

/*
A new window takes its tasks from one already open. Each request is answered once, by its own reply; with
no window to ask (or one that doesn't answer, closing), it starts from nothing rather than waiting forever.
*/
const tabStateRequests = new Map()
let lastTabStateRequest = 0
ipc.on('request-tab-state', function (e) {
  const otherWindow = windows.getAll().find(function (w) {
    const contents = getWindowWebContents(w)
    return contents && !contents.isDestroyed() && contents.id !== e.sender.id && !w.uiClosing && !w.uiClosed
  })
  if (!otherWindow) {
    e.returnValue = { tasks: [] }
    return
  }
  const requestId = ++lastTabStateRequest
  const timeout = setTimeout(function () {
    tabStateRequests.delete(requestId)
    e.returnValue = { tasks: [] }
  }, 3000)
  tabStateRequests.set(requestId, function (data) {
    clearTimeout(timeout)
    e.returnValue = data
  })
  getWindowWebContents(otherWindow).send('read-tab-state', requestId)
})

ipc.on('return-tab-state', function (e, data, requestId) {
  const answer = tabStateRequests.get(requestId)
  if (answer) {
    tabStateRequests.delete(requestId)
    answer(data)
  }
})

/* places service */

const placesPage = 'file://' + __dirname + '/js/places/placesService.html'

let placesWindow = null
let placesWindowReady = false

app.whenReady().then(function () {
  placesWindow = new BrowserWindow({
    width: 300,
    height: 300,
    show: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })

  placesWindow.loadURL(placesPage)

  placesWindow.webContents.once('did-finish-load', () => {
    placesWindowReady = true
  })
})

ipc.on('places-connect', function (e) {
  if (placesWindowReady) {
    placesWindow.webContents.postMessage('places-connect', null, e.ports)
  } else {
    placesWindow.webContents.once('did-finish-load', () => {
      placesWindow.webContents.postMessage('places-connect', null, e.ports)
    })
  }
})

// the browser UI's view, wherever it is in the window's stack of views
function getWindowUIView (win) {
  return win.minUIView || win.getContentView().children[0]
}

function getWindowWebContents (win) {
  return getWindowUIView(win).webContents
}

/* translate service */

const translatePage = 'mini://app/pages/translateService/index.html'
const translatePreload = __dirname + '/pages/translateService/translateServicePreload.js'

app.whenReady().then(function () {
  ipc.on('page-translation-session-create', function(e) {
    let translateWindow = new BrowserWindow({
      width: 300,
      height: 300,
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: translatePreload
      }
    })
  
    translateWindow.loadURL(translatePage)
    // translateWindow.webContents.openDevTools({mode: 'detach'})

    translateWindow.webContents.once('did-finish-load', function() {
      translateWindow.webContents.postMessage('page-translation-session-create', null, e.ports)
    })
  })
})

// where the pointer is in the window that asks, for bringing the folded tabs out (js/sidebar.js): null unless
// that window is in front
ipc.handle('pointerInWindow', function (e) {
  const w = windows.windowFromContents(e.sender)
  if (!w || w.win.isDestroyed() || !w.win.isFocused()) {
    return null
  }
  const bounds = w.win.getContentBounds()
  const point = electron.screen.getCursorScreenPoint()
  return { x: point.x - bounds.x, y: point.y - bounds.y, width: bounds.width, height: bounds.height }
})
