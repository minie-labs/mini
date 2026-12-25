window.addEventListener('message', function (e) {
  if (!e.origin.startsWith('mini://')) {
    return
  }

  if (e.data && e.data.message && e.data.message === 'getSettingsData') {
    ipc.send('getSettingsData')
  }

  if (e.data && e.data.message && e.data.message === 'resetSettings') {
    ipc.send('resetSettings')
  }

  if (e.data && e.data.message && e.data.message === 'setSetting') {
    ipc.send('setSetting', { key: e.data.key, value: e.data.value })
  }
})

ipc.on('receiveSettingsData', function (e, data) {
  if (window.location.toString().startsWith('mini://')) { // probably redundant, but might as well check
    window.postMessage({ message: 'receiveSettingsData', settings: data }, window.location.toString())
  }
})

/*
Settings > Extensions (pages/settings/extensionsSettings.js): its requests go to the main process
(main/extensions.js), which answers only Mini's own Settings page; the answer, and any change to the
extensions after, come back as messages.
*/
if (window.location.toString().startsWith('mini://app/pages/settings/')) {
  window.addEventListener('message', function (e) {
    if (!e.origin.startsWith('mini://') || !e.data || e.data.message !== 'extensionsRequest') {
      return
    }
    const { requestId, op, arg } = e.data
    ipc.invoke('miniExtensions', op, arg).then(function (result) {
      window.postMessage({ message: 'extensionsResult', requestId, result }, window.location.toString())
    }, function (error) {
      window.postMessage({ message: 'extensionsResult', requestId, error: String(error && error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }, window.location.toString())
    })
  })
  ipc.on('extensionsChanged', function (e, list) {
    window.postMessage({ message: 'extensionsChanged', list }, window.location.toString())
  })
}

/*
Settings › About › Updates (pages/settings/aboutSettings.js): its requests go to the updater (main/miniUpdater.js),
which answers Mini's own pages only; how the update stands comes back as it changes.
*/
if (window.location.toString().startsWith('mini://app/pages/settings/')) {
  window.addEventListener('message', function (e) {
    if (!e.origin.startsWith('mini://') || !e.data || e.data.message !== 'updateRequest') {
      return
    }
    ipc.invoke('miniUpdate', e.data.op).then(function (state) {
      if (state && typeof state === 'object') {
        window.postMessage({ message: 'updateState', state }, window.location.toString())
      }
    }, function () {})
  })
  ipc.on('updateState', function (e, state) {
    window.postMessage({ message: 'updateState', state }, window.location.toString())
  })
}

/*
Settings › Privacy › Site Permissions, Clear and Site Data (pages/settings/siteDataSettings.js): its requests go to
main/siteData.js, which answers Mini's own Settings page only.
*/
if (window.location.toString().startsWith('mini://app/pages/settings/')) {
  window.addEventListener('message', function (e) {
    if (!e.origin.startsWith('mini://') || !e.data || e.data.message !== 'siteDataRequest') {
      return
    }
    const { requestId, op, arg } = e.data
    ipc.invoke('miniSiteData', op, arg).then(function (result) {
      window.postMessage({ message: 'siteDataResult', requestId, result }, window.location.toString())
    }, function (error) {
      window.postMessage({ message: 'siteDataResult', requestId, error: String(error && error.message || error) }, window.location.toString())
    })
  })
}
