/*
Mini's dialogs, in its design system rather than macOS's alert boxes: a card over the window
(pages/dialog), in a view of its own that covers the window while it's open, so nothing else in it takes
clicks until it's answered. One at a time per window; more wait their turn.

  miniDialog.show(win, { kind, image, title, detail, buttons, defaultId, cancelId, danger, fields, checkbox })
    -> Promise<{ response, values, checked }>, as dialog.showMessageBox's { response } (and what was typed
    in fields, by id; and checkbox: { label, checked }, whether it was ticked). In detail, **words** are bold.

kind: 'question' | 'info' | 'warning' | 'key' | 'app' | 'puzzle', an icon; image: a data: URL instead.
*/

/*
The views Mini lays over its windows (this dialog, tooltips, the swipe disc, Split View's controls and site
names, a page's questions, the permission toast) are each one of Mini's own pages in a see-through view of
its own: made here. It's never navigated anywhere else. ready settles once the page has loaded.
*/
function overlayView (page) {
  const view = new WebContentsView({
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false }
  })
  view.setBackgroundColor('#00000000')
  view.webContents.on('will-navigate', e => e.preventDefault())
  return { view, ready: view.webContents.loadURL('mini://app/pages/' + page + '/index.html').catch(() => {}) }
}

// one such view for each window, kept in views (win -> entry), made when first wanted and gone with the window
function windowOverlay (views, win, page, extra) {
  let entry = views.get(win)
  if (entry && entry.view.webContents && !entry.view.webContents.isDestroyed()) {
    return entry
  }
  entry = Object.assign(overlayView(page), extra)
  views.set(win, entry)
  win.once('closed', function () {
    views.delete(win)
    try { entry.view.webContents.close() } catch (e) {}
  })
  return entry
}

const miniDialog = {
  queues: new Map(), // win -> [{ options, resolve }]
  views: new Map(), // win -> { view, ready, current }
  nextId: 1,
  show: function (win, options) {
    if (!win || win.isDestroyed()) {
      win = windows.getCurrent() || (windows.getAll()[0])
    }
    return new Promise(function (resolve) {
      if (!win || win.isDestroyed()) {
        resolve({ response: typeof options.cancelId === 'number' ? options.cancelId : -1, values: {} })
        return
      }
      if (!miniDialog.queues.has(win)) miniDialog.queues.set(win, [])
      miniDialog.queues.get(win).push({ options, resolve })
      if (!miniDialog.views.get(win)?.current) {
        miniDialog.next(win)
      }
    })
  },
  viewFor: function (win) {
    let entry = miniDialog.views.get(win)
    if (entry && !entry.view.webContents.isDestroyed()) {
      return entry
    }
    entry = Object.assign(overlayView('dialog'), { current: null })
    const view = entry.view
    miniDialog.views.set(win, entry)
    const fit = function () {
      if (!win.isDestroyed()) {
        const b = win.getContentBounds()
        view.setBounds({ x: 0, y: 0, width: b.width, height: b.height })
      }
    }
    entry.fit = fit
    win.on('resize', fit)
    win.once('closed', function () {
      const queue = miniDialog.queues.get(win) || []
      if (entry.current) queue.unshift(entry.current)
      queue.forEach(q => q.resolve({ response: typeof q.options.cancelId === 'number' ? q.options.cancelId : -1, values: {} }))
      miniDialog.queues.delete(win)
      miniDialog.views.delete(win)
      try { view.webContents.close() } catch (e) {}
    })
    return entry
  },
  next: async function (win) {
    const queue = miniDialog.queues.get(win) || []
    const item = queue.shift()
    const entry = miniDialog.viewFor(win)
    if (!item) {
      entry.current = null
      try { win.getContentView().removeChildView(entry.view) } catch (e) {}
      return
    }
    item.id = miniDialog.nextId++
    entry.current = item
    // above everything in the window, the pages included
    win.getContentView().addChildView(entry.view)
    entry.fit()
    await entry.ready
    if (entry.view.webContents.isDestroyed()) return
    const o = item.options
    entry.view.webContents.send('miniDialogShow', {
      id: item.id,
      dark: nativeTheme.shouldUseDarkColors,
      kind: o.kind || o.type || 'info',
      image: o.image || null,
      title: o.title || o.message || '',
      detail: o.detail || '',
      buttons: o.buttons && o.buttons.length ? o.buttons : [l('dialogConfirmButton')],
      defaultId: typeof o.defaultId === 'number' ? o.defaultId : 0,
      cancelId: typeof o.cancelId === 'number' ? o.cancelId : undefined,
      danger: !!o.danger,
      quietId: typeof o.quietId === 'number' ? o.quietId : undefined,
      layout: o.layout === 'notice' ? 'notice' : undefined,
      fields: o.fields || [],
      checkbox: o.checkbox && o.checkbox.label ? { label: String(o.checkbox.label), checked: !!o.checkbox.checked } : null
    })
    entry.view.webContents.focus()
  }
}

ipc.on('miniDialogAnswer', function (e, { id, response, values, checked }) {
  for (const [win, entry] of miniDialog.views) {
    if (entry.view.webContents === e.sender && entry.current && entry.current.id === id) {
      const item = entry.current
      entry.current = null
      item.resolve({ response, values: values || {}, checked: !!checked })
      miniDialog.next(win)
      return
    }
  }
})

/*
The prompts asking for something to type (a site's sign-in, the password manager's master password, a
bookmark folder's name...): options { text, values: [{ id, type,
placeholder }], ok, cancel }; the answer is { id: value, ... }, or '' when cancelled.
*/
function createPrompt (options, callback) {
  const win = options.parent || windows.getCurrent()
  miniDialog.show(win, {
    kind: (options.values || []).some(v => v.type === 'password') ? 'key' : 'question',
    title: options.text || '',
    fields: options.values || [],
    buttons: [options.cancel || l('dialogSkipButton'), options.ok || l('dialogConfirmButton')],
    defaultId: 1,
    cancelId: 0
  }).then(function (result) {
    callback(result.response === 1 ? result.values : '')
  })
}

ipc.on('prompt', function (event, data) {
  createPrompt(Object.assign({}, data, { parent: windows.windowFromContents(event.sender)?.win }), function (result) {
    event.returnValue = result
  })
})

// the browser UI asking (js/browserUI.js: closing a task with pages open): only a window's own UI
ipc.handle('miniDialog', function (e, options) {
  const win = windows.windowFromContents(e.sender)?.win
  if (!win || !options || typeof options !== 'object') {
    throw new Error('not allowed')
  }
  return miniDialog.show(win, {
    kind: options.kind,
    title: String(options.title || ''),
    detail: String(options.detail || ''),
    buttons: Array.isArray(options.buttons) ? options.buttons.map(String) : undefined,
    defaultId: options.defaultId,
    cancelId: options.cancelId,
    danger: !!options.danger
  })
})
