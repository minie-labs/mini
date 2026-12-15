const keybindings = require('keybindings.js')
var webviews = require('webviews.js')
var browserUI = require('browserUI.js')
var modalMode = require('modalMode.js')
var tabEditor = require('navbar/tabEditor.js')
var urlParser = require('util/urlParser.js')
var keyMapModule = require('util/keyMap.js')
var settings = require('util/settings/settings.js')

var keyMap = keyMapModule.userKeyMap(settings.get('keyMap'))

const defaultKeybindings = {
  initialize: function () {
    keybindings.defineShortcut('quitMin', function () {
      ipc.send('quit')
    })

    keybindings.defineShortcut('addTab', function () {
      /* new tabs can't be created in modal mode */
      if (modalMode.enabled()) {
        return
      }

      browserUI.addBlankTab()
    })

    keybindings.defineShortcut('addPrivateTab', function () {
      /* new tabs can't be created in modal mode */
      if (modalMode.enabled()) {
        return
      }

      /* new tabs can't be created in focus mode */
      browserUI.addTab(tabs.add({
        private: true
      }))
    })

    /* Split View, as Search's keys (js/splitView.js) */
    keybindings.defineShortcut('splitView', function () {
      if (modalMode.enabled()) {
        return
      }
      require('splitView.js').splitKey()
    })
    keybindings.defineShortcut('focusLeftPane', function () {
      require('splitView.js').focusSide(true)
    })
    keybindings.defineShortcut('focusRightPane', function () {
      require('splitView.js').focusSide(false)
    })

    keybindings.defineShortcut('duplicateTab', function () {
      if (modalMode.enabled()) {
        return
      }

      const sourceTab = tabs.get(tabs.getSelected())
      // strip tab id so that a new one is generated
      const newTab = tabs.add({ ...sourceTab, id: undefined }, { besideSelected: true })

      browserUI.addTab(newTab, { enterEditMode: false })
    })

    keybindings.defineShortcut('enterEditMode', function (e) {
      tabEditor.show(tabs.getSelected())
      return false
    })

    keybindings.defineShortcut('runShortcut', function (e) {
      tabEditor.show(tabs.getSelected(), '!')
    })

    keybindings.defineShortcut('closeTab', function (e) {
      browserUI.closeTabByUser(tabs.getSelected())
    }, { contexts: ['default'] })

    keybindings.defineShortcut('moveTabLeft', function (e) {
      browserUI.moveTabLeft(tabs.getSelected())
    })

    keybindings.defineShortcut('moveTabRight', function (e) {
      browserUI.moveTabRight(tabs.getSelected())
    })

    keybindings.defineShortcut('restoreTab', function (e) {
      var restoredTab = tasks.getSelected().tabHistory.pop()

      // The tab history stack is empty
      if (!restoredTab) {
        return
      }

      browserUI.addTab(tabs.add(restoredTab), {
        enterEditMode: false
      })
    })

    keybindings.defineShortcut('addToFavorites', function (e) {
      tabEditor.show(tabs.getSelected(), null, false) // we need to show the bookmarks button, which is only visible in edit mode
      tabEditor.container.querySelector('.bookmarks-button').click()
    })

    keybindings.defineShortcut('showBookmarks', function () {
      tabEditor.show(tabs.getSelected(), '!bookmarks ')
    })

    // the bookmarks' and the extensions' popovers, as their buttons open them (even with the buttons hidden)
    keybindings.defineShortcut('bookmarksPopover', function () {
      require('navbar/bookmarksMenu.js').open()
    })
    keybindings.defineShortcut('extensionsPopover', function () {
      require('navbar/extensionActions.js').open()
    })

    // cmd+x should switch to tab x. Cmd+9 should switch to the last tab

    for (var i = 1; i < 9; i++) {
      (function (i) {
        // cmd+1 switched to the next tab in versions <= 1.34. If it is set as a custom shortcut to match this behavior, don't register the default shortcut.
        if (i === 1 && (keyMap.switchToNextTab === 'mod+1' || (keyMap.switchToNextTab instanceof Array && keyMap.switchToNextTab.includes('mod+1')))) {
          return
        }

        keybindings.defineShortcut({ keys: 'mod+' + i }, function (e) {
          var newTab = tabs.getAtIndex(i - 1)
          if (newTab) {
            browserUI.switchToTab(newTab.id)
          }
        })
      })(i)
    }

    keybindings.defineShortcut('gotoLastTab', function (e) {
      browserUI.switchToTab(tabs.getAtIndex(tabs.count() - 1).id)
    })

    keybindings.defineShortcut('gotoFirstTab', function (e) {
      browserUI.switchToTab(tabs.getAtIndex(0).id)
    })

    keybindings.defineShortcut({ keys: 'esc' }, function (e) {
      if (webviews.backdropRequests.length === 0 && document.activeElement.tagName !== 'INPUT') {
        webviews.callAsync(tabs.getSelected(), 'stop')
      }

      // on an empty tab the field stays, at rest (js/navbar/tabEditor.js); anywhere else it goes
      tabEditor.rest()

      if (modalMode.enabled() && modalMode.onDismiss) {
        modalMode.onDismiss()
        modalMode.onDismiss = null
      }

      // exit full screen mode
      webviews.callAsync(tabs.getSelected(), 'executeJavaScript', 'if(document.webkitIsFullScreen){document.webkitExitFullscreen()}')

      webviews.callAsync(tabs.getSelected(), 'focus')
    })

    keybindings.defineShortcut('goBack', function (d) {
      webviews.goBackIgnoringRedirects(tabs.getSelected())
    })

    keybindings.defineShortcut('goForward', function (d) {
      webviews.callAsync(tabs.getSelected(), 'goForward')
    })

    keybindings.defineShortcut('switchToPreviousTab', function (d) {
      var currentIndex = tabs.getIndex(tabs.getSelected())
      var previousTab = tabs.getAtIndex(currentIndex - 1)

      if (previousTab) {
        browserUI.switchToTab(previousTab.id)
      } else {
        browserUI.switchToTab(tabs.getAtIndex(tabs.count() - 1).id)
      }
    })

    keybindings.defineShortcut('switchToNextTab', function (d) {
      var currentIndex = tabs.getIndex(tabs.getSelected())
      var nextTab = tabs.getAtIndex(currentIndex + 1)

      if (nextTab) {
        browserUI.switchToTab(nextTab.id)
      } else {
        browserUI.switchToTab(tabs.getAtIndex(0).id)
      }
    })

    keybindings.defineShortcut('switchToNextTask', function (d) {
      const taskSwitchList = tasks.inWindow().filter(t => !tasks.isCollapsed(t.id))

      const currentTaskIdx = taskSwitchList.findIndex(t => t.id === tasks.getSelected().id)

      const nextTask = taskSwitchList[currentTaskIdx + 1] || taskSwitchList[0]
      browserUI.switchToTask(nextTask.id)
    })

    keybindings.defineShortcut('switchToPreviousTask', function (d) {
      const taskSwitchList = tasks.inWindow().filter(t => !tasks.isCollapsed(t.id))

      const currentTaskIdx = taskSwitchList.findIndex(t => t.id === tasks.getSelected().id)
      const taskCount = taskSwitchList.length

      const previousTask = taskSwitchList[currentTaskIdx - 1] || taskSwitchList[taskCount - 1]
      browserUI.switchToTask(previousTask.id)
    })

    // ⌃1 to ⌃9: the task at that place in the list, as the task menu shows them (js/sidebar.js). On macOS
    // only: on Windows and Linux Control is the shortcut key, and Control+number goes to a tab
    for (var t = 1; t < 10 && window.platformType === 'mac'; t++) {
      (function (t) {
        keybindings.defineShortcut({ keys: 'ctrl+' + t }, function () {
          var task = tasks.inWindow()[t - 1]
          if (task && task.id !== tasks.getSelected().id) {
            browserUI.switchToTask(task.id)
          }
        })
      })(t)
    }

    // shift+option+cmd+x should switch to task x

    for (var i = 1; i < 10; i++) {
      (function (i) {
        keybindings.defineShortcut({ keys: 'shift+option+mod+' + i }, function (e) {
          const taskSwitchList = tasks.inWindow().filter(t => !tasks.isCollapsed(t.id))
          if (taskSwitchList[i - 1]) {
            browserUI.switchToTask(taskSwitchList[i - 1].id)
          }
        })
      })(i)
    }

    keybindings.defineShortcut('closeAllTabs', function (d) { // destroys all current tabs, and creates a new, empty tab. Kind of like creating a new window, except the old window disappears.
      var tset = tabs.get()
      for (var i = 0; i < tset.length; i++) {
        browserUI.destroyTab(tset[i].id)
      }

      browserUI.addTab() // create a new, blank tab
    })

    keybindings.defineShortcut('closeWindow', function() {
      ipc.invoke('close')
    })

    keybindings.defineShortcut('reload', function () {
      if (tabs.get(tabs.getSelected()).url.startsWith(webviews.internalPages.error)) {
        // reload the original page rather than show the error page again
        webviews.update(tabs.getSelected(), new URL(tabs.get(tabs.getSelected()).url).searchParams.get('url'))
      } else {
        // this can't be an error page, use the normal reload method
        webviews.callAsync(tabs.getSelected(), 'reload')
      }
    })

    keybindings.defineShortcut('reloadIgnoringCache', function () {
      webviews.callAsync(tabs.getSelected(), 'reloadIgnoringCache')
    })

    // the History page, as Safari's ⌘Y shows it (!history in the field still searches it)
    keybindings.defineShortcut('showHistory', function () {
      require('browserUI.js').openHistory()
    })
    // every download kept, as Chrome's ⇧⌘J
    keybindings.defineShortcut('showDownloadsPage', function () {
      require('browserUI.js').openDownloads()
    })

    keybindings.defineShortcut('copyPageURL', function () {
      const tab = tabs.get(tabs.getSelected())
      const url = urlParser.getSourceURL(tab.url)
      if (url) {
        const anchorTag = document.createElement('a')
        anchorTag.href = url
        anchorTag.textContent = url

        ipc.send('clipboardWriteItem', {
          'text/plain': url,
          'text/html': anchorTag.outerHTML,
          'electron application/bookmark': {
            title: tab.title,
            url: url
          }
        })
      }
    })
  }
}

module.exports = defaultKeybindings
