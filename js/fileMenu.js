/*
The File menu's own items, as Search's (main/menu.js): Open Address…, the exports, Share… and Export as PDF….
Open File… is the main process's alone (a file chosen, then opened as any address from outside is).

The exports are files kept in Downloads, as Search's:
- Export Tasks…: Mini Tasks.html, a bookmarks file with a folder for each task and its tabs in it, which any
  browser (and Mini's Bookmarks › Bring In › File…) can read
- Export Bookmarks…: Mini Bookmarks.html, the bookmarks in their folders (js/bookmarks.js toHTML)
- Export History…: Mini History.json, every page visited, the latest first: { history: [{ time_usec, title, url,
  visits_count }], metadata: { data_type: 'history', version: 1 } }
*/

const fs = require('fs')
const os = require('os')
const path = require('path')

const browserUI = require('browserUI.js')
const bookmarks = require('bookmarks.js')
const places = require('places/places.js')
const modalMode = require('modalMode.js')
const PDFViewer = require('pdfViewer.js')
const tabEditor = require('navbar/tabEditor.js')

// a page the tab shows that can be shared, saved or printed: a web page or a file, not one of Mini's own
function currentPage () {
  const tab = tabs.get(tabs.getSelected())
  const url = tab && bookmarks.addressToKeep(tab.url)
  return url ? { tab: tab, url: url } : null
}

async function save (name, content) {
  const savePath = await ipc.invoke('showSaveDialog', { defaultPath: path.join(os.homedir(), 'Downloads', name) })
  if (!savePath) return
  fs.writeFile(savePath, content, 'utf8', function (err) {
    if (err) console.warn('export failed', err)
  })
}

const fileMenu = {
  openAddress: function () {
    if (modalMode.enabled()) return
    tabEditor.show(tabs.getSelected())
  },
  exportTasks: function () {
    const folders = []
    tasks.forEach(function (task) {
      const children = task.tabs.get()
        .filter(tab => !tab.private && bookmarks.addressToKeep(tab.url))
        .map(tab => ({ title: tab.title || '', url: bookmarks.addressToKeep(tab.url) }))
      if (children.length > 0) {
        folders.push({ name: tasks.nameOf(task), children: children })
      }
    })
    return save('Mini Tasks.html', bookmarks.htmlFromTree('Tasks', folders))
  },
  exportBookmarks: async function () {
    return save('Mini Bookmarks.html', await bookmarks.toHTML())
  },
  exportHistory: async function () {
    const items = (await places.getAllItems()) || []
    const history = items
      .filter(item => item.visitCount > 0 && /^(https?|file):/i.test(item.url))
      .sort((a, b) => b.lastVisit - a.lastVisit)
      .map(item => ({
        time_usec: Math.round(item.lastVisit * 1000),
        title: item.title || '',
        url: item.url,
        visits_count: item.visitCount
      }))
    return save('Mini History.json', JSON.stringify({ history: history, metadata: { data_type: 'history', version: 1 } }, null, 2))
  },
  // macOS's share menu for the page, under its tab, as the tab's own Share… opens it
  share: function () {
    const page = currentPage()
    if (!page) return
    const el = document.querySelector('.tab-item[data-tab="' + page.tab.id + '"]')
    const r = el && el.getBoundingClientRect()
    ipc.send('shareURL', r && r.width > 0 ? { url: page.url, x: r.left, y: r.bottom + 4 } : { url: page.url })
  },
  // the page as a PDF; a PDF that is open is saved as it is
  exportPDF: async function () {
    const page = currentPage()
    if (!page) return
    if (PDFViewer.isPDFViewer(page.tab.id)) {
      PDFViewer.savePDF(page.tab.id)
      return
    }
    const name = (page.tab.title || 'Page').replace(/[/\\:]/g, '_') + '.pdf'
    const savePath = await ipc.invoke('showSaveDialog', {
      defaultPath: path.join(os.homedir(), 'Downloads', name),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (!savePath) return
    ipc.invoke('exportPageAsPDF', { id: page.tab.id, path: savePath })
  },
  // what the menu needs to know to grey its items out (js/menuRenderer.js tells the main process)
  state: function () {
    const task = tasks.getSelected()
    return {
      reopenClosedTab: !!task && (task.tabHistory.stack.length > 0 || browserUI.canReturnToLastTask()),
      page: !!task && !!currentPage()
    }
  }
}

module.exports = fileMenu
