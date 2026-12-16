/*
A page's alert(), confirm() or prompt() (js/preload/pageQuestions.js), over that page only, as Search's
PaneQuestionCard (SplitView.swift): the page dims, out of reach until it's answered, under a card that names
the site that asks (the asking frame's own) and says what it said; the other pages, and in Split View the
other page of the pair, go on working.

A view of its own over the page, the page's size, while the page is on screen. It takes the keys only when
the page asking has them: typing meant for the other page of a split stays there, and a prompt's field gets
them when it's clicked. For its first half second it takes no click, so one already on its way can't land
on OK. Gone somewhere else, or closed, the page's question goes unanswered: Cancel.
*/
const miniPaneQuestions = {
  questions: new Map(), // page webContents id -> { key, contents, kind, message, value, host, event, view, ready, shown, asked }
  nextKey: 1,

  hostOf: function (url) {
    try {
      const u = new URL(url)
      return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : (u.protocol === 'file:' ? '' : u.host)
    } catch (e) {
      return ''
    }
  },

  ask: function (event, data) {
    const contents = event.sender
    // one at a time: the page is held up by the one it's waiting on
    const waiting = miniPaneQuestions.questions.get(contents.id)
    if (waiting) {
      miniPaneQuestions.answer(waiting, false)
    }
    let frameURL = ''
    try { frameURL = event.senderFrame ? event.senderFrame.url : contents.getURL() } catch (e) { frameURL = contents.getURL() }
    const q = {
      key: String(miniPaneQuestions.nextKey++),
      contents,
      kind: ['alert', 'confirm', 'prompt'].includes(data.kind) ? data.kind : 'alert',
      message: String(data.message || '').slice(0, 10000),
      value: String(data.value || '').slice(0, 2000),
      host: miniPaneQuestions.hostOf(frameURL),
      event,
      shown: false,
      asked: Date.now()
    }
    Object.assign(q, overlayView('paneQuestion'))
    miniPaneQuestions.questions.set(contents.id, q)

    // gone somewhere else, or closed: unanswered
    q.onLeave = function (e, url, isInPlace, isMainFrame) {
      if (isMainFrame && !isInPlace) miniPaneQuestions.answer(q, false)
    }
    q.onGone = function () { miniPaneQuestions.answer(q, false) }
    contents.on('did-start-navigation', q.onLeave)
    contents.once('destroyed', q.onGone)

    miniPaneQuestions.refreshAll()
  },

  // the answer the page gets: nothing for alert, true or false for confirm, the text or null for prompt
  answer: function (q, ok, text) {
    if (q.answered) return
    q.answered = true
    miniPaneQuestions.questions.delete(q.contents.id)
    try {
      q.event.returnValue = q.kind === 'confirm' ? !!ok : q.kind === 'prompt' ? (ok ? String(text == null ? '' : text) : null) : null
    } catch (e) {}
    if (!q.contents.isDestroyed()) {
      q.contents.removeListener('did-start-navigation', q.onLeave)
      q.contents.removeListener('destroyed', q.onGone)
    }
    windows.getAll().forEach(function (win) {
      try { win.getContentView().removeChildView(q.view) } catch (e) {}
    })
    try { q.view.webContents.close() } catch (e) {}
    // the page it was over has the keys back, if it's the one in front
    const win = miniPaneQuestions.windowOf(q.contents)
    if (win && !q.contents.isDestroyed() && windows.getState(win).selectedView === getTabIDFromWebContents(q.contents) && !windows.getState(win).uiRaised) {
      q.contents.focus()
    }
  },

  windowOf: function (contents) {
    if (contents.isDestroyed()) return null
    const id = getTabIDFromWebContents(contents)
    return windows.getAll().find(function (win) {
      const state = windows.getState(win)
      return state.selectedView === id || (state.paneViews || []).includes(id)
    }) || null
  },

  refreshAll: function () {
    windows.getAll().forEach(win => miniPaneQuestions.refresh(win))
    // a question from a page in no window now (another tab's, in the background) waits, out of sight
    miniPaneQuestions.questions.forEach(function (q) {
      if (!miniPaneQuestions.windowOf(q.contents) && q.shown) {
        q.shown = false
        windows.getAll().forEach(function (win) {
          try { win.getContentView().removeChildView(q.view) } catch (e) {}
        })
      }
    })
  },

  // each question over its page, while the page is on screen here and nothing is over the pages
  refresh: async function (win) {
    if (!win || win.isDestroyed()) return
    const state = windows.getState(win)
    for (const q of Array.from(miniPaneQuestions.questions.values())) {
      const id = q.contents.isDestroyed() ? null : getTabIDFromWebContents(q.contents)
      const page = id && getView(id)
      const onScreen = page && win.getContentView().children.includes(page) && !state.uiRaised
      if (!onScreen) {
        if (q.shown && miniPaneQuestions.windowOf(q.contents) === win) {
          q.shown = false
          try { win.getContentView().removeChildView(q.view) } catch (e) {}
        }
        continue
      }
      await q.ready
      if (q.answered || win.isDestroyed()) continue
      q.view.setBounds(page.getBounds())
      win.getContentView().addChildView(q.view)
      const front = state.selectedView === id
      if (!q.shown) {
        q.shown = true
        q.view.webContents.send('paneQuestionShow', {
          key: q.key,
          kind: q.kind,
          host: q.host,
          message: q.message,
          value: q.value,
          wait: Math.max(0, 500 - (Date.now() - q.asked)),
          dark: nativeTheme.shouldUseDarkColors,
          labels: { says: l('pageQuestionThisPage'), ok: l('pageQuestionOK'), cancel: l('dialogSkipButton') }
        })
      }
      // the keys, only when the page asking has them: given once, as it comes to be in front
      if (front && !q.hadFront && win.isFocused() && !q.view.webContents.isDestroyed()) {
        q.view.webContents.focus()
      }
      q.hadFront = front
    }
  }
}

ipc.on('page-question', function (e, data) {
  if (!data || typeof data !== 'object') {
    e.returnValue = null
    return
  }
  miniPaneQuestions.ask(e, data)
})

ipc.on('paneQuestionAnswer', function (e, data) {
  for (const q of miniPaneQuestions.questions.values()) {
    if (q.view.webContents === e.sender && data && data.key === q.key) {
      miniPaneQuestions.answer(q, !!data.ok, typeof data.text === 'string' ? data.text : '')
      return
    }
  }
})

// the dimmed page pressed: in Split View, it gets the keys (as a press in a page does)
ipc.on('paneQuestionFocusPage', function (e) {
  for (const q of miniPaneQuestions.questions.values()) {
    if (q.view.webContents !== e.sender || q.contents.isDestroyed()) continue
    const win = miniPaneQuestions.windowOf(q.contents)
    const id = getTabIDFromWebContents(q.contents)
    if (win && windows.getState(win).selectedView !== id && (windows.getState(win).paneViews || []).includes(id)) {
      windows.getState(win).selectedView = id
      getWindowWebContents(win)?.send('paneFocused', id)
    }
    return
  }
})
