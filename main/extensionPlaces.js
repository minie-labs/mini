/*
Chrome's bookmarks, history, topSites, readingList and search APIs for extensions (main/extensionAPI.js), on
Mini's own history and bookmarks: the places service (js/places/placesService.js), reached as the browser UI
reaches it, over a port of its own.

Mini's bookmarks are pages marked as bookmarked, with tags rather than folders. To an extension they're Chrome's
tree: the root ("0"), Bookmarks ("1", every bookmark without a tag) and Other Bookmarks ("2", empty), and a
folder in Bookmarks for each tag, holding the bookmarks whose first tag it is. Making a folder makes a tag;
moving a bookmark into one gives it that tag. Ids are kept (userData/extensionBookmarkIds.json), as Chrome's
are, so an extension finds a bookmark again by its id.

What the places service says has changed (placesChanged), whether an extension or Mini did it, becomes
bookmarks.onCreated / onRemoved / onChanged and history.onVisited / onVisitRemoved.
*/
const extensionPlaces = {
  port: null,
  pending: new Map(),
  lastCallback: 0,
  ids: null, // { next, urls: { url: id }, folders: { tag: id }, empty: [tags of folders with nothing in them yet] }
  idsFile: function () {
    return path.join(app.getPath('userData'), 'extensionBookmarkIds.json')
  },
  loadIds: function () {
    if (extensionPlaces.ids) return extensionPlaces.ids
    try {
      extensionPlaces.ids = JSON.parse(fs.readFileSync(extensionPlaces.idsFile(), 'utf8'))
    } catch (e) {}
    const ids = extensionPlaces.ids || {}
    extensionPlaces.ids = { next: ids.next || 100, urls: ids.urls || {}, folders: ids.folders || {}, empty: ids.empty || [] }
    return extensionPlaces.ids
  },
  saveIds: function () {
    fs.promises.writeFile(extensionPlaces.idsFile(), JSON.stringify(extensionPlaces.ids)).catch(() => {})
  },
  idOfUrl: function (url) {
    const ids = extensionPlaces.loadIds()
    if (!ids.urls[url]) {
      ids.urls[url] = String(ids.next++)
      extensionPlaces.saveIds()
    }
    return ids.urls[url]
  },
  idOfFolder: function (tag) {
    const ids = extensionPlaces.loadIds()
    if (!ids.folders[tag]) {
      ids.folders[tag] = String(ids.next++)
      extensionPlaces.saveIds()
    }
    return ids.folders[tag]
  },

  // ---- the places service ----

  connect: function () {
    if (extensionPlaces.port) return extensionPlaces.port
    if (!placesWindow || placesWindow.isDestroyed()) throw new Error('History isn\'t available')
    const { port1, port2 } = new electron.MessageChannelMain()
    const send = () => placesWindow.webContents.postMessage('places-connect', null, [port1])
    if (placesWindowReady) send()
    else placesWindow.webContents.once('did-finish-load', send)
    port2.on('message', function (e) {
      const data = e.data || {}
      const resolve = extensionPlaces.pending.get(data.callbackId)
      if (resolve) {
        extensionPlaces.pending.delete(data.callbackId)
        resolve(data.result)
      }
    })
    port2.start()
    extensionPlaces.port = port2
    return port2
  },
  invoke: function (data) {
    const port = extensionPlaces.connect()
    const callbackId = ++extensionPlaces.lastCallback + Math.random()
    return new Promise(function (resolve, reject) {
      const timer = setTimeout(function () {
        extensionPlaces.pending.delete(callbackId)
        reject(new Error('History didn\'t answer'))
      }, 10000)
      extensionPlaces.pending.set(callbackId, function (result) {
        clearTimeout(timer)
        resolve(result)
      })
      port.postMessage(Object.assign({}, data, { callbackId }))
    })
  },
  send: function (data) {
    extensionPlaces.connect().postMessage(data)
  },
  all: async function () {
    return (await extensionPlaces.invoke({ action: 'getAllPlaces' })) || []
  },
  update: function (url, fields, newVisit) {
    return extensionPlaces.invoke({ action: 'updatePlace', pageData: Object.assign({ url }, fields), flags: newVisit ? { isNewVisit: true } : {} })
  },

  // ---- bookmarks as Chrome's tree ----

  // a folder's tag, from its id ("1": none)
  tagOf: function (id) {
    const ids = extensionPlaces.loadIds()
    for (const tag in ids.folders) if (ids.folders[tag] === String(id)) return tag
    return null
  },
  urlOf: function (id) {
    const ids = extensionPlaces.loadIds()
    for (const url in ids.urls) if (ids.urls[url] === String(id)) return url
    return null
  },
  bookmarkNode: function (item, index) {
    const tag = item.tags && item.tags[0]
    return {
      id: extensionPlaces.idOfUrl(item.url),
      parentId: tag ? extensionPlaces.idOfFolder(tag) : '1',
      index: index || 0,
      title: item.title || item.url,
      url: item.url,
      dateAdded: (item.metadata && item.metadata.bookmarkedAt) || item.lastVisit || Date.now(),
      dateLastUsed: item.lastVisit || undefined,
      syncing: false
    }
  },
  folderNode: function (tag, index, children) {
    const node = { id: extensionPlaces.idOfFolder(tag), parentId: '1', index: index || 0, title: tag, dateAdded: 0, dateGroupModified: 0, syncing: false }
    if (children) node.children = children
    return node
  },
  // the whole tree, as Chrome describes it
  tree: async function () {
    const bookmarks = (await extensionPlaces.all()).filter(i => i.isBookmarked)
    const byTag = new Map()
    const untagged = []
    for (const item of bookmarks) {
      const tag = item.tags && item.tags[0]
      if (tag) {
        if (!byTag.has(tag)) byTag.set(tag, [])
        byTag.get(tag).push(item)
      } else {
        untagged.push(item)
      }
    }
    for (const tag of extensionPlaces.loadIds().empty) if (!byTag.has(tag)) byTag.set(tag, [])
    const folders = Array.from(byTag.keys()).sort().map((tag, i) => extensionPlaces.folderNode(tag, i, byTag.get(tag).map((item, j) => extensionPlaces.bookmarkNode(item, j))))
    const bar = { id: '1', parentId: '0', index: 0, title: 'Bookmarks', dateAdded: 0, folderType: 'bookmarks-bar', syncing: false, children: folders.concat(untagged.map((item, j) => extensionPlaces.bookmarkNode(item, folders.length + j))) }
    const other = { id: '2', parentId: '0', index: 1, title: 'Other Bookmarks', dateAdded: 0, folderType: 'other', syncing: false, children: [] }
    return { id: '0', title: '', dateAdded: 0, syncing: false, children: [bar, other] }
  },
  // every node, by id
  nodes: async function () {
    const found = new Map()
    const walk = function (node) {
      found.set(node.id, node)
      for (const child of node.children || []) walk(child)
    }
    walk(await extensionPlaces.tree())
    return found
  },
  nodeOrThrow: async function (id) {
    const node = (await extensionPlaces.nodes()).get(String(id))
    if (!node) throw new Error('Can\'t find bookmark for id.')
    return node
  },
  // a node without its children (what get and search give)
  bare: function (node) {
    const copy = Object.assign({}, node)
    delete copy.children
    return copy
  },
  itemOf: async function (url) {
    return extensionPlaces.invoke({ action: 'getPlace', pageData: { url } })
  },
  // a bookmark's first tag (its folder) set, keeping its others
  withFolder: function (tags, parentId) {
    const tag = extensionPlaces.tagOf(parentId)
    const rest = (tags || []).filter(t => t !== tag)
    if (String(parentId) === '1' || String(parentId) === '2') return rest
    return tag ? [tag].concat(rest) : rest
  },
  historyItem: function (item) {
    return { id: extensionPlaces.idOfUrl(item.url), url: item.url, title: item.title || '', lastVisitTime: item.lastVisit || 0, visitCount: item.visitCount || 0, typedCount: 0 }
  }
}

