/*
The tab in hand, while it's dragged where the window can't draw it (js/navbar/tabBar.js): over the pages, which
lie above Mini's own page, or out of the window altogether, to another of Mini's windows or to a window of its
own. A small see-through window of its own that never takes the pointer or the keys, drawn as the tab is (its
letter and title), under the pointer where the tab was taken hold of, until it's let go.
*/
const miniTabGhost = {
  win: null,
  timer: null,
  grab: { x: 0, y: 0 },

  escape: function (text) {
    return String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  },

  page: function (data) {
    const dark = nativeTheme.shouldUseDarkColors
    const title = miniTabGhost.escape(data.title || '')
    const letter = miniTabGhost.escape((String(data.title || '').trim()[0] || '·').toUpperCase())
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
      'html,body{margin:0;background:transparent;overflow:hidden;-webkit-user-select:none;font:13px -apple-system,BlinkMacSystemFont,sans-serif}' +
      '.tab{box-sizing:border-box;margin:6px;height:' + (data.height || 28) + 'px;display:flex;align-items:center;gap:8px;padding:0 10px;border-radius:8px;' +
      'background:' + (dark ? 'rgba(58,58,60,.94)' : 'rgba(255,255,255,.96)') + ';color:' + (dark ? '#f2f2f2' : '#1d1d1f') + ';' +
      'box-shadow:0 4px 14px rgba(0,0,0,' + (dark ? '.45' : '.18') + '),0 0 0 .5px rgba(' + (dark ? '255,255,255,.14' : '0,0,0,.12') + ')}' +
      '.mark{flex:none;width:16px;height:16px;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:600;' +
      'background:' + (dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.08)') + '}' +
      '.title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '</style></head><body><div class="tab"><span class="mark">' + letter + '</span><span class="title">' + title + '</span></div></body></html>'
  },

  follow: function () {
    if (!miniTabGhost.win || miniTabGhost.win.isDestroyed()) return
    const p = electron.screen.getCursorScreenPoint()
    // the box's margin (6) kept round the tab, for its shadow
    miniTabGhost.win.setPosition(Math.round(p.x - miniTabGhost.grab.x - 6), Math.round(p.y - miniTabGhost.grab.y - 6))
  },

  show: function (data) {
    const width = Math.max(120, Math.min(Math.round(data.width || 200), 280)) + 12
    const height = Math.round(data.height || 28) + 12
    miniTabGhost.grab = { x: Math.min(data.grabX || 0, width - 12), y: Math.min(data.grabY || 0, height - 12) }
    if (!miniTabGhost.win || miniTabGhost.win.isDestroyed()) {
      miniTabGhost.win = new BrowserWindow({
        width: width,
        height: height,
        show: false,
        frame: false,
        transparent: true,
        hasShadow: false,
        resizable: false,
        movable: false,
        focusable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        webPreferences: { sandbox: true, contextIsolation: true, javascript: false }
      })
      miniTabGhost.win.setIgnoreMouseEvents(true)
      miniTabGhost.win.setAlwaysOnTop(true, 'pop-up-menu')
    } else {
      miniTabGhost.win.setSize(width, height)
    }
    const win = miniTabGhost.win
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(miniTabGhost.page(data))).then(function () {
      if (win.isDestroyed() || !miniTabGhost.timer) return
      miniTabGhost.follow()
      win.showInactive()
    }).catch(() => {})
    clearInterval(miniTabGhost.timer)
    miniTabGhost.timer = setInterval(miniTabGhost.follow, 16)
    miniTabGhost.follow()
  },

  hide: function () {
    clearInterval(miniTabGhost.timer)
    miniTabGhost.timer = null
    // closed, not kept hidden: a window left over would keep Mini open on Windows and Linux once its own are closed
    if (miniTabGhost.win && !miniTabGhost.win.isDestroyed()) {
      miniTabGhost.win.destroy()
    }
    miniTabGhost.win = null
  }
}

ipc.on('tabGhostShow', function (e, data) {
  miniTabGhost.show(data || {})
})

ipc.on('tabGhostHide', function () {
  miniTabGhost.hide()
})
