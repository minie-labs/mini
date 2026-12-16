/*
Wraps APIs that are only available in the main process in IPC messages, so that the BrowserWindow can use them
*/

ipc.handle('startFileDrag', function (e, path) {
  app.getFileIcon(path, {}).then(function (icon) {
    e.sender.startDrag({
      file: path,
      icon: icon
    })
  })
})

// where the window's buttons sit, from the top: centred in the tabs' row, which is taller down the side
// (44px) than across the top (36px); js/sidebar.js says which
ipc.handle('setWindowButtonsY', function (e, y, x) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win && process.platform === 'darwin' && typeof y === 'number') {
    const state = windows.getState(win)
    state.windowButtonsY = y
    // and from the left: 16, or further along when the column is on the window's right
    state.windowButtonsX = typeof x === 'number' ? x : 16
    win.setWindowButtonPosition({ x: state.windowButtonsX, y: y })
  }
})

// the sidebar hides the traffic lights while it is folded away, so they don't sit over the page
ipc.handle('setWindowButtonVisibility', function (e, visible) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win && process.platform === 'darwin') {
    windows.getState(win).windowButtonsWanted = visible
    showWindowButtons(win)
  }
})

// shown when the sidebar wants them, unless Mini draws its own in their place (the Icons only column,
// narrower than the three of them in a row: js/navbar/trafficLights.js stacks them down it)
function showWindowButtons (win) {
  const state = windows.getState(win)
  const visible = state.windowButtonsWanted !== false && !state.windowButtonsReplaced
  if (state.windowButtonsShown === visible) {
    return
  }
  state.windowButtonsShown = visible
  win.setWindowButtonVisibility(visible)
  // macOS puts them back at its own spot when they're shown again (Electron still reports the old
  // one): set where they go again, centred in the tab bar's row as when the window was made
  if (visible) {
    win.setWindowButtonPosition({ x: state.windowButtonsX || 16, y: state.windowButtonsY || 15 })
  }
}

ipc.handle('setWindowButtonsReplaced', function (e, on) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win && process.platform === 'darwin') {
    windows.getState(win).windowButtonsReplaced = !!on
    showWindowButtons(win)
  }
})

// the green button, as macOS's: into full screen, or out
ipc.handle('toggleFullScreen', function (e) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) {
    win.setFullScreen(!win.isFullScreen())
  }
})

// the window that asked, or none: one that closed as it asked doesn't throw (main/windowManagement.js)
function senderWindow (e) {
  const win = windows.windowFromContents(e.sender)?.win
  return win && !win.isDestroyed() ? win : null
}

ipc.handle('showOpenDialog', async function (e, options) {
  const win = senderWindow(e)
  if (!win) return []
  const result = await dialog.showOpenDialog(win, options)
  return result.filePaths
})

ipc.handle('showSaveDialog', async function (e, options) {
  const win = senderWindow(e)
  if (!win) return undefined
  const result = await dialog.showSaveDialog(win, options)
  return result.filePath
})

ipc.handle('addWordToSpellCheckerDictionary', function (e, word) {
  session.fromPartition('persist:webcontent').addWordToSpellCheckerDictionary(word)
})

/* a signed-out task's own cookies, sign-ins, site data and cache (js/webviews.js, partitionForTab) */
function clearPartition (partition) {
  const ses = session.fromPartition(partition)
  return ses.clearStorageData()
    .then(() => ses.clearCache())
    .then(() => ses.clearHostResolverCache())
    .then(() => ses.clearAuthCache())
}

// a signed-out task is gone: nothing it was signed in to is kept
ipc.handle('clearTaskStorage', function (e, partition) {
  if (typeof partition !== 'string' || !/^(persist:task-|private-task-)[0-9]+$/.test(partition)) {
    return
  }
  return clearPartition(partition)
})

// every signed-out task's storage there is
function taskPartitions () {
  try {
    return fs.readdirSync(path.join(app.getPath('userData'), 'Partitions'))
      .filter(name => /^task-[0-9]+$/.test(name))
      .map(name => 'persist:' + name)
  } catch (e) {
    return []
  }
}

