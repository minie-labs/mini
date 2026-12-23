var urlParser = require('js/util/urlParser.js')

/* common actions that affect different parts of the UI (webviews, tabstrip, etc) */

var settings = require('util/settings/settings.js')
var webviews = require('webviews.js')
var tabBar = require('navbar/tabBar.js')
var tabEditor = require('navbar/tabEditor.js')
var searchbar = require('searchbar/searchbar.js')

/* creates a new task */

// taskData: what the task starts with (name, icon, signedOut), set before its first tab is opened, so
// a signed-out task's first page already keeps its own cookies
// New Private Window's: every task made in it is private, so none of it is kept (js/sessionRestore.js)
function inPrivateWindow () {
  return Object.hasOwn(window.globalArgs, 'private-window')
}

function addTask (taskData = {}) {
  if (inPrivateWindow()) {
    taskData = Object.assign({}, taskData, { private: true })
  }
  // insert after current task
  let index
  if (tasks.getSelected()) {
    index = tasks.getIndex(tasks.getSelected().id) + 1
  }
  tasks.setSelected(tasks.add(taskData, index))

  tabBar.updateAll()
  addTab()
}

/* creates a new tab */

/*
options
  options.enterEditMode - whether to enter editing mode when the tab is created. Defaults to true.
  options.openInBackground - whether to open the tab without switching to it. Defaults to false.
*/
function addTab (tabId = tabs.add(), options = {}) {
  // one of Mini's own pages already open (isSinglePage): gone to, not opened again
  var isPage = singlePageMatcher(tabs.get(tabId).url)
  if (isPage && findPageTab(isPage, tabId)) {
    tabs.destroy(tabId, true, false)
    openPageOnce(isPage, null)
    return
  }

  /*
  adding a new tab should destroy the current one if either:
  * The current tab is an empty, non-private tab, and the new tab is private
  * The current tab is empty, and the new tab has a URL
  */

  if (!options.openInBackground && !tabs.get(tabs.getSelected()).url && ((!tabs.get(tabs.getSelected()).private && tabs.get(tabId).private) || tabs.get(tabId).url)) {
    destroyTab(tabs.getSelected())
  }

  tabBar.addTab(tabId)
  webviews.add(tabId)

  if (!options.openInBackground) {
    switchToTab(tabId, {
      focusWebview: options.enterEditMode === false
    })
    if (options.enterEditMode !== false) {
      tabEditor.show(tabId)
    }
  } else {
    tabBar.getTab(tabId).scrollIntoView()
  }
}

// the tabs slide to their new places (tabBar.animateReorder)
function moveTabLeft (tabId = tabs.getSelected()) {
  tabBar.animateReorder(function () {
    tabs.moveBy(tabId, -1)
    tabBar.updateAll()
  })
}

function moveTabRight (tabId = tabs.getSelected()) {
  tabBar.animateReorder(function () {
    tabs.moveBy(tabId, 1)
    tabBar.updateAll()
  })
}

/* destroys a task object and the associated webviews */

function destroyTask (id) {
  var task = tasks.get(id)
  if (!task) {
    return
  }

  task.tabs.forEach(function (tab) {
    webviews.destroy(tab.id)
  })

  // a signed-out task takes what it was signed in to with it; a private one, what it kept meanwhile
  if (task.signedOut) {
    ipc.invoke('clearTaskStorage', webviews.taskPartition(id))
  }
  if (task.private) {
    ipc.invoke('clearTaskStorage', webviews.privateTaskPartition(id))
  }

  tasks.destroy(id)
}

/* destroys the webview and tab element for a tab */
function destroyTab (id, remember = true) {
  tabBar.removeTab(id)
  tabs.destroy(id, true, remember) // remove from state - returns the index of the destroyed tab
  webviews.destroy(id) // remove the webview
}

// a task's pages: its tabs with something open in them (a blank tab is nothing to lose, nor the new tab page a
// private tab opens on: closing a private task of only that asked, as if a page would be lost)
function openPagesIn (taskId) {
  var task = tasks.get(taskId)
  return task ? task.tabs.get().filter(tab => !!tab.url && urlParser.getSourceURL(tab.url) !== 'mini://newtab' && tab.url !== urlParser.parse('mini://newtab')) : []
}

