/*
The Bookmarks page (pages/bookmarks) asks the browser UI for what it shows and does, and is told of every
change (js/bookmarks.js). Only that page is answered: a request from any other tab is ignored. Its rows'
right-click menus are native ones, opened from here, as the bookmarks bar's are in Search: Open in New
Tab, New Window, Split View or a private tab, Rename…, Edit Address…, Copy Link, Move to, Remove; a
folder's Open All, Rename…, Move to and Remove Folder. Rename and Edit Address are done in the row itself,
on the page.
*/

const bookmarks = require('bookmarks.js')
const browserUI = require('browserUI.js')
const webviews = require('webviews.js')
const remoteMenu = require('remoteMenuRenderer.js')

function isBookmarksTab (tabId) {
  const task = tasks.getTaskContainingTab(tabId)
  const tab = task && task.tabs.get(tabId)
  return !!(tab && browserUI.isBookmarksURL(tab.url))
}

function tell (tabId, event, data) {
  webviews.callAsync(tabId, 'send', ['bookmarksEvent', { event, data }])
}

// every open Bookmarks page, in any task
function tellAll (event, data) {
  tasks.forEach(function (task) {
    task.tabs.get().forEach(function (tab) {
      if (browserUI.isBookmarksURL(tab.url) && webviews.hasViewForTab(tab.id)) {
        tell(tab.id, event, data)
      }
    })
  })
}

function openIn (how, url) {
  if (how === 'here') {
    webviews.update(tabs.getSelected(), url)
  } else if (how === 'background') {
    browserUI.addTab(tabs.add({ url }), { enterEditMode: false, openInBackground: true })
  } else if (how === 'private') {
    browserUI.addTab(tabs.add({ url, private: true }), { enterEditMode: false })
  } else if (how === 'window') {
    const task = tasks.get(tasks.add({ icon: 'house' }, tasks.getIndex(tasks.getSelected().id) + 1))
    task.tabs.add({ url })
    ipc.send('newWindow', { initialTask: task.id })
  } else if (how === 'split') {
    const id = tabs.add({ url })
    browserUI.addTab(id, { enterEditMode: false, openInBackground: true })
    require('splitView.js').openInSplit(id)
  }
}

// Move to: the top, then every folder by its path (Work › Clients), not the one moved nor any inside it
function moveToItems (current, onPick, exclude = null) {
  const all = bookmarks.folders()
  const pathOf = function (f) {
    const names = []
    for (let at = f; at; at = all.find(x => x.id === at.parent)) names.unshift(at.name)
    return names.join(' › ')
  }
  const excluded = new Set()
  if (exclude) {
    excluded.add(exclude)
    for (let grew = true; grew;) {
      grew = false
      all.forEach(f => { if (!excluded.has(f.id) && excluded.has(f.parent)) { excluded.add(f.id); grew = true } })
    }
  }
  return [{ label: l('bookmarksTopLevel'), type: 'checkbox', checked: !current, click: () => onPick(null) }]
    .concat(all.filter(f => !excluded.has(f.id)).map(f => ({ label: pathOf(f), type: 'checkbox', checked: current === f.id, click: () => onPick(f.id) })))
}

