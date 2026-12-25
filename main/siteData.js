/*
What sites keep on this computer, each site's on its own, as Brave's All sites (brave://settings/content/all)
and Chrome's On-device site data: Settings › Privacy › Site data (pages/settings/siteDataSettings.js) and the
site menu's Site Data (js/navbar/siteMenu.js).

  - which sites keep something: their cookies (session.cookies), and the storage Chromium keeps for them
    (IndexedDB, Cache Storage, service workers, file systems...), whose list is its quota database,
    WebStorage/QuotaManager. Chromium holds that file locked while it runs, so a copy of it is read.
  - how much: Chromium's own count for each origin (Storage.getUsageAndQuota, through a hidden page of the
    sites' session), and each one's local storage, which that count leaves out (localStorageSizes).
  - deleting a site's: its cookies one by one, its storage (clearStorageData, each origin), and its pages'
    saved copies in the cache.

Sites are grouped as a person would name them: accounts.google.com and docs.google.com under google.com.
The sites' session is persist:webcontent; a signed-out task's own session isn't listed.
*/

const siteData = {
  partition: 'persist:webcontent',
  session: function () {
    return session.fromPartition(siteData.partition)
  },

  siteOf: function (host) {
    host = (host || '').toLowerCase().replace(/^\./, '').replace(/^www\./, '')
    // an address (127.0.0.1, [::1]) or a name on its own (localhost): itself
    if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.')) return host
    return miniPasskeys.siteOf(host)
  },

  // Chromium's times (microseconds since 1601) as JavaScript's
  fromChromiumTime: t => Number(t) > 0 ? Math.round(Number(BigInt(t) / 1000n) - 11644473600000) : 0,

  // rows from one of Chromium's SQLite files, which it holds locked while it runs: read from a copy
  readCopy: async function (file, query) {
    const copy = path.join(app.getPath('temp'), 'mini-sitedata-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2))
    try {
      await fs.promises.copyFile(file, copy)
      const { DatabaseSync } = require('node:sqlite')
      const db = new DatabaseSync(copy, { readOnly: true })
      try {
        // Chromium's times (microseconds since 1601) are past what a number holds exactly: read as BigInt
        const statement = db.prepare(query)
        statement.setReadBigInts(true)
        return statement.all()
      } finally {
        db.close()
      }
    } catch (e) {
      // not there yet, or not readable
      return []
    } finally {
      fs.promises.unlink(copy).catch(() => {})
    }
  },

  // the origins Chromium keeps storage for, from its quota database, and when each was last used: { origin: ms }
  storedOrigins: async function () {
    const rows = await siteData.readCopy(path.join(siteData.session().getStoragePath() || '', 'WebStorage', 'QuotaManager'),
      'SELECT storage_key, last_accessed, last_modified FROM buckets')
    const origins = {}
    rows.forEach(function (row) {
      // a storage key is the origin, then (for a frame inside another site) ^ and that site's details
      const origin = String(row.storage_key || '').split('^')[0].replace(/\/$/, '')
      if (!/^https?:\/\//.test(origin)) return
      const used = Math.max(siteData.fromChromiumTime(row.last_accessed || 0), siteData.fromChromiumTime(row.last_modified || 0))
      origins[origin] = Math.max(origins[origin] || 0, used)
    })
    return origins
  },

  // when each cookie domain's cookies were last used (sent, or set), from the cookie database: { domain: ms }
  cookiesUsed: async function () {
    const rows = await siteData.readCopy(path.join(siteData.session().getStoragePath() || '', 'Cookies'),
      // last sent, or (never sent yet) last set
      'SELECT host_key, MAX(MAX(last_access_utc, last_update_utc, creation_utc)) AS used FROM cookies GROUP BY host_key')
    const used = {}
    rows.forEach(row => { used[String(row.host_key || '').replace(/^\./, '')] = siteData.fromChromiumTime(row.used || 0) })
    return used
  },

  /*
  Each site's local storage, and its size: Chromium keeps it in a LevelDB (Local Storage/leveldb), each origin's
  entry META:<origin> holding when it last changed and how big it is (a protobuf: 08 <time> 10 <size>). Read as
  the files are, newest last; an origin whose latest entry holds no size was cleared. Not in Chromium's quota
  count, so asked of no one else: { origin: { bytes, used } }.
  */
  localStorageSizes: async function () {
    const dir = path.join(siteData.session().getStoragePath() || '', 'Local Storage', 'leveldb')
    const sizes = {}
    let names = []
    try {
      names = (await fs.promises.readdir(dir)).filter(n => /^\d+\.(log|ldb)$/.test(n))
    } catch (e) {
      return sizes
    }
    // tables (older) before the log (newer), each in the order written
    names.sort((a, b) => (a.endsWith('.log') - b.endsWith('.log')) || (parseInt(a) - parseInt(b)))
    const varint = function (b, i) {
      let value = 0
      let scale = 1
      for (let n = 0; n < 10 && i < b.length; n++, i++) {
        value += (b[i] & 0x7f) * scale
        scale *= 128
        if (!(b[i] & 0x80)) return { value, next: i + 1 }
      }
      return null
    }
    for (const name of names) {
      let b
      try {
        b = await fs.promises.readFile(path.join(dir, name))
      } catch (e) {
        continue
      }
      const text = b.toString('latin1')
      const meta = /META:(https?:\/\/[\x21-\x7e]+?)(?=[\x00-\x20\x7f-\xff])/g
      let m
      while ((m = meta.exec(text))) {
        const origin = m[1]
        let size = null
        let changed = 0
        // the value comes within a few bytes of the key (its length; in a table, the key's own 8 bytes first)
        for (let i = m.index + m[0].length; i < m.index + m[0].length + 14 && i < b.length - 2; i++) {
          if (b[i] !== 0x08) continue
          const time = varint(b, i + 1)
          if (!time || time.next - i - 1 < 7 || b[time.next] !== 0x10) continue
          const bytes = varint(b, time.next + 1)
          if (bytes) {
            size = bytes.value
            changed = siteData.fromChromiumTime(time.value)
          }
          break
        }
        if (size === null) delete sizes[origin]
        else sizes[origin] = { bytes: size, used: changed }
      }
    }
    return sizes
  },

  /*
  A hidden page of the sites' session, its debugger asking Chromium how much each origin keeps; made when
  first wanted, gone a minute after its last question.
  */
  counter: null,
  counterTimer: null,
  usageOf: async function (origins) {
    if (!origins.length) return {}
    if (!siteData.counter || siteData.counter.isDestroyed()) {
      const win = new BrowserWindow({ show: false, width: 100, height: 100, webPreferences: { partition: siteData.partition, sandbox: true, javascript: false } })
      await win.loadURL('about:blank').catch(() => {})
      win.webContents.debugger.attach('1.3')
      siteData.counter = win
    }
    clearTimeout(siteData.counterTimer)
    siteData.counterTimer = setTimeout(function () {
      if (siteData.counter && !siteData.counter.isDestroyed()) siteData.counter.destroy()
      siteData.counter = null
    }, 60 * 1000)
    const debug = siteData.counter.webContents.debugger
    const usage = {}
    await Promise.all(origins.map(function (origin) {
      return debug.sendCommand('Storage.getUsageAndQuota', { origin }).then(function (r) {
        usage[origin] = r.usage || 0
      }, function () {
        usage[origin] = 0
      })
    }))
    return usage
  },

  /*
  Every site keeping something, or only the one given (site: google.com, for the site menu):
  [{ site, bytes, cookies, used, hosts: [{ host, bytes, cookies, used }] }], the latest used first (used: when,
  in ms; 0 if not known).
  */
  list: async function (onlySite) {
    const ses = siteData.session()
    const sites = new Map()
    const entry = function (host) {
      host = host.toLowerCase().replace(/^\./, '')
      const site = siteData.siteOf(host)
      if (!site || (onlySite && site !== onlySite)) return null
      if (!sites.has(site)) sites.set(site, { site, bytes: 0, cookies: 0, used: 0, hosts: new Map() })
      const s = sites.get(site)
      if (!s.hosts.has(host)) s.hosts.set(host, { host, bytes: 0, cookies: 0, used: 0, origins: new Set() })
      return { s, h: s.hosts.get(host) }
    }
    const used = function (e, when) {
      if (!when) return
      e.h.used = Math.max(e.h.used, when)
      e.s.used = Math.max(e.s.used, when)
    }
    const cookies = await ses.cookies.get(onlySite ? { domain: onlySite } : {}).catch(() => [])
    // Chromium writes its cookies to disk only now and then: written now, so each one's last use is known
    await ses.cookies.flushStore().catch(() => {})
    const cookiesUsed = await siteData.cookiesUsed()
    cookies.forEach(function (cookie) {
      const e = entry(cookie.domain || '')
      if (!e) return
      e.s.cookies++
      e.h.cookies++
      used(e, cookiesUsed[(cookie.domain || '').replace(/^\./, '')])
    })
    const stored = await siteData.storedOrigins()
    const origins = Object.keys(stored).filter(function (origin) {
      try {
        return entry(new URL(origin).hostname) !== null
      } catch (e) {
        return false
      }
    })
    const usage = await siteData.usageOf(origins)
    // and what each keeps in local storage, which Chromium's count leaves out
    const local = await siteData.localStorageSizes()
    Object.keys(local).forEach(function (origin) {
      try {
        if (entry(new URL(origin).hostname) === null) return
      } catch (e) {
        return
      }
      if (!origins.includes(origin)) origins.push(origin)
      usage[origin] = (usage[origin] || 0) + local[origin].bytes
      stored[origin] = Math.max(stored[origin] || 0, local[origin].used)
    })
    origins.forEach(function (origin) {
      const e = entry(new URL(origin).hostname)
      e.h.origins.add(origin)
      e.h.bytes += usage[origin] || 0
      e.s.bytes += usage[origin] || 0
      used(e, stored[origin])
    })
    return Array.from(sites.values())
      .map(s => ({
        site: s.site,
        bytes: s.bytes,
        cookies: s.cookies,
        used: s.used,
        hosts: Array.from(s.hosts.values())
          .filter(h => h.bytes || h.cookies || h.origins.size)
          .map(h => ({ host: h.host, bytes: h.bytes, cookies: h.cookies, used: h.used }))
          .sort((a, b) => b.bytes - a.bytes || b.cookies - a.cookies || a.host.localeCompare(b.host))
      }))
      .filter(s => s.hosts.length)
      // the latest used first (Settings sorts it its own way too)
      .sort((a, b) => b.used - a.used || b.bytes - a.bytes || a.site.localeCompare(b.site))
  },

  // the host's own, or (a site: google.com) the site's and every host's under it
  remove: async function (name) {
    name = String(name || '').toLowerCase().replace(/^\./, '')
    if (!name) return
    const ses = siteData.session()
    const isSite = siteData.siteOf(name) === name
    const covers = host => {
      host = host.toLowerCase().replace(/^\./, '')
      return isSite ? siteData.siteOf(host) === name : (host === name || host === 'www.' + name)
    }
    const cookies = (await ses.cookies.get({ domain: siteData.siteOf(name) }).catch(() => [])).filter(c => covers(c.domain || ''))
    await Promise.all(cookies.map(function (c) {
      const url = (c.secure ? 'https://' : 'http://') + (c.domain || '').replace(/^\./, '') + (c.path || '/')
      return ses.cookies.remove(url, c.name).catch(() => {})
    }))
    const origins = new Set(Object.keys(await siteData.storedOrigins()).concat(Object.keys(await siteData.localStorageSizes())).filter(o => covers(new URL(o).hostname)))
    // the origins a host is reached at, whether Chromium counted storage for them or not (local storage)
    const hosts = new Set(cookies.map(c => (c.domain || '').replace(/^\./, '')).concat([name]))
    hosts.forEach(h => { origins.add('https://' + h); origins.add('http://' + h) })
    const storages = ['filesystem', 'indexdb', 'localstorage', 'shadercache', 'websql', 'serviceworkers', 'cachestorage']
    await Promise.all(Array.from(origins).map(origin => ses.clearStorageData({ origin, storages }).catch(() => {})))
    await ses.clearData({ dataTypes: ['cache'], origins: Array.from(origins) }).catch(() => {})
  },

  // every site's: signed out of all of them, and what they kept
  removeAll: async function () {
    const ses = siteData.session()
    await ses.clearStorageData().catch(() => {})
    await ses.clearCache().catch(() => {})
  },

  // Settings › Privacy › Clear: the cookies alone (signed out of every site), or the cache alone
  signOutEverywhere: function () {
    return siteData.session().clearStorageData({ storages: ['cookies'] })
  },
  clearCache: function () {
    return siteData.session().clearCache()
  },

  size: function (bytes) {
    if (bytes < 1000) return bytes + ' B'
    if (bytes < 1000 * 1000) return Math.round(bytes / 1000) + ' KB'
    if (bytes < 1000 * 1000 * 1000) return (bytes / 1000 / 1000).toFixed(1) + ' MB'
    return (bytes / 1000 / 1000 / 1000).toFixed(1) + ' GB'
  },

  // asked before anything goes, in Mini's own dialog
  confirm: async function (win, title, detail, button) {
    const answer = await miniDialog.show(win, {
      kind: 'warning',
      title,
      detail,
      buttons: [button, l('dialogSkipButton')],
      defaultId: 0,
      cancelId: 1,
      danger: true
    })
    return answer.response === 0
  }
}

// from Mini's own Settings page only
ipc.handle('miniSiteData', async function (e, op, arg) {
  let url = ''
  try { url = e.sender.getURL() } catch (err) {}
  if (!url.startsWith('mini://app/pages/settings/')) throw new Error('not allowed')
  const win = miniPasskeys.windowOf(e.sender)
  switch (op) {
    case 'list':
      return siteData.list()
    case 'remove':
      if (!(await siteData.confirm(win, l('siteDataDeleteTitle').replace('%s', arg), l('siteDataDeleteDetail'), l('siteDataDeleteButton')))) return false
      await siteData.remove(arg)
      return true
    case 'removeAll':
      if (!(await siteData.confirm(win, l('siteDataDeleteAllTitle'), l('siteDataDeleteAllDetail'), l('siteDataDeleteButton')))) return false
      await siteData.removeAll()
      return true
    case 'signOut':
      if (!(await siteData.confirm(win, l('siteDataSignOutTitle'), l('siteDataSignOutDetail'), l('siteDataSignOutButton')))) return false
      await siteData.signOutEverywhere()
      return true
    case 'clearCache':
      await siteData.clearCache()
      return true
  }
  throw new Error('unknown')
})

// the site menu's Site Data (js/navbar/siteMenu.js): the page's own site, from the window's browser UI
ipc.handle('miniSiteDataFor', async function (e, op, name) {
  if (!windows.windowFromContents(e.sender)) throw new Error('not allowed')
  const site = siteData.siteOf(String(name || ''))
  if (op === 'list') return siteData.list(site)
  if (op === 'remove') {
    if (siteData.siteOf(String(name || '')) !== site) throw new Error('not allowed')
    await siteData.remove(name)
    return true
  }
  throw new Error('unknown')
})