// ---- bookmarks ----

extensionAPI.define('bookmarks', 'bookmarks', {
  get: async function (ctx, ids) {
    const nodes = await extensionPlaces.nodes()
    return [].concat(ids).map(function (id) {
      const node = nodes.get(String(id))
      if (!node) throw new Error('Can\'t find bookmark for id.')
      return extensionPlaces.bare(node)
    })
  },
  getChildren: async function (ctx, id) {
    return ((await extensionPlaces.nodeOrThrow(id)).children || []).map(extensionPlaces.bare)
  },
  getRecent: async function (ctx, count) {
    const list = Array.from((await extensionPlaces.nodes()).values()).filter(n => n.url)
    return list.sort((a, b) => b.dateAdded - a.dateAdded).slice(0, Math.max(1, count | 0)).map(extensionPlaces.bare)
  },
  getTree: async function () {
    return [await extensionPlaces.tree()]
  },
  getSubTree: async function (ctx, id) {
    return [await extensionPlaces.nodeOrThrow(id)]
  },
  search: async function (ctx, query) {
    const list = Array.from((await extensionPlaces.nodes()).values()).filter(n => n.id !== '0')
    if (typeof query === 'string') {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean)
      return list.filter(n => words.every(w => (n.title || '').toLowerCase().includes(w) || (n.url || '').toLowerCase().includes(w))).map(extensionPlaces.bare)
    }
    query = query || {}
    return list.filter(function (n) {
      if (query.url !== undefined && n.url !== query.url) return false
      if (query.title !== undefined && n.title !== query.title) return false
      if (query.query) {
        const words = String(query.query).toLowerCase().split(/\s+/).filter(Boolean)
        if (!words.every(w => (n.title || '').toLowerCase().includes(w) || (n.url || '').toLowerCase().includes(w))) return false
      }
      return true
    }).map(extensionPlaces.bare)
  },
  create: async function (ctx, bookmark = {}) {
    const parentId = bookmark.parentId === undefined ? '2' : String(bookmark.parentId)
    if (parentId !== '1' && parentId !== '2' && !extensionPlaces.tagOf(parentId)) throw new Error('Can\'t find parent bookmark for id.')
    if (bookmark.url) {
      let url
      try {
        url = new URL(bookmark.url).href
      } catch (e) {
        throw new Error('Invalid URL.')
      }
      const item = await extensionPlaces.itemOf(url)
      await extensionPlaces.update(url, {
        title: bookmark.title || (item && item.title) || url,
        isBookmarked: true,
        tags: extensionPlaces.withFolder(item ? item.tags : [], parentId),
        metadata: Object.assign({}, item && item.metadata, { bookmarkedAt: Date.now() })
      })
      return extensionPlaces.bare(await extensionPlaces.nodeOrThrow(extensionPlaces.idOfUrl(url)))
    }
    // a folder: a tag, kept until something is in it
    const tag = String(bookmark.title || 'New Folder').trim().replace(/\s/g, '-')
    const ids = extensionPlaces.loadIds()
    if (!ids.empty.includes(tag)) ids.empty.push(tag)
    extensionPlaces.saveIds()
    const node = extensionPlaces.folderNode(tag, 0, null)
    extensionAPI.emitAll('bookmarks.onCreated', [node.id, node], 'bookmarks')
    return node
  },
  update: async function (ctx, id, changes = {}) {
    const node = await extensionPlaces.nodeOrThrow(id)
    if (!node.url) {
      // a folder renamed: its tag, on each of its bookmarks
      if (typeof changes.title === 'string' && changes.title.trim()) {
        const from = node.title
        const to = changes.title.trim().replace(/\s/g, '-')
        for (const child of node.children || []) {
          const item = await extensionPlaces.itemOf(child.url)
          if (item) await extensionPlaces.update(child.url, { tags: item.tags.map(t => t === from ? to : t) })
        }
        const ids = extensionPlaces.loadIds()
        ids.folders[to] = ids.folders[from]
        delete ids.folders[from]
        ids.empty = ids.empty.map(t => t === from ? to : t)
        extensionPlaces.saveIds()
      }
      return extensionPlaces.bare(await extensionPlaces.nodeOrThrow(id))
    }
    const item = await extensionPlaces.itemOf(node.url)
    if (changes.url && changes.url !== node.url) {
      // another address: the bookmark moves to it, keeping its id
      const url = new URL(changes.url).href
      const ids = extensionPlaces.loadIds()
      ids.urls[url] = node.id
      delete ids.urls[node.url]
      extensionPlaces.saveIds()
      await extensionPlaces.update(url, { title: changes.title || node.title, isBookmarked: true, tags: item ? item.tags : [] })
      await extensionPlaces.update(node.url, { isBookmarked: false })
    } else if (typeof changes.title === 'string') {
      await extensionPlaces.update(node.url, { title: changes.title })
    }
    return extensionPlaces.bare(await extensionPlaces.nodeOrThrow(id))
  },
  move: async function (ctx, id, destination = {}) {
    const node = await extensionPlaces.nodeOrThrow(id)
    if (!node.url) return extensionPlaces.bare(node)
    const parentId = destination.parentId === undefined ? node.parentId : String(destination.parentId)
    if (parentId !== '1' && parentId !== '2' && !extensionPlaces.tagOf(parentId)) throw new Error('Can\'t find parent bookmark for id.')
    const item = await extensionPlaces.itemOf(node.url)
    await extensionPlaces.update(node.url, { tags: extensionPlaces.withFolder(item ? item.tags : [], parentId) })
    const moved = await extensionPlaces.nodeOrThrow(id)
    extensionAPI.emitAll('bookmarks.onMoved', [moved.id, { parentId: moved.parentId, index: moved.index, oldParentId: node.parentId, oldIndex: node.index }], 'bookmarks')
    return extensionPlaces.bare(moved)
  },
  remove: async function (ctx, id) {
    const node = await extensionPlaces.nodeOrThrow(id)
    if (node.id === '0' || node.id === '1' || node.id === '2') throw new Error('Can\'t modify the root bookmark folders.')
    if (!node.url && (node.children || []).length) throw new Error('Can\'t remove non-empty folder (use recursive to force).')
    return extensionAPI.handlers['bookmarks.removeTree'].fn(ctx, id)
  },
  removeTree: async function (ctx, id) {
    const node = await extensionPlaces.nodeOrThrow(id)
    if (node.id === '0' || node.id === '1' || node.id === '2') throw new Error('Can\'t modify the root bookmark folders.')
    if (node.url) {
      await extensionPlaces.update(node.url, { isBookmarked: false })
      return
    }
    for (const child of node.children || []) {
      const item = await extensionPlaces.itemOf(child.url)
      await extensionPlaces.update(child.url, { isBookmarked: false, tags: item ? item.tags.filter(t => t !== node.title) : [] })
    }
    const ids = extensionPlaces.loadIds()
    ids.empty = ids.empty.filter(t => t !== node.title)
    extensionPlaces.saveIds()
    extensionAPI.emitAll('bookmarks.onRemoved', [node.id, { parentId: '1', index: node.index, node }], 'bookmarks')
  }
})

