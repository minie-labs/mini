/*
Making a task, as Search makes a new space: in the tabs' own place (newTaskInline.js), sliding in where
the tabs were. With the tabs folded away they come out first, and stay out while it's being named.
Made, it opens with the address field on its new tab.
Asked for by mod+N, the menu bar's New Task, and New Task… in the task menu (js/sidebar.js).

Tasks are otherwise reached from the task menu, from the task's icon at the foot of the column (or the
start of the row across the top); shift+mod+E and the menu bar's View Tasks open it too.
*/

const { ipcRenderer } = require('electron')
const browserUI = require('browserUI.js')
const keybindings = require('keybindings.js')
const modalMode = require('modalMode.js')
const tabEditor = require('navbar/tabEditor.js')
const taskIcons = require('util/taskIcons.js')
const newTaskInline = require('tasks/newTaskInline.js')

async function startNewTask () {
  // not over a dialog, and not twice
  if (modalMode.enabled() || newTaskInline.isOpen()) {
    return
  }
  // in a private window, a private task (File > New Task and the task menu's are greyed out there)
  if (browserUI.inPrivateWindow()) {
    startPrivateTask()
    return
  }
  tabEditor.hide()
  // folded away: the tabs come out first, to make it in
  const sidebar = require('sidebar.js')
  if (sidebar.folded && !sidebar.peeking) {
    await sidebar.startPeek()
  }
  newTaskInline.open(taskIcons.freeIcon(tasks), function (name, icon, signedOut) {
    browserUI.addTask({ name: name || null, icon: icon, signedOut: signedOut === true })
    tabEditor.show(tabs.getSelected())
  })
}

// a private task, named first as any task is, in the tabs' place: its own icon, no Signed in / Signed out
async function startPrivateTask () {
  if (modalMode.enabled() || newTaskInline.isOpen()) {
    return
  }
  tabEditor.hide()
  const sidebar = require('sidebar.js')
  if (sidebar.folded && !sidebar.peeking) {
    await sidebar.startPeek()
  }
  newTaskInline.open('private', function (name) {
    browserUI.addTask({ private: true, name: name || null })
    tabEditor.show(tabs.getSelected())
  }, { private: true })
}

function initialize () {
  keybindings.defineShortcut('addTask', startNewTask)
  ipcRenderer.on('addTask', startNewTask) // the menu bar's New Task, and the task menu's
  // New Private Task (the menu bar's, the task menu's): named first, then in this window, in front
  ipcRenderer.on('addPrivateTask', startPrivateTask)

  // shift+mod+E: the task menu
  keybindings.defineShortcut('toggleTasks', function () {
    require('sidebar.js').showTaskMenu()
  })
}

module.exports = { initialize, startNewTask }
