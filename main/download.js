const currrentDownloadItems = {}

ipc.on('cancelDownload', function (e, path) {
  if (currrentDownloadItems[path]) {
    currrentDownloadItems[path].cancel()
  }
})

// Pause and Resume, from the Downloads page (pages/downloads): said back at once, as Electron's own update
// for a paused download may not come until it moves again
function tellPaused (path) {
  const item = currrentDownloadItems[path]
  if (!item) return
  windows.getAll().forEach(function (win) {
    sendIPCToWindow(win, 'download-info', {
      path: item.getSavePath(),
      name: path.split(/[\\/]/).pop(),
      status: 'progressing',
      paused: item.isPaused(),
      url: downloadLink(item),
      size: { received: item.getReceivedBytes(), total: item.getTotalBytes() }
    })
  })
}
ipc.on('pauseDownload', function (e, path) {
  if (currrentDownloadItems[path] && !currrentDownloadItems[path].isPaused()) {
    currrentDownloadItems[path].pause()
    tellPaused(path)
  }
})
ipc.on('resumeDownload', function (e, path) {
  const item = currrentDownloadItems[path]
  if (item && item.isPaused() && item.canResume()) {
    item.resume()
    tellPaused(path)
  }
})

/*
Where a download goes, as Search's (Settings › General › Downloads): straight to the folder chosen there
(Downloads unless another), under its own name, or a free one beside a file already called that ("report
(1).pdf"), with Ask where to save each file turned off. On, as it is unless turned off, macOS's save sheet asks,
opened at that folder.
*/
const downloadFolders = {
  // the folder chosen, if it's still there to write to; else Downloads
  folder: function () {
    const chosen = settings.get('downloadFolder')
    if (typeof chosen === 'string' && chosen) {
      try {
        if (fs.statSync(chosen).isDirectory()) {
          fs.accessSync(chosen, fs.constants.W_OK)
          return chosen
        }
      } catch (e) {}
    }
    return app.getPath('downloads')
  },
  // the name it's saved as: only its last part (never a path out of the folder), free in the folder
  free: function (folder, name) {
    const base = path.basename(String(name || '')).replace(/^\.+/, '') || 'download'
    const ext = path.extname(base)
    const stem = base.slice(0, base.length - ext.length)
    let file = path.join(folder, base)
    for (let n = 1; fs.existsSync(file) || downloadFolders.taken.has(file); n++) {
      file = path.join(folder, stem + ' (' + n + ')' + ext)
    }
    return file
  },
  // names given to downloads still coming in, which aren't on disk yet under that name
  taken: new Set(),
  // the folder as Settings shows it: ~ for the home folder
  shown: function (folder) {
    const home = app.getPath('home')
    return folder === home || folder.startsWith(home + path.sep) ? '~' + folder.slice(home.length) : folder
  },
  place: function (item) {
    // on unless turned off
    if (settings.get('downloadAsk') !== false) {
      item.setSaveDialogOptions({ defaultPath: path.join(downloadFolders.folder(), path.basename(item.getFilename() || 'download')) })
      return
    }
    const file = downloadFolders.free(downloadFolders.folder(), item.getFilename())
    downloadFolders.taken.add(file)
    item.once('done', () => downloadFolders.taken.delete(file))
    item.setSavePath(file)
  }
}

// Settings shows where files go (once settings are read: set before, it would be written over them)
app.whenReady().then(function () {
  settings.listen('downloadFolder', function () {
    const shown = downloadFolders.shown(downloadFolders.folder())
    if (settings.get('downloadFolderShown') !== shown) settings.set('downloadFolderShown', shown)
  })
})

// Change… in Settings: a folder picked, from Settings only
ipc.on('chooseDownloadFolder', async function (e) {
  if (!e.sender.getURL().startsWith('mini://app/pages/settings/')) return
  // a sheet on the Settings tab's window
  const win = getWindowFromViewContents(e.sender) || BaseWindow.getFocusedWindow()
  const options = {
    defaultPath: downloadFolders.folder(),
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: l('ssDownloadFolderChoose')
  }
  const answer = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
  if (!answer.canceled && answer.filePaths && answer.filePaths[0]) settings.set('downloadFolder', answer.filePaths[0])
})

