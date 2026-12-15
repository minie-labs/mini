/*
A tab's menu, a right-click on it, as Search's (TabBar.swift):

  Move to Task ›, Open in Split View, Move to New Window, Open in Tiny Window
  Duplicate, Site Information…, Copy Address, Share…, Reader View, Reload, Mute Tab, Put to Sleep
  Close Tab, Close Other Tabs, Close Tabs to the Left, Close Tabs to the Right, Reopen Closed Tab

Move to Task lists this window's tasks, each with its icon (the one the tab is in checked), then New
Task…, which makes one where the tabs are (js/tasks/newTaskInline.js) and takes the tab to it. Site
Information… opens the site's menu (js/navbar/siteMenu.js) under the tab.
*/

const remoteMenu = require('remoteMenuRenderer.js')
const browserUI = require('browserUI.js')
const webviews = require('webviews.js')
const readerView = require('readerView.js')
const urlParser = require('util/urlParser.js')

// a tab out of the task it's in, as it was (its page let go): for another task, or another window
/*
A tab taken out of its task to go elsewhere. Its page goes with it, as it is (a video playing on), when where it
goes keeps its cookies in the same place: the ordinary store, from an ordinary task to an ordinary one
(main/viewManager.js, handOverView). A private or signed-out task has a store of its own, which a page can't
change, so a tab going to or from one loads again there. A tab asleep has no page to take.
*/
function detach (tabId, to = { ordinary: false }) {
  const tab = Object.assign({}, tabs.get(tabId), { selected: false })
  if (to.ordinary && !tab.private && webviews.hasViewForTab(tabId) && webviews.partitionForTab(tabId) === 'persist:webcontent') {
    ipc.sendSync('handOverView', tabId)
  }
  browserUI.closeTab(tabId, false)
  return tab
}


function moveToTask (tabId, taskId) {
  const target = tasks.get(taskId)
  if (!target || target.tabs.has(tabId)) {
    return
  }
  // (not shown there until that task is: its page would play on unseen meanwhile, so it loads again then)
  target.tabs.add(detach(tabId), { atEnd: true })
  require('sidebar.js').renderTasks()
}

function moveToNewTask (tabId) {
  // in a private window, to a private task of its own, at once
  if (browserUI.inPrivateWindow()) {
    const tab = detach(tabId)
    const taskId = tasks.add({ private: true }, tasks.getIndex(tasks.getSelected().id) + 1)
    tasks.get(taskId).tabs.add(Object.assign(tab, { selected: true }))
    browserUI.switchToTask(taskId)
    return
  }
  const taskIcons = require('util/taskIcons.js')
  require('tasks/newTaskInline.js').open(taskIcons.freeIcon(tasks), function (name, icon, signedOut) {
    if (!tabs.has(tabId)) {
      return
    }
    const tab = detach(tabId, { ordinary: signedOut !== true })
    const index = tasks.getIndex(tasks.getSelected().id) + 1
    const taskId = tasks.add({ name: name || null, icon: icon, signedOut: signedOut === true }, index)
    tasks.get(taskId).tabs.add(Object.assign(tab, { selected: true }))
    browserUI.switchToTask(taskId)
  })
}

async function taskItems (tabId) {
  const sidebar = require('sidebar.js')
  const taskIcons = require('util/taskIcons.js')
  const here = tasks.getTaskContainingTab(tabId)
  const items = await Promise.all(tasks.inWindow().map(async function (task) {
    let icon
    try {
      icon = await sidebar.menuIcon(taskIcons.iconOf(task, tasks.getIndex(task.id)))
    } catch (e) {}
    return {
      label: tasks.nameOf(task),
      sublabel: task.private ? (tasks.nameOf(task) === l('taskPrivate') ? undefined : l('taskPrivate')) : (task.signedOut ? l('taskSignedOut') : undefined),
      type: 'checkbox',
      checked: here && task.id === here.id,
      enabled: !(here && task.id === here.id),
      icon: icon,
      click: () => moveToTask(tabId, task.id)
    }
  }))
  items.push({ type: 'separator' }, {
    label: l('tabMenuNewTask'),
    click: () => setTimeout(() => moveToNewTask(tabId), 0)
  })
  return items
}