// how many pages are open in this window, every task's (main/windowManagement.js asks before closing it)
window.openPageCount = function () {
  var n = 0
  tasks.inWindow().forEach(task => { n += openPagesIn(task.id).length })
  return n
}

/*
As Search asks before deleting a space (Spaces.swift, Ask.sure): "Close “Task 3”?", what goes and what
stays, Cancel or Close. Only when there's a page open in it: a task of blank tabs closes at once.
*/
function confirmCloseTask (taskId) {
  var task = tasks.get(taskId)
  var count = openPagesIn(taskId).length
  if (!task || count === 0) {
    return Promise.resolve(true)
  }
  var name = tasks.nameOf(task)
  // a private task kept no history: what goes is all there was of it
  var detail = task.private
    ? l(count === 1 ? 'closeTaskDetailPrivateOne' : 'closeTaskDetailPrivate')
    : task.signedOut
      ? l(count === 1 ? 'closeTaskDetailSignedOutOne' : 'closeTaskDetailSignedOut')
      : l(count === 1 ? 'closeTaskDetailOne' : 'closeTaskDetail')
  return ipc.invoke('miniDialog', {
    title: l('closeTaskConfirm').replace('%s', name),
    detail: detail.replace('%n', count),
    buttons: [l('dialogSkipButton'), l('closeTaskButton')],
    defaultId: 1,
    cancelId: 0,
    danger: true
  }).then(result => result.response === 1, () => false)
}

/*
Every task closed at once (the task menu's Close All Tasks…), always asked first, as Search asks before
deleting: a new empty task is left in their place.
*/
function closeAllTasks () {
  var count = tasks.inWindow().length
  var pages = 0
  var signedOut = false
  var allPrivate = true
  tasks.inWindow().forEach(function (task) {
    pages += openPagesIn(task.id).length
    signedOut = signedOut || !!task.signedOut
    allPrivate = allPrivate && !!task.private
  })
  // a private window's: none of them kept any history
  var detail = l(allPrivate ? 'closeAllTasksDetailPrivate' : signedOut ? 'closeAllTasksDetailSignedOut' : 'closeAllTasksDetail')
  return ipc.invoke('miniDialog', {
    title: l(count === 1 ? 'closeAllTasksConfirmOne' : 'closeAllTasksConfirm').replace('%n', count),
    detail: detail.replace('%n', pages),
    buttons: [l('dialogSkipButton'), l('closeAllTasksButton')],
    defaultId: 1,
    cancelId: 0,
    danger: true
  }).then(function (result) {
    if (result.response !== 1) {
      return
    }
    var old = tasks.inWindow().map(task => task.id)
    addTask()
    old.forEach(id => destroyTask(id))
    tabBar.updateAll()
  }, function () {})
}

/* destroys a task, and either switches to the next most-recent task or creates a new one */

// options.confirmed: asked already (or not to be asked): closes at once
function closeTask (taskId, options = {}) {
  // a page open in it (and it's not the last, which is only emptied): asked first
  if (!options.confirmed && tasks.get(taskId) && tasks.inWindow().length > 1 && openPagesIn(taskId).length > 0) {
    confirmCloseTask(taskId).then(function (ok) {
      if (ok) {
        closeTask(taskId, { confirmed: true })
      }
    })
    return
  }
  // already closed: closing a task with tabs waits a few seconds (so it can be undone), and it may have gone meanwhile
  if (!tasks.get(taskId)) {
    return
  }

  // the last task left isn't closed (any other can be, Mini too): closing it only empties it
  if (tasks.inWindow().length === 1) {
    var only = tasks.get(taskId)
    if (only.tabs.count() === 0) {
      only.tabs.add()
      switchToTask(taskId)
    }
    return
  }

  var previousCurrentTask = tasks.getSelected().id

  destroyTask(taskId)

  if (taskId === previousCurrentTask) {
    // the current task was closed (never the last: that one is only emptied, above): to the most recent left
    const mostRecent = tasks.byRecency()[0]
    return switchToTask(mostRecent.id)
  }
}

