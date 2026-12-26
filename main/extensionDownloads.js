/*
Chrome's downloads API for extensions (electron-chrome-extensions' is only stand-ins that do nothing): every
download Mini makes (main/download.js tells this file of each), to list, pause, resume, cancel, open and show,
and downloads an extension starts, under the name it asks for (always inside the download folder, never out of
it), asking where to save when it asks to. Kept between launches (userData/extensionDownloads.json), the latest
500, as Chrome keeps its list.
*/
const extensionDownloads = {
  items: new Map(), // id -> { id, item (DownloadItem, while there is one), details }
  lastId: 0,
  pending: [], // downloads an extension asked for, waiting for their DownloadItem: { url, options, extensionId, resolve, timer }
  loaded: false,
  file: () => path.join(app.getPath('userData'), 'extensionDownloads.json'),

  load: function () {
    if (extensionDownloads.loaded) return
    extensionDownloads.loaded = true
    try {
      const saved = JSON.parse(fs.readFileSync(extensionDownloads.file(), 'utf8'))
      for (const details of saved.items || []) {
        // one cut off by quitting: interrupted, as Chrome has it
        if (details.state === 'in_progress') Object.assign(details, { state: 'interrupted', error: 'USER_SHUTDOWN', canResume: false, paused: false })
        extensionDownloads.items.set(details.id, { id: details.id, item: null, details })
      }
      extensionDownloads.lastId = saved.lastId || 0
    } catch (e) {}
  },
  save: function () {
    clearTimeout(extensionDownloads.saveTimer)
    extensionDownloads.saveTimer = setTimeout(function () {
      const items = [...extensionDownloads.items.values()].map(e => e.details).slice(-500)
      fs.promises.writeFile(extensionDownloads.file(), JSON.stringify({ lastId: extensionDownloads.lastId, items })).catch(() => {})
    }, 500)
  },

  // ---- as Mini downloads ----

  /*
  An extension's download, as its DownloadItem comes (main/download.js asks, before placing it as its own): the
  name it asked for, in the download folder (its folders too, made as needed), or the save sheet. True when it
  was one of them, and placed here.
  */
  claim: function (item) {
    extensionDownloads.load()
    const url = item.getURL()
    const chain = item.getURLChain ? item.getURLChain() : [url]
    const i = extensionDownloads.pending.findIndex(p => chain.includes(p.url) || p.url === url)
    if (i === -1) return false
    const [request] = extensionDownloads.pending.splice(i, 1)
    clearTimeout(request.timer)
    const options = request.options
    const folder = downloadFolders.folder()
    let name = item.getFilename() || 'download'
    if (typeof options.filename === 'string' && options.filename) {
      // a relative path, its parts made safe: nothing above the folder, no hidden or reserved names
      const parts = options.filename.split(/[\\/]+/).map(p => p.replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^\.+/, '').trim()).filter(Boolean)
      if (parts.length) name = path.join(...parts)
    }
    const wanted = path.join(folder, name)
    if (!wanted.startsWith(folder + path.sep)) return false
    if (options.saveAs === true || (options.saveAs === undefined && settings.get('downloadAsk') !== false)) {
      item.setSaveDialogOptions({ defaultPath: wanted })
    } else {
      try { fs.mkdirSync(path.dirname(wanted), { recursive: true }) } catch (e) {}
      let file = wanted
      if (fs.existsSync(wanted)) {
        if (options.conflictAction === 'overwrite') file = wanted
        else if (options.conflictAction === 'prompt') {
          item.setSaveDialogOptions({ defaultPath: wanted })
          file = null
        } else file = downloadFolders.free(path.dirname(wanted), path.basename(wanted))
      }
      if (file) item.setSavePath(file)
    }
    item.miniExtensionRequest = request
    return true
  },
  details: function (entry) {
    const item = entry.item
    if (!item) return entry.details
    const state = item.getState()
    const file = item.getSavePath()
    const total = item.getTotalBytes()
    const d = entry.details
    Object.assign(d, {
      id: entry.id,
      url: item.getURLChain ? (item.getURLChain()[0] || item.getURL()) : item.getURL(),
      finalUrl: item.getURL(),
      referrer: d.referrer || '',
      filename: file || '',
      incognito: false,
      danger: 'safe',
      mime: item.getMimeType() || '',
      startTime: new Date((item.getStartTime() || Date.now() / 1000) * 1000).toISOString(),
      state: state === 'progressing' ? 'in_progress' : state === 'completed' ? 'complete' : 'interrupted',
      paused: item.isPaused(),
      canResume: item.canResume(),
      bytesReceived: item.getReceivedBytes(),
      totalBytes: total > 0 ? total : -1,
      fileSize: state === 'completed' ? item.getReceivedBytes() : (total > 0 ? total : -1),
      exists: state === 'completed' ? fs.existsSync(file) : true
    })
    if (state === 'cancelled') d.error = 'USER_CANCELED'
    else if (state === 'interrupted') d.error = 'NETWORK_FAILED'
    else delete d.error
    return d
  },
  // every download, from its start
  track: function (item, contents) {
    extensionDownloads.load()
    const id = ++extensionDownloads.lastId
    const request = item.miniExtensionRequest
    const entry = { id, item, details: { id } }
    if (request) {
      entry.details.byExtensionId = request.extensionId
      const extension = extensionAPI.loaded().get(request.extensionId)
      if (extension) entry.details.byExtensionName = extension.name
    }
    try {
      if (contents && !contents.isDestroyed()) entry.details.referrer = contents.getURL()
    } catch (e) {}
    extensionDownloads.items.set(id, entry)
    const before = Object.assign({}, extensionDownloads.details(entry))
    if (request) request.resolve(id)
    extensionAPI.emitAll('downloads.onCreated', [before], 'downloads')
    let last = before
    const changed = function () {
      const now = Object.assign({}, extensionDownloads.details(entry))
      const delta = { id }
      for (const key of ['url', 'finalUrl', 'filename', 'danger', 'mime', 'startTime', 'endTime', 'state', 'canResume', 'paused', 'error', 'totalBytes', 'fileSize', 'exists']) {
        if (now[key] !== last[key]) delta[key] = { previous: last[key], current: now[key] }
      }
      last = now
      if (Object.keys(delta).length > 1) extensionAPI.emitAll('downloads.onChanged', [delta], 'downloads')
    }
    item.on('updated', changed)
    item.once('done', function () {
      entry.details.endTime = new Date().toISOString()
      changed()
      entry.details = Object.assign({}, extensionDownloads.details(entry))
      entry.item = null
      extensionDownloads.save()
    })
    extensionDownloads.save()
  },

  entry: function (id) {
    extensionDownloads.load()
    const entry = extensionDownloads.items.get(id)
    if (!entry) throw new Error('Invalid download id ' + id)
    return entry
  },
  matches: function (d, q) {
    if (q.id !== undefined && d.id !== q.id) return false
    if (q.url !== undefined && d.url !== q.url) return false
    if (q.finalUrl !== undefined && d.finalUrl !== q.finalUrl) return false
    if (q.filename !== undefined && d.filename !== q.filename) return false
    if (q.state !== undefined && d.state !== q.state) return false
    if (q.paused !== undefined && d.paused !== q.paused) return false
    if (q.mime !== undefined && d.mime !== q.mime) return false
    if (q.exists !== undefined && d.exists !== q.exists) return false
    if (q.danger !== undefined && d.danger !== q.danger) return false
    if (q.error !== undefined && d.error !== q.error) return false
    if (q.urlRegex) { try { if (!new RegExp(q.urlRegex).test(d.url)) return false } catch (e) { return false } }
    if (q.finalUrlRegex) { try { if (!new RegExp(q.finalUrlRegex).test(d.finalUrl)) return false } catch (e) { return false } }
    if (q.filenameRegex) { try { if (!new RegExp(q.filenameRegex).test(d.filename)) return false } catch (e) { return false } }
    if (q.startedBefore && !(d.startTime < new Date(q.startedBefore).toISOString())) return false
    if (q.startedAfter && !(d.startTime > new Date(q.startedAfter).toISOString())) return false
    if (q.endedBefore && !(d.endTime && d.endTime < new Date(q.endedBefore).toISOString())) return false
    if (q.endedAfter && !(d.endTime && d.endTime > new Date(q.endedAfter).toISOString())) return false
    if (q.totalBytesGreater !== undefined && !(d.totalBytes > q.totalBytesGreater)) return false
    if (q.totalBytesLess !== undefined && !(d.totalBytes < q.totalBytesLess)) return false
    if (q.totalBytes !== undefined && d.totalBytes !== q.totalBytes) return false
    if (Array.isArray(q.query) && q.query.length) {
      const text = (d.url + ' ' + d.filename).toLowerCase()
      for (const term of q.query) {
        const t = String(term).toLowerCase()
        if (t.startsWith('-') ? text.includes(t.slice(1)) : !text.includes(t)) return false
      }
    }
    return true
  },
  search: function (q = {}) {
    extensionDownloads.load()
    let list = [...extensionDownloads.items.values()].map(e => Object.assign({}, extensionDownloads.details(e)))
    list = list.filter(d => extensionDownloads.matches(d, q))
    const order = Array.isArray(q.orderBy) ? q.orderBy : ['-startTime']
    list.sort(function (a, b) {
      for (const key of order) {
        const desc = key.startsWith('-')
        const k = desc ? key.slice(1) : key
        if (a[k] === b[k]) continue
        return (a[k] > b[k] ? 1 : -1) * (desc ? -1 : 1)
      }
      return 0
    })
    const limit = q.limit === undefined ? 1000 : q.limit
    return limit === 0 ? list : list.slice(0, limit)
  }
}

