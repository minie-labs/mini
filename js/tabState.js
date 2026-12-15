const TaskList = require('tabState/task.js')
const TabList = require('tabState/tab.js')
const settings = require('util/settings/settings.js')

// Settings › Tabs › Advanced › New tabs: next to the current tab, or at the end of the line
TabList.newTabsAtEnd = () => settings.get('newTabPosition') === 'end'

function initialize () {
  window.tasks = new TaskList()
  window.tabs = undefined
}

module.exports = { initialize }