const requests = {
  list: async function () {
    const list = await bookmarks.all()
    return {
      bookmarks: list,
      folders: bookmarks.folders(),
      closed: bookmarks.folders().filter(f => !bookmarks.isOpen(f.id)).map(f => f.id)
    }
  },
  // the sites' icons, as data URLs a page can show (js/bookmarks.js)
  icons: urls => bookmarks.icons(urls || []),
  open: function ({ url, how }) {
    openIn(how || 'here', url)
  },
  setOpen: function ({ id, open }) {
    bookmarks.setOpen(id, open)
  },
  rename: ({ url, title }) => bookmarks.rename(url, title),
  editAddress: ({ url, newURL }) => bookmarks.editAddress(url, newURL),
  renameFolder: ({ id, name }) => bookmarks.renameFolder(id, name),
  // dragged onto a folder, or out to the top
  move: ({ url, folder }) => bookmarks.move(url, folder),
  moveFolder: ({ id, parent }) => bookmarks.moveFolder(id, parent),
  newFolder: function () {
    return bookmarks.newFolder(l('bookmarksNewFolderName'))
  },
  bookmarkMenu: function ({ url, folder }, tabId) {
    remoteMenu.open([
      [
        { label: l('bookmarksOpenNewTab'), click: () => openIn('background', url) },
        { label: l('bookmarksOpenNewWindow'), click: () => openIn('window', url) },
        { label: l('splitOpenIn'), click: () => openIn('split', url) },
        { label: l('bookmarksOpenPrivate'), click: () => openIn('private', url) }
      ],
      [
        { label: l('bookmarksRename'), click: () => tell(tabId, 'edit', { url, field: 'title' }) },
        { label: l('bookmarksEditAddress'), click: () => tell(tabId, 'edit', { url, field: 'url' }) },
        { label: l('bookmarksCopyLink'), click: () => ipc.send('clipboardWriteItem', { 'text/plain': url }) },
        { label: l('bookmarksMoveTo'), submenu: moveToItems(folder, id => bookmarks.move(url, id)) }
      ],
      [
        { label: l('bookmarksRemove'), click: () => bookmarks.remove(url) }
      ]
    ])
  },
  folderMenu: async function ({ id }, tabId) {
    const folder = bookmarks.folders().find(f => f.id === id)
    if (!folder) return
    const inside = (await bookmarks.all()).filter(b => b.folder === id)
    remoteMenu.open([
      [
        { label: l('bookmarksOpenAll'), enabled: inside.length > 0, click: () => inside.forEach(b => openIn('background', b.url)) }
      ],
      [
        { label: l('bookmarksRename'), click: () => tell(tabId, 'edit', { folder: id }) },
        { label: l('bookmarksMoveTo'), submenu: moveToItems(folder.parent, parent => bookmarks.moveFolder(id, parent), id) }
      ],
      [
        { label: l('bookmarksRemoveFolder'), click: () => bookmarks.removeFolder(id) }
      ]
    ])
  },
  // Bring in…: the browsers on this Mac with bookmarks, each with how many
  bringInMenu: function (arg, tabId) {
    const found = bookmarks.browsers()
    if (found.length === 0) {
      remoteMenu.open([[{ label: l('bookmarksNothingToBringIn'), enabled: false }]])
      return
    }
    remoteMenu.open([found.map(source => ({
      label: source.name + ' (' + source.count + ')',
      click: async function () {
        const count = await bookmarks.bringIn(source.name, bookmarks.fromBrowser(source.id))
        tell(tabId, 'notice', count > 0
          ? l(count === 1 ? 'bookmarksBroughtInOne' : 'bookmarksBroughtIn').replace('%n', count).replace('%s', source.name)
          : l('bookmarksBroughtInNone').replace('%s', source.name))
      }
    }))])
  },
  // Export…: as File › Export Bookmarks… (js/fileMenu.js)
  export: async function () {
    return require('fileMenu.js').exportBookmarks()
  },
  // File…: a bookmarks file (.html), its folders kept
  file: async function (arg, tabId) {
    const chosen = await ipc.invoke('showOpenDialog', { filters: [{ name: 'HTML', extensions: ['htm', 'html'] }] })
    if (!chosen || !chosen[0]) return
    const name = require('path').basename(chosen[0]).replace(/\.html?$/i, '')
    const html = require('fs').readFileSync(chosen[0], 'utf8')
    const count = await bookmarks.bringIn(name, bookmarks.treeFromHTML(html))
    tell(tabId, 'notice', count > 0
      ? l(count === 1 ? 'bookmarksBroughtInOne' : 'bookmarksBroughtIn').replace('%n', count).replace('%s', name)
      : l('bookmarksBroughtInNone').replace('%s', name))
  }
}

function initialize () {
  webviews.bindIPC('bookmarksRequest', async function (tabId, args) {
    const { requestId, op, arg } = (args && args[0]) || {}
    if (!isBookmarksTab(tabId) || !requests[op]) {
      return
    }
    let reply
    try {
      reply = { requestId, result: await requests[op](arg || {}, tabId) }
    } catch (e) {
      console.warn('bookmarks page', op, e)
      reply = { requestId, error: String((e && e.message) || e) }
    }
    tell(tabId, 'result', reply)
  })
  bookmarks.onChange(() => tellAll('changed'))
}

module.exports = { initialize }