// the tab's page let go, as it is when Mini starts: the tab keeps its place, title and mark, and its page
// loads again when it's gone to. Not a page in sight (the tab you're on, or one beside it in a split).
function canSleep (tabId) {
  const tab = tabs.get(tabId)
  if (!tab || !tab.url || !webviews.hasViewForTab(tabId) || tabId === tabs.getSelected()) {
    return false
  }
  // Mini's own pages (Settings, History...): nothing to save by it (js/tabSleep.js)
  if (require('tabSleep.js').isOwnPage(tab.url)) {
    return false
  }
  const split = require('splitView.js').active()
  return !(split && split.tabs && split.tabs.includes(tabId))
}

function toggleMute (tabId) {
  const muted = !tabs.get(tabId).muted
  if (webviews.hasViewForTab(tabId)) {
    webviews.callAsync(tabId, 'setAudioMuted', muted)
  }
  tabs.update(tabId, { muted: muted })
}

// the tabs given closed, the one the menu is for kept: gone to first, if the tab you're on is among them
function closeAll (ids, keep) {
  if (!ids.length) {
    return
  }
  if (ids.includes(tabs.getSelected())) {
    browserUI.switchToTab(keep)
  }
  ids.forEach(id => browserUI.closeTab(id))
}

function others (tabId, side) {
  const index = tabs.getIndex(tabId)
  return tabs.get().filter(function (tab, i) {
    if (tab.id === tabId) return false
    if (side === 'left') return i < index
    if (side === 'right') return i > index
    return true
  }).map(tab => tab.id)
}

/*
A tab to a window of its own (Move to New Window, ⌃⌘N, or a tab dragged out of the window and let go where
there's none: js/navbar/tabBar.js), in a task of its own, its page going with it; at a point on the screen
when dragged there. Not a private tab, nor the only tab a window has (it is a window of its own already).
*/
function moveToNewWindow (tabId, at) {
  const tab = tabs.get(tabId)
  if (!tab || tab.private || browserUI.inPrivateWindow() || onlyTab(tabId)) {
    return false
  }
  // insert after current task
  const index = tasks.getSelected() ? tasks.getIndex(tasks.getSelected().id) + 1 : undefined
  const newTask = tasks.get(tasks.add({ icon: 'house' }, index))
  newTask.tabs.add(detach(tabId, { ordinary: true }))
  ipc.send('newWindow', Object.assign({ initialTask: newTask.id }, at ? { at: at } : {}))
  browserUI.switchToTask(tasks.getSelected().id)
  return true
}

// the one tab of the only task in its window
function onlyTab (tabId) {
  return tasks.inWindow().length === 1 && tabs.count() === 1 && tabs.has(tabId)
}

/*
A tab dragged onto another of Mini's windows (js/navbar/tabBar.js): into the task that window is showing, at
its end, and shown there, its page going with it. A private tab stays among private ones and an ordinary
one among ordinary ones. The window it came from, left with nothing (its only tab gone), closes.
*/
function moveToWindow (tabId, windowId) {
  const tab = tabs.get(tabId)
  const target = tasks.find(task => task.selectedInWindow === windowId)
  if (!tab || !target || target.tabs.has(tabId) || !!tab.private !== !!target.private) {
    return false
  }
  const leaving = onlyTab(tabId)
  target.tabs.add(Object.assign(detach(tabId, { ordinary: !tab.private }), { selected: false }), { atEnd: true })
  // after the other windows have heard of it (js/tabState/windowSync.js sends on the next turn)
  setTimeout(function () {
    ipc.send('showTabInWindow', { windowId: windowId, tabId: tabId })
    if (leaving) {
      ipc.invoke('close')
    }
  }, 0)
  return true
}

// under the tab, as Search's card hangs from it; where the pointer was if the tab is out of sight
function siteInformation (tabId, x, y) {
  const el = document.querySelector('.tab-item[data-tab="' + tabId + '"]')
  const r = el && el.getBoundingClientRect()
  if (r && r.width > 0) {
    x = r.left
    y = r.bottom + 4
  }
  require('navbar/siteMenu.js').open(tabId, x, y)
}