/* destroys a tab, and either switches to the next tab or creates a new one */

// remember: false when the tab only moves elsewhere (it isn't offered by Reopen Closed Tab)
function closeTab (tabId, remember = true) {
  // a page of a split: out of it first, and the page beside it gets the keys (js/splitView.js)
  var partner = require('splitView.js').closing(tabId)
  if (tabId === tabs.getSelected()) {
    var currentIndex = tabs.getIndex(tabs.getSelected())
    var nextTab = (partner && tabs.get(partner)) ||
    tabs.getAtIndex(currentIndex - 1) || tabs.getAtIndex(currentIndex + 1)

    destroyTab(tabId, remember)

    if (nextTab) {
      switchToTab(nextTab.id)
    } else {
      addTab()
    }
  } else {
    destroyTab(tabId, remember)
  }
}

/*
A tab closed by hand (⌘W, its cross, a middle click, its menu's Close Tab). Closing a task's last tab when
there's nothing in it closes the task; when it's the window's only task as well, the window closes, as its
red light closes it. A last tab with a page in it gives way to an empty one first, as before.
*/
function closeTabByUser (tabId) {
  var task = tasks.getTaskContainingTab(tabId)
  var tab = task && task.tabs.get(tabId)
  var empty = tab && (!tab.url || tab.url === urlParser.parse('mini://newtab'))
  if (!tab || task.tabs.count() !== 1 || !empty) {
    closeTab(tabId)
    return
  }
  if (tasks.inWindow().length > 1) {
    closeTask(task.id)
  } else {
    ipc.invoke('close')
  }
}

function setWindowTitle () {
  const task = tasks.getSelected()
  const tab = task.tabs.get(task.tabs.getSelected())

  const truncateString = (str, len) => {
    if (str.length > len) {
      return str.substring(0, len) + '...'
    } else {
      return str
    }
  }

  const title = [
    truncateString(tab.title || '', 100),
    truncateString(task.name || '', 100),
    'Mini'
  ].filter(str => !!str).join(' | ')

  if (document.title !== title) {
    document.title = title
    ipc.send('set-window-title', title)
  }
}

/* changes the currently-selected task and updates the UI */

function switchToTask (id) {
  tasks.setSelected(id)

  tabBar.updateAll()

  var taskData = tasks.get(id)

  if (taskData.tabs.count() > 0) {
    var selectedTab = taskData.tabs.getSelected()

    // if the task has no tab that is selected, switch to the most recent one

    if (!selectedTab) {
      selectedTab = taskData.tabs.get().sort(function (a, b) {
        return b.lastActivity - a.lastActivity
      })[0].id
    }

    switchToTab(selectedTab)
  } else {
    addTab()
  }

  setWindowTitle(taskData)
}

tasks.on('task-updated', function (id, key) {
  if (key === 'name' && id === tasks.getSelected().id) {
    setWindowTitle()
  }
})

tasks.on('tab-selected', function () {
  setWindowTitle()
})

tasks.on('tab-updated', function (id, key) {
  if (key === 'title') {
    setWindowTitle()
  }
})

/* switches to a tab - update the webview, state, tabstrip, etc. */

/*
"New tab", as Search does it: if this task already has an empty tab, go to it and type there
instead of adding another. Private tabs and tabs opened with an address don't come through here.
*/
function addBlankTab () {
  var empty = tabs.get().find(function (tab) {
    return !tab.private && (!tab.url || tab.url === urlParser.parse('mini://newtab'))
  })

  if (empty) {
    if (empty.id !== tabs.getSelected()) {
      switchToTab(empty.id)
    }
    tabEditor.show(empty.id)
    return empty.id
  }

  // as Search does: the field, for where the new tab will go; the tab is made only once somewhere is
  // chosen (a suggestion clicked, an address or a search entered), and nothing is made if it's put away
  tabEditor.showForNewTab()
  return null
}

