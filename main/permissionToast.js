/*
The toast a site's request shows in (pages/permissionToast): a view of its own, exactly the toast's size,
centred over the bottom of the page that asked, above it. Only the toast is covered: the rest of the page
still takes clicks (a view over the whole page would block it), and the page can't reach the toast.
js/navbar/permissionPrompt.js says what to show and where the page is; the answer goes straight to
main/permissionManager.js (permissionDecision).
*/
const permissionToast = {
  view: null,
  win: null,
  ready: null,
  pageBounds: null,
  size: null,
  shown: false,
  create: function () {
    const { view, ready } = overlayView('permissionToast')
    permissionToast.ready = ready
    permissionToast.view = view
    return view
  },
  place: function () {
    const { view, pageBounds, size, shown } = permissionToast
    if (!view || !shown || !pageBounds || !size || !view.webContents || view.webContents.isDestroyed()) {
      return
    }
    const width = Math.min(size.width, pageBounds.width)
    const height = size.height
    view.setBounds({
      // shift: wider to the left only, as a button comes out (pages/permissionToast)
      x: Math.round(pageBounds.x + (pageBounds.width - width) / 2 + (Number(size.shift) || 0)),
      y: Math.round(pageBounds.y + pageBounds.height - height),
      width: Math.round(width),
      height: Math.round(height)
    })
  },
  show: async function (win, data) {
    // the window closed while it was being asked for
    if (!win || win.isDestroyed()) return
    let view = permissionToast.view
    if (!view || !view.webContents || view.webContents.isDestroyed()) {
      view = permissionToast.create()
      permissionToast.size = null
    }
    if (permissionToast.win && permissionToast.win !== win) {
      try { permissionToast.win.getContentView().removeChildView(view) } catch (e) {}
    }
    permissionToast.win = win
    permissionToast.pageBounds = data.page
    permissionToast.shown = true
    // on top of everything in the window (re-added, as pages added later go above it)
    win.getContentView().addChildView(view)
    if (!permissionToast.size) {
      view.setBounds({ x: 0, y: 0, width: 1, height: 1 })
    }
    permissionToast.place()
    await permissionToast.ready
    if (permissionToast.shown && !view.webContents.isDestroyed()) {
      view.webContents.send('permissionToastShow', data)
    }
  },
  hide: function () {
    permissionToast.shown = false
    if (permissionToast.view && permissionToast.win) {
      try { permissionToast.win.getContentView().removeChildView(permissionToast.view) } catch (e) {}
    }
  }
}

ipc.on('showPermissionToast', function (e, data) {
  const win = windows.windowFromContents(e.sender)?.win
  if (win) {
    permissionToast.show(win, data)
  }
})
ipc.on('placePermissionToast', function (e, pageBounds) {
  permissionToast.pageBounds = pageBounds
  permissionToast.place()
})
ipc.on('hidePermissionToast', function () {
  permissionToast.hide()
})
// a button pressed: a site's permission request (main/permissionManager.js), or a screen to share
// (main/screenShare.js)
ipc.on('permissionToastAnswer', function (e, { key, action }) {
  if (typeof key !== 'string') {
    return
  }
  if (key.startsWith('permission:')) {
    ipc.emit('permissionDecision', e, { permissionId: Number(key.slice('permission:'.length)), allow: action === 'allow' })
  } else if (key.startsWith('screen:')) {
    screenShare.answer(key, action)
  }
})

ipc.on('permissionToastSize', function (e, size) {
  permissionToast.size = size
  permissionToast.place()
})