function isAttachment (header) {
  return /^\s*attache*?ment/i.test(header)
}

/*
A download's address, as Copy Address gives it: the one asked for, before any redirect (as Chrome's). The one it
was redirected to is often signed to last minutes (a GitHub release's file goes to release-assets.githubusercontent.com
with an expiry), and copied, it soon stopped working.
*/
function downloadLink (item) {
  const chain = item.getURLChain ? item.getURLChain() : []
  return (chain && chain[0]) || item.getURL()
}

/*
Keep downloads in the cache (Settings › General › Downloads), off unless turned on: Chromium keeps a copy of a
download in its web cache as it does a page's, so a file deleted stayed there (a 95 MB .rpm took 95 MB again in
Cache_Data), and the same link opened again came from that copy at once. Off, once a download ends (done,
stopped or failed), the cache of the sites it came from is cleared: its own copy, and what else of those sites
is kept, fetched again when next needed. Browsing's cache is left as it is.
*/
function dropCachedCopy (item, ses) {
  item.once('done', function () {
    if (settings.get('downloadCache') === true || !ses || typeof ses.clearData !== 'function') return
    const origins = new Set()
    const chain = (item.getURLChain && item.getURLChain()) || []
    chain.concat(item.getURL()).forEach(function (url) {
      try {
        const u = new URL(url)
        if (u.protocol === 'http:' || u.protocol === 'https:') origins.add(u.origin)
      } catch (e) {}
    })
    if (!origins.size) return
    ses.clearData({ dataTypes: ['cache'], origins: Array.from(origins) }).catch(e => console.warn('download cache', e))
  })
}

function downloadHandler (event, item, webContents) {
  dropCachedCopy(item, (webContents && !webContents.isDestroyed() && webContents.session) || this)
  let sourceWindow = windows.windowFromContents(webContents)?.win
  if (!sourceWindow) {
    sourceWindow = windows.getCurrent()
  }

  var savePathFilename
  // an extension's download goes where it asked (main/extensionDownloads.js); every download, extensions see
  if (!extensionDownloads.claim(item)) downloadFolders.place(item)
  extensionDownloads.track(item, webContents)
  // the toast goes where the download came from: a small window's page, else the browser window
  // (main/miniSmallWindow.js)
  const toastWindow = (miniSmallWindow.of(webContents) || {}).win || sourceWindow

  // send info to download manager
  sendIPCToWindow(sourceWindow, 'download-info', {
    path: item.getSavePath(),
    name: item.getFilename(),
    status: 'progressing',
    url: downloadLink(item),
    size: { received: 0, total: item.getTotalBytes() }
  })

  item.on('updated', function (e, state) {
    if (!savePathFilename) {
      savePathFilename = path.basename(item.getSavePath())
      // said at the foot of the page, as Search says it (main/miniToast.js)
      if (savePathFilename) miniToast.show(toastWindow, l('downloadToastDownloading').replace('%s', savePathFilename))
    }

    if (item.getSavePath()) {
      currrentDownloadItems[item.getSavePath()] = item
    }

    sendIPCToWindow(sourceWindow, 'download-info', {
      path: item.getSavePath(),
      name: savePathFilename,
      status: state,
      paused: item.isPaused(),
      url: downloadLink(item),
      size: { received: item.getReceivedBytes(), total: item.getTotalBytes() }
    })
  })

  item.once('done', function (e, state) {
    delete currrentDownloadItems[item.getSavePath()]
    // saved, with the file to show; or failed (not when it was cancelled: you know)
    if (state === 'completed') {
      miniToast.show(toastWindow, l('downloadToastSaved').replace('%s', savePathFilename || path.basename(item.getSavePath())), item.getSavePath())
    } else if (state === 'interrupted') {
      miniToast.show(toastWindow, l('downloadToastFailed'))
    }
    sendIPCToWindow(sourceWindow, 'download-info', {
      path: item.getSavePath(),
      name: savePathFilename,
      status: state,
      url: downloadLink(item),
      size: { received: item.getTotalBytes(), total: item.getTotalBytes() }
    })
  })
  return true
}