function switchToTab (id, options) {
  options = options || {}

  tabs.setSelected(id)
  tabBar.setActiveTab(id)
  webviews.setSelected(id, {
    focus: options.focusWebview !== false
  })

  tabEditor.hide()

  if (!tabs.get(id).url) {
    document.body.classList.add('is-ntp')
  } else {
    document.body.classList.remove('is-ntp')
  }
}

tasks.on('tab-updated', function (id, key) {
  if (key === 'url' && id === tabs.getSelected()) {
    document.body.classList.remove('is-ntp')
  }
})

/*
A page's pop-up, or a link it opens in a tab (asTab: ⌘-click, a middle click, a link or a window.open() that asks
for a new tab; main/viewManager.js), with its page already made: next to the tab it came from, wherever new tabs
go otherwise (Settings › Tabs › Advanced › New tabs), and, for a link, in front or behind as the click (and
Settings) say.
*/
webviews.bindEvent('did-create-popup', function (tabId, popupId, initialURL, asTab) {
  var popupTab = tabs.add({
    // in most cases, initialURL will be overwritten once the popup loads, but if the URL is a downloaded file, it will remain the same
    url: initialURL,
    private: tabs.get(tabId).private
  }, { besideSelected: true })
  tabBar.addTab(popupTab)
  webviews.add(popupTab, popupId)
  if (!asTab || asTab.foreground || settings.get('openTabsInForeground')) {
    switchToTab(popupTab)
  }
})

// Share a Tab (main/screenShare.js): the tabs of the task in front, in its order
ipc.on('screenShareTabs', function (e, requestId) {
  ipc.send('screenShareTabsReply', requestId, tabs.get().map(tab => ({
    id: tab.id,
    title: tab.title,
    url: tab.url,
    favicon: tab.favicon ? tab.favicon.url : null
  })))
})

webviews.bindIPC('close-window', function (tabId, args) {
  closeTab(tabId)
})

ipc.on('set-file-view', function (e, data) {
  tabs.get().forEach(function (tab) {
    if (tab.url === data.url) {
      tabs.update(tab.id, { isFileView: data.isFileView })
    }
  })
})

/*
Mini, the first task, as Search keeps its home space: first while it's there, never moved, always signed in.
It can be renamed, and closed like any task as long as another is left. A profile gets it once: the first
time (in front of the tasks it already has, unless its first task has no name of its own, which then
becomes it); closed after that, it stays closed.
*/
function ensureHomeTask () {
  var settings = require('util/settings/settings.js')
  var home = tasks.find(task => task.home)
  if (!home && settings.get('homeTaskAdded') === true) {
    return
  }
  if (!home) {
    var first = tasks.byIndex(0)
    if (first && !first.name && !first.signedOut) {
      tasks.update(first.id, { home: true, name: l('homeTaskName'), icon: 'house' })
      home = first
    } else {
      var id = tasks.add({ home: true, name: l('homeTaskName'), icon: 'house' })
      tasks.get(id).tabs.add()
      home = tasks.get(id)
    }
  }
  // first, whatever order it was left in
  var at = tasks.getIndex(home.id)
  if (at !== 0) {
    tasks.splice(at, 1)
    tasks.splice(0, 0, home)
  }
  if (home.signedOut) {
    tasks.update(home.id, { signedOut: false })
  }
  settings.set('homeTaskAdded', true)
}

/*
A page of Mini's own kept to one tab at most, Settings or Bookmarks: whichever way it's asked for (its
button, its key, a command, its address typed in), an open one is gone to rather than another opened.
*/
function isSettingsURL (url) {
  return !!url && (url.startsWith('mini://settings') || url.startsWith('mini://app/pages/settings/'))
}

function isBookmarksURL (url) {
  return !!url && (url.startsWith('mini://bookmarks') || url.startsWith('mini://app/pages/bookmarks/'))
}

// History and Downloads, each a page of Mini's own in a tab (pages/history, pages/downloads)
function isHistoryURL (url) {
  return !!url && (url.startsWith('mini://history') || url.startsWith('mini://app/pages/history/'))
}