const tabContextMenu = {
  moveToNewWindow: moveToNewWindow,
  moveToWindow: moveToWindow,
  // the tab's own items, in sections
  sections: async function (tabId, x, y) {
    const tab = tabs.get(tabId)
    const web = !!tab.url && !urlParser.isInternalURL(tab.url)
    const address = tab.url ? urlParser.getSourceURL(tab.url) : ''

    const moving = [
      { label: l('tabMenuMoveToTask'), submenu: await taskItems(tabId) }
    ]
    // Open in Split View, Remove from Split View (js/splitView.js)
    moving.push(...require('splitView.js').menuItems(tabId))
    moving.push({
      label: l('tabMenuNewWindow'),
      click: () => moveToNewWindow(tabId)
    })
    // the page alone in a small window, back here with Open in Mini (js/smallWindow.js)
    moving.push({
      label: l('tabMenuSmallWindow'),
      enabled: require('smallWindow.js').can(tabId),
      click: () => require('smallWindow.js').open(tabId)
    })

    const page = [
      {
        label: l('appMenuDuplicateTab'),
        // one of Mini's own pages is kept to one tab (js/browserUI.js)
        enabled: !browserUI.isSinglePage(tab.url),
        click: function () {
          // strip tab id so that a new one is generated
          browserUI.addTab(tabs.add({ ...tabs.get(tabId), id: undefined }), { enterEditMode: false })
        }
      },
      {
        label: l('tabMenuSiteInformation'),
        enabled: !!tab.url,
        // after this menu has gone
        click: () => setTimeout(() => siteInformation(tabId, x, y), 0)
      },
      {
        label: l('siteMenuCopyAddress'),
        enabled: !!tab.url,
        click: () => ipc.send('clipboardWriteItem', { 'text/plain': address })
      },
      {
        label: l('qrCodeCreate'),
        enabled: require('qrCode.js').can(address),
        // after this menu has gone
        click: () => setTimeout(() => require('qrCode.js').forTab(tabId, x, y), 0)
      }
    ]
    if (window.platformType === 'mac') {
      page.push({
        label: l('tabMenuShare'),
        enabled: web,
        click: () => setTimeout(() => ipc.send('shareURL', { url: address, x: x, y: y }), 0)
      })
    }
    if (tab.url && (readerView.isReader(tabId) || web)) {
      page.push(readerView.isReader(tabId)
        ? { label: l('exitReaderView'), click: () => readerView.exit(tabId) }
        : { label: l('enterReaderView'), click: () => readerView.enter(tabId, tabs.get(tabId).url) })
    }
    page.push({
      label: l('tabMenuReload'),
      enabled: !!tab.url,
      click: function () {
        if (tabs.get(tabId).url.startsWith(webviews.internalPages.error)) {
          // reload the original page rather than show the error page again
          webviews.update(tabId, new URL(tabs.get(tabId).url).searchParams.get('url'))
        } else {
          // this can't be an error page, use the normal reload method
          webviews.callAsync(tabId, 'reload')
        }
      }
    }, {
      label: tab.muted ? l('tabMenuUnmute') : l('tabMenuMute'),
      click: () => toggleMute(tabId)
    }, {
      label: l('tabMenuSleep'),
      enabled: canSleep(tabId),
      click: () => webviews.destroy(tabId)
    })

    const closing = [
      { label: l('tabMenuClose'), click: () => browserUI.closeTabByUser(tabId) },
      { label: l('tabMenuCloseOthers'), enabled: others(tabId).length > 0, click: () => closeAll(others(tabId), tabId) },
      { label: l('tabMenuCloseLeft'), enabled: others(tabId, 'left').length > 0, click: () => closeAll(others(tabId, 'left'), tabId) },
      { label: l('tabMenuCloseRight'), enabled: others(tabId, 'right').length > 0, click: () => closeAll(others(tabId, 'right'), tabId) },
      {
        label: l('tabMenuReopenClosed'),
        accelerator: 'Shift+CmdOrCtrl+T',
        registerAccelerator: false,
        enabled: tasks.getSelected().tabHistory.stack.length > 0 || browserUI.canReturnToLastTask(),
        click: () => browserUI.reopenClosedTab()
      }
    ]

    return [moving, page, closing]
  },
  show: async function (tabId, x, y) {
    if (!tabs.get(tabId)) {
      return
    }
    x = x === undefined ? undefined : Math.round(x)
    y = y === undefined ? undefined : Math.round(y)
    // a few points below the pointer, so it starts on no item: at the pointer, the first item (Move to Task)
    // was under it at once, and macOS opened its list before anything was chosen
    remoteMenu.open(await tabContextMenu.sections(tabId, x, y), x, y === undefined ? undefined : y + 4)
  }
}

module.exports = tabContextMenu