function isAccessAllowedFromContentPage (requestURL, contentPageURL) {
  // a page with no address yet, or one that isn't one: nothing allowed, rather than a throw
  let contentPage
  try { contentPage = new URL(contentPageURL) } catch (e) { return false }
  // If requestURL is the result of a redirect from an allowed URL, it should be allowed
  const redirectEntry = redirectCache.find(entry => entry.to === requestURL)
  return contentPage.searchParams.get('url') === requestURL || (redirectEntry && isAccessAllowedFromContentPage(redirectEntry.from, contentPageURL))
}

let redirectCache = [] // {from to, expiry}

setInterval(function () {
  redirectCache = redirectCache.filter(entry => entry.expiry >= Date.now())
}, 10000)

function listenForDownloadHeaders (ses) {
  ses.webRequest.onBeforeRedirect(function (details) {
    extensionWebRequest.observe('onBeforeRedirect', details)
    redirectCache.push({ from: details.url, to: details.redirectURL, expiry: Date.now() + 5000 })
  })

  ses.webRequest.onHeadersReceived(function (details, callback) {
    extensionWebRequest.observe('onHeadersReceived', details)
    if (details.resourceType === 'mainFrame' && details.responseHeaders) {
      let sourceWindow
      if (details.webContents) {
        sourceWindow = windows.windowFromContents(details.webContents)?.win
      }
      if (!sourceWindow) {
        sourceWindow = windows.getCurrent()
      }

      // workaround for https://github.com/electron/electron/issues/24334
      var typeHeader = details.responseHeaders[Object.keys(details.responseHeaders).filter(k => k.toLowerCase() === 'content-type')]
      var attachment = isAttachment(details.responseHeaders[Object.keys(details.responseHeaders).filter(k => k.toLowerCase() === 'content-disposition')])

      if (typeHeader instanceof Array && typeHeader.filter(t => t.includes('application/pdf')).length > 0 && !attachment) {
      // open in PDF viewer instead
        callback({ cancel: false })
        // Settings > Browsing > PDF viewer: the browser's own, left to show it
        if (settings.get('pdfViewer') === 'builtin') return
        sendIPCToWindow(sourceWindow, 'openPDF', {
          url: details.url,
          tabId: null
        })
        return
      }

      // whether this is a file being viewed in-browser or a page
      // Needed to save files correctly (a file shown in a tab must be saved as the file, not as a page)
      // It doesn't make much sense to have this here, but only one onHeadersReceived instance can be created per session
      const isFileView = typeHeader instanceof Array && !typeHeader.some(t => t.includes('text/html'))

      sendIPCToWindow(sourceWindow, 'set-file-view', {
        url: details.url,
        isFileView
      })
    }

    /*
    SECURITY POLICY EXCEPTION:
    reader and PDF internal pages get cross-origin access to resources in their url query parameters, and the main UI gets access to everything
    */

    const webContentsURL = details.webContents?.getURL()

    if (details.webContents &&
      (
        (webContentsURL === 'mini://app/index.html') ||
        (
          (webContentsURL.startsWith('mini://app/pages/pdfViewer') || webContentsURL.startsWith('mini://app/reader/')) &&
          isAccessAllowedFromContentPage(details.url, webContentsURL)
        ) ||
        // Translate Page's service (pages/translateService): the translation models, from their server only,
        // which doesn't say other sites may read them
        (
          webContentsURL.startsWith('mini://app/pages/translateService/') &&
          details.url.startsWith('https://services.minbrowser.org/bergamot-models-v1/')
        )
      )
    ) {
      const filteredHeaders = Object.fromEntries(
        Object.entries(details.responseHeaders).filter(([key, val]) => key.toLowerCase() !== 'access-control-allow-origin' && key.toLowerCase() !== 'access-control-allow-credentials')
      )

      callback({
        responseHeaders: {
          ...filteredHeaders,
          'Access-Control-Allow-Origin': 'mini://app',
          'Access-Control-Allow-Credentials': 'true'
        }
      })
      return
    }

    callback({ cancel: false })
  })
}

app.whenReady().then(function () {
  session.defaultSession.on('will-download', downloadHandler)
  listenForDownloadHeaders(session.defaultSession)
})

app.on('session-created', function (session) {
  session.on('will-download', downloadHandler)
  listenForDownloadHeaders(session)
})