// ---- history ----

extensionAPI.define('history', 'history', {
  search: async function (ctx, query = {}) {
    const text = String(query.text || '').toLowerCase()
    const start = Number.isFinite(query.startTime) ? query.startTime : Date.now() - 24 * 60 * 60 * 1000
    const end = Number.isFinite(query.endTime) ? query.endTime : Infinity
    const max = Number.isInteger(query.maxResults) ? (query.maxResults === 0 ? Infinity : query.maxResults) : 100
    return (await extensionPlaces.all())
      .filter(i => i.visitCount > 0 && i.lastVisit >= start && i.lastVisit <= end)
      .filter(i => !text || (i.url || '').toLowerCase().includes(text) || (i.title || '').toLowerCase().includes(text))
      .sort((a, b) => b.lastVisit - a.lastVisit)
      .slice(0, max)
      .map(extensionPlaces.historyItem)
  },
  getVisits: async function (ctx, details = {}) {
    const item = await extensionPlaces.itemOf(details.url)
    if (!item || !item.visitCount) return []
    const id = extensionPlaces.idOfUrl(item.url)
    return [{ id, visitId: id, visitTime: item.lastVisit, referringVisitId: '0', transition: 'link', isLocal: true }]
  },
  addUrl: async function (ctx, details = {}) {
    let url
    try {
      url = new URL(details.url).href
    } catch (e) {
      throw new Error('Invalid URL.')
    }
    const item = await extensionPlaces.itemOf(url)
    await extensionPlaces.update(url, { title: details.title || (item && item.title) || url }, true)
  },
  deleteUrl: async function (ctx, details = {}) {
    const item = await extensionPlaces.itemOf(details.url)
    if (!item) return
    // a bookmark stays, without its visits (as Chrome's bookmarks outlive their history)
    if (item.isBookmarked) {
      await extensionPlaces.update(item.url, { visitCount: 0 })
      extensionAPI.emitAll('history.onVisitRemoved', [{ allHistory: false, urls: [item.url] }], 'history')
    } else {
      extensionPlaces.send({ action: 'deleteHistory', pageData: { url: item.url } })
    }
  },
  deleteRange: async function (ctx, range = {}) {
    const start = Number(range.startTime) || 0
    const end = Number.isFinite(range.endTime) ? range.endTime : Infinity
    for (const item of await extensionPlaces.all()) {
      if (item.lastVisit >= start && item.lastVisit <= end) {
        if (item.isBookmarked) await extensionPlaces.update(item.url, { visitCount: 0 })
        else extensionPlaces.send({ action: 'deleteHistory', pageData: { url: item.url } })
      }
    }
  },
  deleteAll: async function () {
    extensionPlaces.send({ action: 'deleteAllHistory' })
  }
})

