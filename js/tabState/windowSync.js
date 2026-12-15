const browserUI = require('browserUI.js')

const windowSync = {

  pendingEvents: [],
  syncTimeout: null,
  sendEvents: function () {
    ipc.send('tab-state-change', windowSync.pendingEvents)
    windowSync.pendingEvents = []
    windowSync.syncTimeout = null
  },
  initialize: function () {
    tasks.on('*', function (...data) {
      if (data[0] === 'state-sync-change') {
        return
      }
      windowSync.pendingEvents.push(data)
      if (!windowSync.syncTimeout) {
        windowSync.syncTimeout = setTimeout(windowSync.sendEvents, 0)
      }
    })

    ipc.on('tab-state-change-receive', function (e, data) {
      const {sourceWindowId, events} = data
      events.forEach(function (event) {
        const priorSelectedTask = tasks.getSelected().id

        // close window if its task is destroyed
        if (
          (event[0] === 'task-destroyed' && event[1] === priorSelectedTask)
          || (event[0] === 'tab-destroyed' && event[2] === priorSelectedTask && tasks.getSelected().tabs.count() === 1)
        ) {
          ipc.invoke('close')
          ipc.removeAllListeners('tab-state-change-receive')
          return
        }

        switch (event[0]) {
          case 'task-added':
            // a window that copied the tasks just as this one was made (a new window) has it already
            if (!tasks.get(event[1])) {
              tasks.add(event[2], event[3], false)
            }
            break
          case 'task-selected':
            tasks.setSelected(event[1], false, sourceWindowId)
            break
          case 'task-destroyed':
            tasks.destroy(event[1], false)
            break
          case 'tab-added':
            // the same: a tab already there isn't added twice; nor to a task that's gone
            if (tasks.get(event[4]) && !tasks.get(event[4]).tabs.has(event[1])) {
              tasks.get(event[4]).tabs.add(event[2], event[3], false)
            }
            break
          case 'tab-updated':
            var obj = {}
            obj[event[2]] = event[3]
            if (tasks.get(event[4])) tasks.get(event[4]).tabs.update(event[1], obj, false)
            break
          case 'task-updated':
            var obj = {}
            obj[event[2]] = event[3]
            tasks.update(event[1], obj, false)
            break
          case 'tab-selected':
            if (tasks.get(event[2])) tasks.get(event[2]).tabs.setSelected(event[1], false)
            break
          case 'tab-destroyed':
            if (tasks.get(event[2])) tasks.get(event[2]).tabs.destroy(event[1], false)
            break
          case 'tab-splice':
            if (tasks.get(event[1])) tasks.get(event[1]).tabs.spliceNoEmit(...event.slice(2))
            break
          case 'state-sync-change':
            break
          default:
            console.warn(arguments)
            throw new Error('unimplemented event')
        }

        // UI updates

        if (event[0] === 'task-selected' && event[1] === priorSelectedTask) {
          // our task is being taken by another window
          // switch to an empty task not open in any window, if possible
          var spare = tasks.spareTask()
          if (spare) {
            browserUI.switchToTask(spare.id)
          } else {
            browserUI.addTask()
          }
        }
        //if a tab was added or removed from our task, force a rerender (a tab added: one another window gave
        // this one, js/navbar/tabContextMenu.js moveToWindow)
        if (
          (event[0] === 'tab-splice' &&  event[1] === priorSelectedTask)
          || (event[0] === 'tab-destroyed' && event[2] === priorSelectedTask)
          || (event[0] === 'tab-added' && event[4] === priorSelectedTask)
         ) {
              browserUI.switchToTask(tasks.getSelected().id)
              browserUI.switchToTab(tabs.getSelected())
        }
      })

      tasks.emit('state-sync-change')
    })
  }
}
module.exports = windowSync
