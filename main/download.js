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
      url: item.getURL(),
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

function isAttachment (header) {
  return /^\s*attache*?ment/i.test(header)
}

function downloadHandler (event, item, webContents) {
  let sourceWindow = windows.windowFromContents(webContents)?.win
  if (!sourceWindow) {
    sourceWindow = windows.getCurrent()
  }

  var savePathFilename
  // the toast goes where the download came from: a small window's page, else the browser window
  // (main/miniSmallWindow.js)
  const toastWindow = (miniSmallWindow.of(webContents) || {}).win || sourceWindow

  // send info to download manager
  sendIPCToWindow(sourceWindow, 'download-info', {
    path: item.getSavePath(),
    name: item.getFilename(),
    status: 'progressing',
    url: item.getURL(),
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
      url: item.getURL(),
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
      url: item.getURL(),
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
    redirectCache.push({ from: details.url, to: details.redirectURL, expiry: Date.now() + 5000 })
  })

  ses.webRequest.onHeadersReceived(function (details, callback) {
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