// ---- topSites (the library's always answers nothing) ----

extensionAPI.define('topSites', 'topSites', {
  get: async function () {
    return (await extensionPlaces.all())
      .filter(i => i.visitCount > 0 && /^https?:/.test(i.url))
      .sort((a, b) => b.visitCount - a.visitCount)
      .slice(0, 10)
      .map(i => ({ url: i.url, title: i.title || i.url }))
  }
})

// ---- readingList: kept here (Mini has no reading list of its own) ----

const extensionReadingList = {
  list: null,
  file: () => path.join(app.getPath('userData'), 'extensionReadingList.json'),
  load: function () {
    if (!extensionReadingList.list) {
      try {
        extensionReadingList.list = JSON.parse(fs.readFileSync(extensionReadingList.file(), 'utf8'))
      } catch (e) {
        extensionReadingList.list = []
      }
    }
    return extensionReadingList.list
  },
  save: function () {
    fs.promises.writeFile(extensionReadingList.file(), JSON.stringify(extensionReadingList.list)).catch(() => {})
  }
}
extensionAPI.define('readingList', 'readingList', {
  addEntry: function (ctx, entry = {}) {
    const list = extensionReadingList.load()
    let url
    try {
      url = new URL(entry.url).href
    } catch (e) {
      throw new Error('URL is not valid.')
    }
    if (list.some(e => e.url === url)) throw new Error('Duplicate URL.')
    const now = Date.now()
    const item = { url, title: String(entry.title || url), hasBeenRead: !!entry.hasBeenRead, creationTime: now, lastUpdateTime: now }
    list.push(item)
    extensionReadingList.save()
    extensionAPI.emitAll('readingList.onEntryAdded', [item], 'readingList')
  },
  removeEntry: function (ctx, info = {}) {
    const list = extensionReadingList.load()
    const i = list.findIndex(e => e.url === info.url)
    if (i === -1) throw new Error('URL not found.')
    const [item] = list.splice(i, 1)
    extensionReadingList.save()
    extensionAPI.emitAll('readingList.onEntryRemoved', [item], 'readingList')
  },
  updateEntry: function (ctx, info = {}) {
    const item = extensionReadingList.load().find(e => e.url === info.url)
    if (!item) throw new Error('URL not found.')
    if (typeof info.title === 'string') item.title = info.title
    if (typeof info.hasBeenRead === 'boolean') item.hasBeenRead = info.hasBeenRead
    item.lastUpdateTime = Date.now()
    extensionReadingList.save()
    extensionAPI.emitAll('readingList.onEntryUpdated', [item], 'readingList')
  },
  query: function (ctx, info = {}) {
    return extensionReadingList.load().filter(e => (info.url === undefined || e.url === info.url) &&
      (info.title === undefined || e.title === info.title) &&
      (info.hasBeenRead === undefined || e.hasBeenRead === info.hasBeenRead))
  }
})