extensionAPI.define('downloads', 'downloads', {
  download: function (ctx, options = {}) {
    let url
    try {
      url = new URL(options.url).href
    } catch (e) {
      throw new Error('Invalid URL')
    }
    if (options.method && options.method !== 'GET') throw new Error('Only GET downloads are available')
    if (typeof options.filename === 'string' && (path.isAbsolute(options.filename) || options.filename.split(/[\\/]/).includes('..'))) {
      throw new Error('Invalid filename')
    }
    return new Promise(function (resolve, reject) {
      const request = { url, options, extensionId: ctx.id, resolve }
      request.timer = setTimeout(function () {
        const i = extensionDownloads.pending.indexOf(request)
        if (i !== -1) extensionDownloads.pending.splice(i, 1)
        reject(new Error('Download failed to start'))
      }, 30000)
      extensionDownloads.pending.push(request)
      const headers = {}
      for (const h of options.headers || []) {
        if (h && h.name) headers[h.name] = h.value
      }
      // a page's own blob: address only that page can download
      if (ctx.sender && !ctx.sender.isDestroyed() && /^(blob|data):/.test(url)) ctx.sender.downloadURL(url, { headers })
      else ctx.ses.downloadURL(url, { headers })
    })
  },
  search: (ctx, query) => extensionDownloads.search(query || {}),
  pause: function (ctx, id) {
    const entry = extensionDownloads.entry(id)
    if (!entry.item || entry.item.getState() !== 'progressing') throw new Error('Download must be in progress')
    entry.item.pause()
  },
  resume: function (ctx, id) {
    const entry = extensionDownloads.entry(id)
    if (!entry.item || !entry.item.canResume()) throw new Error('Download must be resumable')
    entry.item.resume()
  },
  cancel: function (ctx, id) {
    const entry = extensionDownloads.entry(id)
    if (entry.item && entry.item.getState() === 'progressing') entry.item.cancel()
  },
  erase: function (ctx, query) {
    const ids = extensionDownloads.search(Object.assign({}, query || {}, { limit: 0 })).map(d => d.id)
    for (const id of ids) {
      const entry = extensionDownloads.items.get(id)
      if (entry && entry.item && entry.item.getState() === 'progressing') continue
      extensionDownloads.items.delete(id)
      extensionAPI.emitAll('downloads.onErased', [id], 'downloads')
    }
    extensionDownloads.save()
    return ids
  },
  removeFile: async function (ctx, id) {
    const entry = extensionDownloads.entry(id)
    const d = extensionDownloads.details(entry)
    if (d.state !== 'complete') throw new Error('Download must be complete')
    await fs.promises.unlink(d.filename).catch(() => {})
    const before = d.exists
    d.exists = false
    if (before) extensionAPI.emitAll('downloads.onChanged', [{ id, exists: { previous: true, current: false } }], 'downloads')
    extensionDownloads.save()
  },
  open: async function (ctx, id) {
    if (!extensionAPI.permitted(ctx.extension, 'downloads.open')) throw new Error('The downloads.open permission is needed')
    const d = extensionDownloads.details(extensionDownloads.entry(id))
    if (d.state !== 'complete') throw new Error('Download must be complete')
    await shell.openPath(d.filename)
  },
  show: function (ctx, id) {
    const d = extensionDownloads.details(extensionDownloads.entry(id))
    if (d.filename) shell.showItemInFolder(d.filename)
    return true
  },
  showDefaultFolder: function () {
    shell.openPath(downloadFolders.folder())
  },
  getFileIcon: async function (ctx, id, options = {}) {
    const d = extensionDownloads.details(extensionDownloads.entry(id))
    if (!d.filename) throw new Error('Download has no file')
    const size = options.size === 16 ? 'small' : options.size === 32 ? 'normal' : 'normal'
    return (await app.getFileIcon(d.filename, { size })).toDataURL()
  },
  acceptDanger: function () {},
  setUiOptions: function () {},
  setShelfEnabled: function () {}
})