function isDownloadsURL (url) {
  return !!url && (url.startsWith('mini://downloads') || url.startsWith('mini://app/pages/downloads/'))
}

/*
Mini's own pages kept to one tab each, in a task: Settings, Bookmarks, History, Downloads, What's New. However
a tab is asked for one that's open in this task (its button or key, its address typed in, a link, Duplicate Tab,
a closed tab reopened), the open one is gone to instead (addTab, openPageOnce). A task keeps to itself: one
open in another task stays there, and the page opens in this one. Not the new tab page, the error page,
the PDF viewer or Reader View: each of those is one per page it shows.
*/
const singlePages = ['settings', 'bookmarks', 'history', 'downloads', 'whatsnew']

// which of them a URL is ('history'), or null
function singlePageName (url) {
  return singlePages.find(n => !!url && (url.startsWith('mini://' + n) || url.startsWith('mini://app/pages/' + n + '/'))) || null
}

// the same, as a test for tabs' URLs (findPageTab, openPageOnce); null if none
function singlePageMatcher (url) {
  var name = singlePageName(url)
  return name ? u => singlePageName(u) === name : null
}

function isSinglePage (url) {
  return !!singlePageName(url)
}

// exceptId: a tab just made for it, not counted as the open one
// the page open in this task, if it is (never another task's: they keep to themselves)
function findPageTab (isPage, exceptId) {
  var here = tabs.get().find(tab => tab.id !== exceptId && isPage(tab.url))
  return here ? { task: tasks.getSelected(), tab: here } : null
}

/*
options.inTab: the tab it was asked for from, opened there if the page isn't open yet (as when its address
is typed in); without it, a new tab. A blank tab it was asked from, left behind when the open one is gone
to, is closed (unless it's all its task has). goTo(tabId): told the tab it's in, open or opened.
*/
function openPageOnce (isPage, pageURL, options = {}, goTo = function () {}) {
  // asked for from the field opened for a new tab: not in the page behind it
  if (tabEditor.pendingNewTab) {
    options = Object.assign({}, options, { inTab: null })
  }
  var existing = findPageTab(isPage)
  var from = options.inTab ? tasks.getTaskContainingTab(options.inTab) : null
  if (existing && existing.tab.id !== options.inTab) {
    var leftBehind = from && from.tabs.get(options.inTab)
    switchToTab(existing.tab.id)
    goTo(existing.tab.id)
    // the blank tab it was asked from, in this task, isn't needed now
    if (leftBehind && !leftBehind.url && from.id === existing.task.id && tabs.count() > 1) {
      destroyTab(leftBehind.id)
    }
    return
  }
  if (existing) {
    switchToTab(existing.tab.id)
    goTo(existing.tab.id)
    return
  }
  if (options.inTab) {
    webviews.update(options.inTab, pageURL)
  } else {
    addTab(tabs.add({ url: pageURL }), { enterEditMode: false })
  }
}

function openSettings (options = {}) {
  // a section asked for by name ('extensions'): openSettings('extensions')
  if (typeof options === 'string') {
    options = { section: options }
  }
  var settingsURL = 'mini://app/pages/settings/index.html' + (options.section ? '#' + options.section : '')
  openPageOnce(isSettingsURL, settingsURL, options, function (tabId) {
    // the open Settings tab goes to the section
    if (options.section) {
      webviews.callAsync(tabId, 'executeJavaScript', 'location.hash = ' + JSON.stringify('#' + options.section))
    }
  })
}

// the Bookmarks page (pages/bookmarks)
function openBookmarks (options = {}) {
  openPageOnce(isBookmarksURL, 'mini://app/pages/bookmarks/index.html', options)
}

// the History page (pages/history)
function openHistory (options = {}) {
  // somewhere private: your history isn't shown (js/util/inPrivate.js)
  if (require('util/inPrivate.js')()) return
  openPageOnce(isHistoryURL, 'mini://app/pages/history/index.html', options)
}

// the Downloads page (pages/downloads)
function openDownloads (options = {}) {
  openPageOnce(isDownloadsURL, 'mini://app/pages/downloads/index.html', options)
}

