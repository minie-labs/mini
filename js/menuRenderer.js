/* Handles messages that get sent from the menu bar in the main process */

var webviews = require('webviews.js')
var webviewGestures = require('webviewGestures.js')
var browserUI = require('browserUI.js')
var modalMode = require('modalMode.js')
var findinpage = require('findinpage.js')
var PDFViewer = require('pdfViewer.js')
var tabEditor = require('navbar/tabEditor.js')
var readerView = require('readerView.js')
var fileMenu = require('fileMenu.js')

module.exports = {
  initialize: function () {
    ipc.on('zoomIn', function () {
      webviewGestures.zoomWebviewIn(tabs.getSelected())
    })

    ipc.on('zoomOut', function () {
      webviewGestures.zoomWebviewOut(tabs.getSelected())
    })

    ipc.on('zoomReset', function () {
      webviewGestures.resetWebviewZoom(tabs.getSelected())
    })

    ipc.on('print', function () {
      if (PDFViewer.isPDFViewer(tabs.getSelected())) {
        PDFViewer.printPDF(tabs.getSelected())
      } else if (readerView.isReader(tabs.getSelected())) {
        readerView.printArticle(tabs.getSelected())
      } else if (webviews.backdropRequests.length === 0) {
        // not while the page is set back behind the address field or a dialog
        webviews.callAsync(tabs.getSelected(), 'executeJavaScript', 'window.print()')
      }
    })

    ipc.on('findInPage', function () {
      /* Page search is not available in modal mode. */
      if (modalMode.enabled()) {
        return
      }

      findinpage.start()
    })

    ipc.on('inspectPage', function () {
      webviews.callAsync(tabs.getSelected(), 'toggleDevTools')
    })

    ipc.on('openEditor', function () {
      tabEditor.show(tabs.getSelected())
    })

    ipc.on('showBookmarks', function () {
      tabEditor.show(tabs.getSelected(), '!bookmarks ')
    })

    ipc.on('bookmarksPopover', function () {
      require('navbar/bookmarksMenu.js').open()
    })
    ipc.on('downloadsPopover', function () {
      const downloads = require('downloadManager.js')
      if (Object.keys(downloads.items).length) downloads.toggle()
    })
    ipc.on('extensionsPopover', function () {
      require('navbar/extensionActions.js').open()
    })

    ipc.on('showHistory', function () {
      require('browserUI.js').openHistory()
    })
    ipc.on('showDownloadsPage', function () {
      require('browserUI.js').openDownloads()
    })

    ipc.on('addTab', function (e, data) {
      /* new tabs can't be created in modal mode */
      if (modalMode.enabled()) {
        return
      }

      // a blank new tab reuses an empty one, if this task has one
      if (!data || !data.url) {
        browserUI.addBlankTab()
        return
      }

      // Settings (mod+comma): the open one, if there is one
      if (browserUI.isSettingsURL(data.url)) {
        browserUI.openSettings(data.url.split('#')[1] || {})
        return
      }

      // words to search (Mini -s <words>, main/main.js): the chosen search engine's page for them
      if (data.search) {
        data.url = require('util/searchEngine.js').getCurrent().searchURL.replace('%s', encodeURIComponent(data.url))
      }

      // from outside Mini (a command line, a link): the tab you're on, if it's an empty one, rather than a
      // new tab beside it (a window just opened, or a new task, has one). Not an extension's (chrome.tabs.create):
      // it's given the new tab it asked for, and one already there wasn't found as new
      var current = tabs.get(tabs.getSelected())
      if (current && !current.url && !current.private && !data.fromExtension) {
        require('navbar/tabEditor.js').hide()
        webviews.update(current.id, data.url)
        return
      }

      var newTab = tabs.add({
        url: data.url || ''
      })

      browserUI.addTab(newTab, {
        enterEditMode: !data.url // only enter edit mode if the new tab is empty
      })
    })

    ipc.on('saveCurrentPage', async function () {
      var currentTab = tabs.get(tabs.getSelected())

      // new tabs cannot be saved
      if (!currentTab.url) {
        return
      }

      // if the current tab is a PDF, let the PDF viewer handle saving the document
      if (PDFViewer.isPDFViewer(tabs.getSelected())) {
        PDFViewer.savePDF(tabs.getSelected())
        return
      }

      if (tabs.get(tabs.getSelected()).isFileView) {
        webviews.callAsync(tabs.getSelected(), 'downloadURL', [tabs.get(tabs.getSelected()).url])
      } else {
        var savePath = await ipc.invoke('showSaveDialog', {
          defaultPath: currentTab.title.replace(/[/\\]/g, '_')
        })

        // savePath will be undefined if the save dialog is canceled
        if (savePath) {
          if (!savePath.endsWith('.html')) {
            savePath = savePath + '.html'
          }
          webviews.callAsync(tabs.getSelected(), 'savePage', [savePath, 'HTMLComplete'])
        }
      }
    })

    // the File menu's Reopen Closed Tab
    ipc.on('reopenClosedTab', function () {
      if (modalMode.enabled()) return
      browserUI.reopenClosedTab()
    })

    // Window > Move Tab to New Window
    ipc.on('moveTabToNewWindow', function () {
      require('navbar/tabContextMenu.js').moveToNewWindow(tabs.getSelected())
    })

    // a tab another window gave this one (js/navbar/tabContextMenu.js moveToWindow), shown: the word to show
    // it can come before the tab itself does (js/tabState/windowSync.js), so it waits for it then
    var tabToShow = null
    ipc.on('showTab', function (e, tabId) {
      if (tabs.has(tabId)) {
        browserUI.switchToTab(tabId)
      } else {
        tabToShow = tabId
      }
    })
    tasks.on('state-sync-change', function () {
      if (tabToShow && tabs.has(tabToShow)) {
        browserUI.switchToTab(tabToShow)
        tabToShow = null
      }
    })

    // the File menu's own items (js/fileMenu.js)
    ipc.on('openAddress', () => fileMenu.openAddress())
    ipc.on('exportTasks', () => fileMenu.exportTasks())
    ipc.on('exportBookmarks', () => fileMenu.exportBookmarks())
    ipc.on('exportHistory', () => fileMenu.exportHistory())
    ipc.on('sharePage', () => fileMenu.share())
    ipc.on('exportPDF', () => fileMenu.exportPDF())

    // ...and what this window has for them to act on, for the menu to grey them out when not
    var lastState = null
    var stateCheck = null
    function reportMenuState () {
      stateCheck = null
      var state = JSON.stringify(fileMenu.state())
      if (state !== lastState) {
        lastState = state
        ipc.send('menuState', JSON.parse(state))
      }
    }
    tasks.on('*', function () {
      if (!stateCheck) stateCheck = setTimeout(reportMenuState, 0)
    })
    reportMenuState()

    ipc.on('addPrivateTab', function () {
      /* new tabs can't be created in modal mode */
      if (modalMode.enabled()) {
        return
      }

      /* new tabs can't be created in focus mode */
      browserUI.addTab(tabs.add({
        private: true
      }))
    })

    // the menu bar's and Touch Bar's View Tasks: the task menu
    ipc.on('toggleTaskOverlay', function () {
      require('sidebar.js').showTaskMenu()
    })

    ipc.on('goBack', function () {
      webviews.goBackIgnoringRedirects(tabs.getSelected())
    })

    ipc.on('goForward', function () {
      webviews.callAsync(tabs.getSelected(), 'goForward')
    })

    // the Touch Bar's Reload, as ⌘R: an error page loads its original address again rather than itself
    ipc.on('reload', function () {
      const tab = tabs.get(tabs.getSelected())
      if (tab.url.startsWith(webviews.internalPages.error)) {
        webviews.update(tab.id, new URL(tab.url).searchParams.get('url'))
      } else {
        webviews.callAsync(tab.id, 'reload')
      }
    })
  }
}
