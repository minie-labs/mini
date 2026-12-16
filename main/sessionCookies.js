/*
A site's session cookies (ones with no end date), kept from one run of Mini to the next while it reopens your tabs,
as Chrome keeps them when it continues where you left off. Sites keep small choices in them: YouTube's larger
player (its "wide" cookie) went back to the small one each time Mini opened again.

On quitting, each session cookie of the pages' sessions (the main one and each task's, never a private task's: those
aren't kept on disk) is saved with an end date a while off, and written down; on opening, each one written down is
made a session cookie again. Not when Mini opens a new task and drops the old tabs (Settings › Startup), nor for a
quit that never finishes (a crash): then they're gone, as before.
*/
const sessionCookies = {
  file: path.join(userDataPath, 'sessionCookies.json'),
  keepFor: 30 * 24 * 60 * 60, // seconds: a Mini not opened in a month starts without them
  sessions: new Set(), // the pages' sessions kept on disk
  saved: false,

  url: function (cookie) {
    return (cookie.secure ? 'https://' : 'http://') + cookie.domain.replace(/^\./, '') + (cookie.path || '/')
  },
  details: function (cookie, expirationDate) {
    const details = {
      url: sessionCookies.url(cookie),
      name: cookie.name,
      value: cookie.value,
      path: cookie.path,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: cookie.sameSite
    }
    // a host-only cookie stays one: no domain given
    if (!cookie.hostOnly) details.domain = cookie.domain
    if (expirationDate) details.expirationDate = expirationDate
    return details
  },
  partitionOf: function (ses) {
    const match = /[\\/]Partitions[\\/]([^\\/]+)$/.exec(ses.getStoragePath() || '')
    return match ? 'persist:' + match[1] : null
  },

  // quitting: each session cookie given an end date, and written down
  save: async function () {
    if (settings.get('startupTabOption') === 3) return
    const until = Math.floor(Date.now() / 1000) + sessionCookies.keepFor
    const kept = []
    for (const ses of sessionCookies.sessions) {
      const partition = sessionCookies.partitionOf(ses)
      if (!partition) continue
      const all = await ses.cookies.get({}).catch(() => [])
      for (const cookie of all) {
        if (!cookie.session) continue
        try {
          await ses.cookies.set(sessionCookies.details(cookie, until))
          kept.push({ partition, url: sessionCookies.url(cookie), name: cookie.name, domain: cookie.domain, path: cookie.path })
        } catch (e) {}
      }
      await ses.cookies.flushStore().catch(() => {})
    }
    try {
      if (kept.length) fs.writeFileSync(sessionCookies.file, JSON.stringify(kept))
    } catch (e) {
      console.warn('session cookies not kept', e)
    }
  },

  // opening: each one written down a session cookie again
  restore: async function () {
    let kept
    try {
      kept = JSON.parse(fs.readFileSync(sessionCookies.file, 'utf8'))
    } catch (e) {
      return
    }
    try { fs.unlinkSync(sessionCookies.file) } catch (e) {}
    if (!Array.isArray(kept)) return
    const touched = new Set()
    for (const entry of kept) {
      if (!entry || typeof entry.partition !== 'string' || !/^persist:/.test(entry.partition)) continue
      const ses = session.fromPartition(entry.partition)
      const found = await ses.cookies.get({ url: entry.url, name: entry.name }).catch(() => [])
      const cookie = found.find(c => c.domain === entry.domain && c.path === entry.path)
      if (!cookie || cookie.session) continue
      await ses.cookies.set(sessionCookies.details(cookie)).catch(() => {})
      touched.add(ses)
    }
    for (const ses of touched) await ses.cookies.flushStore().catch(() => {})
  }
}

app.on('session-created', function (ses) {
  // a private task's session is kept in memory only: nothing of it to keep
  if (ses.isPersistent()) sessionCookies.sessions.add(ses)
})

app.whenReady().then(() => sessionCookies.restore())

// the quit waits for the cookies (a second at most), then carries on
app.on('before-quit', function (e) {
  if (sessionCookies.saved) return
  sessionCookies.saved = true
  e.preventDefault()
  Promise.race([sessionCookies.save(), new Promise(resolve => setTimeout(resolve, 1000))])
    .catch(() => {})
    .then(() => app.quit())
})
