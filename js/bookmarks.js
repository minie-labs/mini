/*
The bookmarks as Search keeps them: in the order they were added, loose or in folders (folders in folders
too), for the Bookmarks page (pages/bookmarks), the bookmarks button's menu (js/navbar/bookmarksMenu.js)
and imports.

A bookmark is a page in Mini's places (js/places) with isBookmarked, and two fields of its own: folder (a
folder's id, none at the top) and bookmarkedAt (when it was added, its place in the order). The folders
are a setting, bookmarkFolders: [{ id, name, parent }], in their order; bookmarkFoldersClosed lists the
ones folded away on the page.
*/

const places = require('places/places.js')
const settings = require('util/settings/settings.js')
const urlParser = require('util/urlParser.js')
const faviconCache = require('util/faviconCache.js')

const listeners = []

function folders () {
  return (settings.get('bookmarkFolders') || []).slice()
}

function saveFolders (list) {
  settings.set('bookmarkFolders', list)
}

// a folder and every folder inside it
function folderAndInside (id) {
  const all = folders()
  const found = [id]
  for (let i = 0; i < found.length; i++) {
    all.forEach(f => { if (f.parent === found[i]) found.push(f.id) })
  }
  return found
}

function changed () {
  listeners.forEach(fn => { try { fn() } catch (e) { console.warn(e) } })
}