// ---- search: with Mini's search engine ----

extensionAPI.define('search', 'search', {
  query: async function (ctx, options = {}) {
    if (!options.text) throw new Error('Empty text parameter.')
    const tabId = Number.isInteger(options.tabId) ? options.tabId : null
    const win = (tabId !== null && extensionTabs.windowOf(tabId)) || miniExtensions.windowForTabs()
    const disposition = options.disposition || (tabId !== null ? 'CURRENT_TAB' : 'NEW_TAB')
    await extensionTabs.request(win, 'search', { text: String(options.text), disposition, tabId: tabId !== null ? extensionTabs.miniIdOf(tabId) : null })
  }
})

// ---- what changed, as the places service says ----

ipc.on('placesChanged', function (e, change) {
  if (!placesWindow || e.sender !== placesWindow.webContents || !change) return
  if (change.kind === 'update' && change.item) {
    const item = change.item
    const before = change.before || { isBookmarked: false, tags: [], title: '' }
    if (item.isBookmarked && !before.isBookmarked) {
      const node = extensionPlaces.bookmarkNode(item, 0)
      const ids = extensionPlaces.loadIds()
      if (item.tags && item.tags[0] && ids.empty.includes(item.tags[0])) {
        ids.empty = ids.empty.filter(t => t !== item.tags[0])
        extensionPlaces.saveIds()
      }
      extensionAPI.emitAll('bookmarks.onCreated', [node.id, node], 'bookmarks')
    } else if (!item.isBookmarked && before.isBookmarked) {
      const node = extensionPlaces.bookmarkNode(Object.assign({}, item, { tags: before.tags }), 0)
      extensionAPI.emitAll('bookmarks.onRemoved', [node.id, { parentId: node.parentId, index: 0, node }], 'bookmarks')
    } else if (item.isBookmarked && before.title !== item.title) {
      extensionAPI.emitAll('bookmarks.onChanged', [extensionPlaces.idOfUrl(item.url), { title: item.title, url: item.url }], 'bookmarks')
    }
    if (change.newVisit) extensionAPI.emitAll('history.onVisited', [extensionPlaces.historyItem(item)], 'history')
  } else if (change.kind === 'delete') {
    extensionAPI.emitAll('history.onVisitRemoved', [{ allHistory: false, urls: [change.url] }], 'history')
    if (change.wasBookmarked) {
      const node = extensionPlaces.bookmarkNode({ url: change.url, tags: change.tags || [] }, 0)
      extensionAPI.emitAll('bookmarks.onRemoved', [node.id, { parentId: node.parentId, index: 0, node }], 'bookmarks')
    }
  } else if (change.kind === 'deleteAll') {
    extensionAPI.emitAll('history.onVisitRemoved', [{ allHistory: true, urls: [] }], 'history')
  }
})