ipc.handle('clearStorageData', function () {
  // the signed-out tasks' storage is browsing data too
  return Promise.all(taskPartitions().map(clearPartition)).catch(() => {})
    .then(() => session.fromPartition('persist:webcontent').clearStorageData())
  /* It's important not to delete data from file:// from the default partition, since that would also remove internal browser data (such as bookmarks). However, HTTP data does need to be cleared, as there can be leftover data from loading external resources in the browser UI */
    .then(function () {
      return session.defaultSession.clearStorageData({ origin: 'http://' })
    })
    .then(function () {
      return session.defaultSession.clearStorageData({ origin: 'https://' })
    })
    .then(function () {
      return session.fromPartition('persist:webcontent').clearCache()
    })
    .then(function () {
      return session.fromPartition('persist:webcontent').clearHostResolverCache()
    })
    .then(function () {
      return session.fromPartition('persist:webcontent').clearAuthCache()
    })
    .then(function () {
      return session.defaultSession.clearCache()
    })
    .then(function () {
      return session.defaultSession.clearHostResolverCache()
    })
    .then(function () {
      return session.defaultSession.clearAuthCache()
    })
})

/* window actions */

ipc.handle('minimize', function (e) {
  const win = senderWindow(e)
  if (!win) return
  win.minimize()
  // workaround: the window doesn't always emit this event itself, so tell the UI directly
  e.sender.send('minimize')
})

ipc.handle('maximize', function (e) {
  const win = senderWindow(e)
  if (!win) return
  win.maximize()
  // workaround: the window doesn't always emit this event itself, so tell the UI directly
  e.sender.send('maximize')
})

ipc.handle('unmaximize', function (e) {
  const win = senderWindow(e)
  if (!win) return
  win.unmaximize()
  // workaround: the window doesn't always emit this event itself, so tell the UI directly
  e.sender.send('unmaximize')
})

ipc.handle('close', function (e) {
  senderWindow(e)?.close()
})

ipc.handle('setFullScreen', function (e, fullScreen) {
  senderWindow(e)?.setFullScreen(!!fullScreen)
})

// a downloaded file's icon, as Finder shows it, for the downloads popover (js/downloadManager.js)
ipc.handle('downloadFileIcon', async function (e, path) {
  if (typeof path !== 'string' || !path) return null
  try {
    const icon = await app.getFileIcon(path, { size: 'normal' })
    return icon.isEmpty() ? null : icon.toDataURL()
  } catch (err) {
    return null
  }
})

// which downloaded files are still where they were saved (the Downloads page: Moved or deleted)
ipc.handle('downloadFilesExist', function (e, paths) {
  return (Array.isArray(paths) ? paths : []).slice(0, 1000).map(p => typeof p === 'string' && fs.existsSync(p))
})

/*
A file shown in the Finder (Explorer, the file manager): the downloads popover's magnifier and its menu, the
Downloads page, the download toast. macOS does nothing at all for a file that's no longer where it was saved
(moved, renamed, deleted since), which looked like the button not working: then its folder opens instead, or
the Downloads folder if that's gone too. (Through the main process: electron/electron#38540.)
*/
function revealFile (file) {
  if (typeof file !== 'string' || !file) return
  if (fs.existsSync(file)) {
    shell.showItemInFolder(file)
    return
  }
  const folder = path.dirname(file)
  shell.openPath(fs.existsSync(folder) ? folder : app.getPath('downloads'))
}

ipc.handle('showItemInFolder', function (e, file) {
  revealFile(file)
})

ipc.on('newWindow', function (e, customArgs) {
  createWindow(customArgs)
})

ipc.handle('clipboardReadText', function() {
  return clipboard.readText()
})

ipc.on('clipboardWriteItem', function(e, data) {
  clipboard.write([new ClipboardItem(data)])
    .catch(e => console.log(e))
})