const bookmarks = {
  // told after any change made here (the page shows it at once)
  onChange: function (fn) {
    listeners.push(fn)
  },
  folders: folders,
  // every bookmark, oldest first; one bookmarked before Mini kept the time gets the time it was last
  // visited, written down once so its place doesn't move
  all: async function () {
    const items = (await places.searchPlaces('', { searchBookmarks: true, limit: Infinity })) || []
    const known = new Set(folders().map(f => f.id))
    const list = items.map(function (item) {
      if (!item.bookmarkedAt) {
        item.bookmarkedAt = item.lastVisit || Date.now()
        places.updateItem(item.url, { bookmarkedAt: item.bookmarkedAt })
      }
      return {
        url: item.url,
        title: item.title || '',
        folder: item.folder && known.has(item.folder) ? item.folder : null,
        bookmarkedAt: item.bookmarkedAt
      }
    })
    return list.sort((a, b) => a.bookmarkedAt - b.bookmarkedAt)
  },
  /*
  The address a page is kept under, or null when it can't be: only web pages and files. Mini's own pages
  (Bookmarks, Settings, a new tab) never; Reader View and the PDF viewer are kept as the page they show.
  */
  addressToKeep: function (url) {
    if (!url) return null
    const source = urlParser.getSourceURL(url)
    return /^(https?|file):/i.test(source) ? source : null
  },
  isBookmarked: async function (url) {
    const item = url ? await places.getItem(url) : null
    return !!(item && item.isBookmarked)
  },
  add: async function (url, title, folder = null) {
    url = bookmarks.addressToKeep(url)
    if (!url) return
    await places.updateItem(url, { isBookmarked: true, title: title || url, folder: folder, bookmarkedAt: Date.now() })
    changed()
  },
  remove: async function (url) {
    await places.updateItem(url, { isBookmarked: false, folder: null, tags: [] })
    changed()
  },
  rename: async function (url, title) {
    await places.updateItem(url, { title: title })
    changed()
  },
  // a new address for a bookmark: the bookmark moves to it, keeping its title, folder and place
  editAddress: async function (url, newURL) {
    newURL = urlParser.parse(newURL.trim())
    if (!newURL || newURL === url) return
    const item = await places.getItem(url)
    if (!item) return
    await places.updateItem(newURL, { isBookmarked: true, title: item.title, folder: item.folder || null, bookmarkedAt: item.bookmarkedAt || Date.now(), tags: item.tags || [] })
    await places.updateItem(url, { isBookmarked: false, folder: null, tags: [] })
    changed()
  },
  move: async function (url, folder) {
    await places.updateItem(url, { folder: folder || null })
    changed()
  },

  // ---- folders ----

  newFolder: function (name, parent = null) {
    const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    saveFolders(folders().concat({ id: id, name: name, parent: parent }))
    changed()
    return id
  },
  renameFolder: function (id, name) {
    saveFolders(folders().map(f => f.id === id ? Object.assign({}, f, { name: name }) : f))
    changed()
  },
  // into another folder, or to the top; never into itself or a folder inside it
  moveFolder: function (id, parent) {
    if (parent && folderAndInside(id).includes(parent)) return
    saveFolders(folders().map(f => f.id === id ? Object.assign({}, f, { parent: parent || null }) : f))
    changed()
  },
  // a folder removed with everything in it: its bookmarks, and the folders inside it
  removeFolder: async function (id) {
    const gone = folderAndInside(id)
    const list = await bookmarks.all()
    await Promise.all(list.filter(b => gone.includes(b.folder)).map(b => places.updateItem(b.url, { isBookmarked: false, folder: null, tags: [] })))
    saveFolders(folders().filter(f => !gone.includes(f.id)))
    settings.set('bookmarkFoldersClosed', (settings.get('bookmarkFoldersClosed') || []).filter(f => !gone.includes(f)))
    changed()
  },
  // how many bookmarks a folder holds, the folders inside it counted in
  countIn: function (list, id) {
    const inside = folderAndInside(id)
    return list.filter(b => inside.includes(b.folder)).length
  },
  /*
  The sites' icons, as data URLs (the Bookmarks page's and the bookmarks button's): the one a tab last
  showed for the site, or for a site never visited here (brought in from another browser), its
  /favicon.ico, asked for once and remembered. null where there's none.
  */
  icons: async function (urls) {
    const sources = urls.map(function (u) {
      const known = faviconCache.get(u)
      if (known) return known
      try {
        const page = new URL(u)
        return /^https?:$/.test(page.protocol) ? page.origin + '/favicon.ico' : null
      } catch (e) {
        return null
      }
    })
    const found = await ipc.invoke('menuFavicons', sources).catch(() => [])
    urls.forEach(function (u, i) {
      if (found[i] && !faviconCache.get(u)) faviconCache.remember(u, sources[i])
    })
    return urls.map((u, i) => found[i] || null)
  },
  isOpen: function (id) {
    return !(settings.get('bookmarkFoldersClosed') || []).includes(id)
  },
  setOpen: function (id, open) {
    const closed = (settings.get('bookmarkFoldersClosed') || []).filter(f => f !== id)
    settings.set('bookmarkFoldersClosed', open ? closed : closed.concat(id))
  },

  // ---- bringing them in ----

  /*
  A tree of folders and bookmarks from elsewhere ({ name, children } and { title, url }), into a folder of
  its own (named for where it came from), its folders kept. A page already bookmarked stays where it is.
  Says how many came.
  */
  bringIn: async function (name, tree) {
    const existing = new Set((await bookmarks.all()).map(b => b.url))
    const allFolders = folders()
    let count = 0
    let time = Date.now()
    const updates = []
    const walk = function (nodes, parent) {
      nodes.forEach(function (node) {
        if (node.children) {
          if (node.children.length === 0) return
          const id = 'f' + (time++).toString(36) + Math.random().toString(36).slice(2, 6)
          allFolders.push({ id: id, name: node.name || 'Folder', parent: parent })
          walk(node.children, id)
        } else if (node.url && /^(https?|file):/i.test(node.url)) {
          const url = node.url.replace(/^(https?|file):/i, s => s.toLowerCase())
          if (existing.has(url)) return
          existing.add(url)
          count++
          updates.push([url, { isBookmarked: true, title: node.title || url, folder: parent, bookmarkedAt: time++ }])
        }
      })
    }
    const top = 'f' + (time++).toString(36) + Math.random().toString(36).slice(2, 6)
    allFolders.push({ id: top, name: name, parent: null })
    walk(tree, top)
    if (count === 0) return 0
    saveFolders(allFolders)
    for (const [url, fields] of updates) {
      await places.updateItem(url, fields)
    }
    changed()
    return count
  },
  // a bookmarks file (.html), as every browser writes one: its folders (<h3>) kept
  treeFromHTML: function (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const read = function (dl) {
      const nodes = []
      Array.from(dl.children).forEach(function (dt) {
        if (dt.tagName !== 'DT') return
        const a = dt.querySelector(':scope > a')
        const h3 = dt.querySelector(':scope > h3')
        if (a) {
          nodes.push({ title: a.textContent.trim(), url: a.getAttribute('href') || '' })
        } else if (h3) {
          const inner = dt.querySelector(':scope > dl')
          nodes.push({ name: h3.textContent.trim(), children: inner ? read(inner) : [] })
        }
      })
      return nodes
    }
    const root = doc.querySelector('dl')
    return root ? read(root) : []
  },
  /*
  A bookmarks file, as every browser writes and reads them (Search's Bookmarks.html): nodes are bookmarks
  { title, url, added } and folders { name, children }, in order
  */
  htmlFromTree: function (title, nodes) {
    const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const out = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<!-- This is an automatically generated file.',
      '     It will be read and overwritten.',
      '     DO NOT EDIT! -->',
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      '<TITLE>' + esc(title) + '</TITLE>',
      '<H1>' + esc(title) + '</H1>'
    ]
    const list = function (nodes, depth) {
      const pad = '    '.repeat(depth)
      out.push(pad + '<DL><p>')
      nodes.forEach(function (node) {
        if (node.children) {
          out.push(pad + '    <DT><H3>' + esc(node.name) + '</H3>')
          list(node.children, depth + 1)
        } else {
          const added = node.added ? ' ADD_DATE="' + Math.round(node.added / 1000) + '"' : ''
          out.push(pad + '    <DT><A HREF="' + esc(node.url) + '"' + added + '>' + esc(node.title) + '</A>')
        }
      })
      out.push(pad + '</DL><p>')
    }
    list(nodes, 0)
    return out.join('\n') + '\n'
  },
  // every bookmark in its folder, a folder's bookmarks before the folders inside it, as Search writes them
  toHTML: async function () {
    const all = await bookmarks.all()
    const known = folders()
    const inside = function (folder) {
      return all.filter(b => b.folder === folder).map(b => ({ title: b.title, url: urlParser.getSourceURL(b.url), added: b.bookmarkedAt }))
        .concat(known.filter(f => (f.parent || null) === folder).map(f => ({ name: f.name, children: inside(f.id) })))
    }
    return bookmarks.htmlFromTree('Bookmarks', inside(null))
  },
  // the browsers on this Mac with bookmarks to bring in
  browsers: function () {
    return require('util/browserBookmarks.js').find()
  },
  fromBrowser: function (source) {
    return require('util/browserBookmarks.js').read(source)
  }
}

module.exports = bookmarks