searchbar.events.on('url-selected', function (data) {
  /*
  A ! command's result (from !bookmarks, !history…) or one of Mini's own pages (mini://settings, mini://history…)
  always opens in a new tab, leaving the page you were on where it is; in the tab you're in only when that's
  an empty new tab anyway.
  */
  var typed = (tabEditor.input && tabEditor.input.value || '').trim()
  var current = tabs.get(tabs.getSelected())
  var currentIsEmpty = !current || !current.url || current.url === urlParser.parse('mini://newtab')
  var ownTab = !data.background && !currentIsEmpty && (typed.startsWith('!') || urlParser.parse(data.url).startsWith('mini://'))

  // the field was opened for a new tab (+, mod+T): the tab is made now, for what was chosen
  var forNewTab = (tabEditor.pendingNewTab || ownTab) && !data.background

  // Settings typed in (or picked): the open one, if there is one
  if (isSettingsURL(urlParser.parse(data.url))) {
    tabEditor.hide()
    // its section too, if one's given (mini://settings#privacy)
    var section = urlParser.parse(data.url).split('#')[1]
    openSettings(Object.assign(data.background || forNewTab ? {} : { inTab: tabs.getSelected() }, section ? { section } : {}))
    return
  }
  // the rest of Mini's own pages (Bookmarks, History, Downloads, What's New): the open one, if there is one
  var isPage = singlePageMatcher(urlParser.parse(data.url))
  if (isPage) {
    tabEditor.hide()
    openPageOnce(isPage, urlParser.parse(data.url), data.background || forNewTab ? {} : { inTab: tabs.getSelected() })
    return
  }

  if (forNewTab) {
    tabEditor.hide()
    // at the end of the tabs, as Search's + and mod+T put it, not beside the tab you were on
    var newTabId = tabs.add({}, { atEnd: true })
    addTab(newTabId, { enterEditMode: false })
    webviews.update(newTabId, data.url)
    return
  }

  if (data.background) {
    var newTab = tabs.add({
      url: data.url,
      private: tabs.get(tabs.getSelected()).private
    })
    addTab(newTab, {
      enterEditMode: false,
      openInBackground: true
    })
  } else {
    webviews.update(tabs.getSelected(), data.url)
    tabEditor.hide()
  }
})

tabBar.events.on('tab-selected', function (id) {
  switchToTab(id)
})

tabBar.events.on('tab-closed', function (id) {
  closeTabByUser(id)
})

/*
Reopen Closed Tab (the File menu, ⇧⌘T, a tab's menu): the tab last closed in this task. With none closed yet,
in the new empty task Mini opened at startup, the tabs you had before, as the suggestion under the address
bar does (js/searchbar/restoreTaskPlugin.js): back to the last task, the empty one closed.
*/
function reopenClosedTab () {
  const restored = tasks.getSelected().tabHistory.pop()
  if (restored) {
    addTab(tabs.add(restored), { enterEditMode: false })
    return
  }
  returnToLastTask()
}

function canReturnToLastTask () {
  return !!window.createdNewTaskOnStartup && tasks.getSelected().tabs.isEmpty() && !!tasks.byRecency()[1]
}

function returnToLastTask () {
  if (!canReturnToLastTask()) return
  const thisTask = tasks.getSelected().id
  switchToTask(tasks.byRecency()[1].id)
  closeTask(thisTask)
}

module.exports = {
  ensureHomeTask,
  openSettings,
  isSettingsURL,
  isSinglePage,
  singlePageName,
  openBookmarks,
  isBookmarksURL,
  openHistory,
  isHistoryURL,
  openDownloads,
  isDownloadsURL,
  addTask,
  inPrivateWindow,
  addTab,
  addBlankTab,
  destroyTask,
  destroyTab,
  closeTask,
  closeAllTasks,
  openPagesIn,
  closeTab,
  closeTabByUser,
  switchToTask,
  switchToTab,
  moveTabLeft,
  moveTabRight,
  reopenClosedTab,
  canReturnToLastTask,
  returnToLastTask
}
