/*
What extensions do with Mini's tabs (main/extensionTabs.js answers chrome.tabs, tabGroups and sessions; this is
the window's half): where each tab is in the column, and which are highlighted (picked: js/tabSelection.js), told
to the main process as it changes; and, when an extension asks, a tab moved, duplicated, put to sleep (Chrome's
discard), highlighted; the tabs closed lately, and one of them back; a search, with Mini's search engine; a site's
icon (an extension's _favicon address). A tab an extension has put in a group wears its colour down its edge.
*/
const { ipcRenderer } = require('electron')
const browserUI = require('browserUI.js')
const webviews = require('webviews.js')
const tabBar = require('navbar/tabBar.js')
const tabSelection = require('tabSelection.js')
const searchEngine = require('util/searchEngine.js')
const faviconCache = require('util/faviconCache.js')

// Chrome's tab group colours
const groupColors = { grey: '#5f6368', blue: '#1a73e8', red: '#d93025', yellow: '#f9ab00', green: '#188038', pink: '#d01884', purple: '#a142f4', cyan: '#007b83', orange: '#fa903e' }
let groups = {} // tab id -> { color, title }

let stateTimer = null
function sendState () {
  clearTimeout(stateTimer)
  stateTimer = setTimeout(function () {
    if (!window.tabs) return
    ipcRenderer.send('extensionTabsState', {
      order: tabs.get().map(t => t.id),
      selected: tabs.getSelected(),
      highlighted: tabSelection.picked()
    })
  }, 50)
}

function paint (tabId, el) {
  if (!el) return
  const group = groups[tabId]
  el.classList.toggle('in-extension-group', !!group)
  if (group) {
    el.style.setProperty('--extension-group-color', groupColors[group.color] || groupColors.grey)
  } else {
    el.style.removeProperty('--extension-group-color')
  }
}

function moveTo (tabId, index) {
  const from = tabs.getIndex(tabId)
  if (from === -1) return false
  const count = tabs.count()
  const to = index === -1 || index >= count ? count - 1 : Math.max(0, index)
  if (to === from) return true
  tabBar.animateReorder(function () {
    const [tab] = tabs.splice(from, 1)
    tabs.splice(to, 0, tab)
    tabBar.updateAll()
  })
  return true
}

const actions = {
  move: function (data) {
    if (!tabs.has(data.tabId)) return { error: 'No such tab' }
    return { done: moveTo(data.tabId, Number.isInteger(data.index) ? data.index : -1) }
  },
  duplicate: function (data) {
    const tab = tabs.get(data.tabId)
    if (!tab) return { error: 'No such tab' }
    browserUI.addTab(tabs.add({ url: tab.url, title: tab.title, private: tab.private }, { besideSelected: true }), { enterEditMode: false })
    return { done: true }
  },
  // put to sleep, as Mini does a tab left alone: its page closed, its place kept
  discard: function (data) {
    const tab = tabs.get(data.tabId)
    if (!tab || tab.selected || tabs.getSelected() === data.tabId || !tab.hasWebContents) return { done: false }
    webviews.destroy(data.tabId)
    return { done: true }
  },
  highlight: function (data) {
    const order = tabs.get().map(t => t.id)
    const picked = [].concat(data.indices || []).map(i => order[i]).filter(Boolean)
    if (!picked.length) return { error: 'No tab at index: ' + [].concat(data.indices)[0] + '.' }
    if (tabs.getSelected() !== picked[0]) browserUI.switchToTab(picked[0])
    tabSelection.ids = new Set(picked.length > 1 ? picked : [])
    tabSelection.anchor = picked[0]
    tabSelection.render()
    sendState()
    return { done: true }
  },
  // the latest first
  recentlyClosed: function () {
    const stack = tasks.getSelected().tabHistory.stack || []
    return stack.slice().reverse().map(t => ({ url: t.url, title: t.title, closedAt: t.lastActivity }))
  },
  restoreClosed: function (data) {
    const stack = tasks.getSelected().tabHistory.stack || []
    const at = stack.length - 1 - (Number(data.index) || 0)
    if (at < 0 || at >= stack.length) return { done: false }
    const [tab] = stack.splice(at, 1)
    browserUI.addTab(tabs.add(tab), { enterEditMode: false })
    return { done: true }
  },
  search: function (data) {
    const url = searchEngine.getCurrent().searchURL.replace('%s', encodeURIComponent(data.text))
    if (data.disposition === 'CURRENT_TAB' && data.tabId && tabs.has(data.tabId)) {
      webviews.update(data.tabId, url)
    } else if (data.disposition === 'CURRENT_TAB' && tabs.getSelected()) {
      webviews.update(tabs.getSelected(), url)
    } else {
      browserUI.addTab(tabs.add({ url }), { enterEditMode: false })
    }
    return { done: true }
  },
  favicon: function (data) {
    return { url: faviconCache.get('https://' + data.host) }
  }
}

module.exports = {
  initialize: function () {
    ipcRenderer.on('extensionTabAction', function (e, data) {
      let result
      try {
        result = actions[data.action] ? actions[data.action](data) : { error: 'Unknown action' }
      } catch (err) {
        result = { error: err.message }
      }
      ipcRenderer.send('extensionTabActionDone', data.requestId, result)
    })

    ipcRenderer.on('extensionTabGroups', function (e, shown) {
      groups = shown || {}
      for (const tabId of Object.keys(tabBar.tabElementMap)) paint(tabId, tabBar.getTab(tabId))
    })
    // every tab drawn wears its group's colour
    const updateTab = tabBar.updateTab
    tabBar.updateTab = function (tabId, tabEl) {
      const result = updateTab.apply(this, arguments)
      paint(tabId, tabEl || tabBar.getTab(tabId))
      return result
    }

    for (const name of ['tab-added', 'tab-destroyed', 'tab-selected', 'tab-splice', 'task-selected']) {
      tasks.on(name, sendState)
    }
    const render = tabSelection.render
    tabSelection.render = function () {
      const result = render.apply(this, arguments)
      sendState()
      return result
    }
    sendState()
  }
}
