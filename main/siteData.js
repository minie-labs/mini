/*
What sites keep on this computer, each site's on its own, as Brave's All sites (brave://settings/content/all)
and Chrome's On-device site data: Settings › Privacy › Site data (pages/settings/siteDataSettings.js) and the
site menu's Site Data (js/navbar/siteMenu.js).

  - which sites keep something: their cookies (session.cookies), and the storage Chromium keeps for them
    (IndexedDB, Cache Storage, service workers, file systems...), whose list is its quota database,
    WebStorage/QuotaManager. Chromium holds that file locked while it runs, so a copy of it is read.
  - how much: Chromium's own count for each origin (Storage.getUsageAndQuota, through a hidden page of the
    sites' session), and each one's local storage, which that count leaves out (localStorageSizes,
    main/levelDBRead.js).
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
  Each site's local storage, and its size: Chromium keeps it in a LevelDB (Local Storage/leveldb, read by
  main/levelDBRead.js), each origin's entry META:<origin> holding when it last changed and how big it is (a
  protobuf: 08 <time> 10 <size>). Not in Chromium's quota count, so asked of no one else:
  { origin: { bytes, used } }.
  */
  localStorageSizes: async function () {
    const sizes = {}
    const entries = await levelDBRead.entries(path.join(siteData.session().getStoragePath() || '', 'Local Storage', 'leveldb'), 'META:')
    entries.forEach(function (value, key) {
      const origin = key.slice(5)
      if (!/^https?:\/\/[\x21-\x7e]+$/.test(origin)) return
      try {
        const time = value[0] === 0x08 ? levelDBRead.varint(value, 1) : null
        const bytes = time && value[time.next] === 0x10 ? levelDBRead.varint(value, time.next + 1) : null
        sizes[origin] = { bytes: bytes ? bytes.value : 0, used: time ? siteData.fromChromiumTime(time.value) : 0 }
      } catch (e) {}
    })
    return sizes
  },

  /*
  A blank page of the sites' session, in no window, its debugger asking Chromium how much each origin keeps;
  made when first wanted, gone a minute after its last question.
  */
  counter: null,
  counterTimer: null,
  usageOf: async function (origins) {
    if (!origins.length) return {}
    // a view in no window: nothing to show, and no window for anything else to count
    if (!siteData.counter || siteData.counter.webContents.isDestroyed()) {
      const view = new WebContentsView({ webPreferences: { partition: siteData.partition, sandbox: true, javascript: false } })
      await view.webContents.loadURL('about:blank').catch(() => {})
      view.webContents.debugger.attach('1.3')
      siteData.counter = view
    }
    clearTimeout(siteData.counterTimer)
    siteData.counterTimer = setTimeout(function () {
      if (siteData.counter && !siteData.counter.webContents.isDestroyed()) siteData.counter.webContents.close()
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
          // nothing left (Chromium keeps a cleared origin's empty entry a while): not listed
          .filter(h => h.bytes || h.cookies)
          .map(h => ({ host: h.host, bytes: h.bytes, cookies: h.cookies, used: h.used }))
          .sort((a, b) => b.bytes - a.bytes || b.cookies - a.cookies || a.host.localeCompare(b.host))
      }))
      .filter(s => s.hosts.length)
      // the latest used first (Settings sorts it its own way too)
      .sort((a, b) => b.used - a.used || b.bytes - a.bytes || a.site.localeCompare(b.site))
  },

  /*
  A site's (scope 'site': google.com, and every address under it), or one address's alone (scope 'host':
  wikipedia.org's, not www.wikipedia.org's, which is listed as an address of its own)
  */
  remove: async function (name, scope) {
    name = String(name || '').toLowerCase().replace(/^\./, '')
    if (!name) return
    const ses = siteData.session()
    const isSite = scope === 'site' && siteData.siteOf(name) === name
    const covers = host => {
      host = host.toLowerCase().replace(/^\./, '')
      return isSite ? siteData.siteOf(host) === name : host === name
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

  /*
  Every site's: signed out of all of them, and what they kept. Websites' alone, origin by origin: extensions
  share the sites' session, and what they keep (a wallet's vault, Solflare's IndexedDB) must stay.
  */
  removeAll: async function () {
    const ses = siteData.session()
    const origins = new Set(Object.keys(await siteData.storedOrigins()).concat(Object.keys(await siteData.localStorageSizes())))
    const cookies = await ses.cookies.get({}).catch(() => [])
    cookies.forEach(function (c) {
      const host = (c.domain || '').replace(/^\./, '')
      if (host) {
        origins.add('https://' + host)
        origins.add('http://' + host)
      }
    })
    await ses.clearStorageData({ storages: ['cookies'] }).catch(() => {})
    const storages = ['filesystem', 'indexdb', 'localstorage', 'shadercache', 'websql', 'serviceworkers', 'cachestorage']
    await Promise.all(Array.from(origins).filter(o => /^https?:\/\//.test(o)).map(origin => ses.clearStorageData({ origin, storages }).catch(() => {})))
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
    case 'remove': {
      const name = String((arg && arg.name) || '')
      const scope = arg && arg.scope === 'host' ? 'host' : 'site'
      if (!name || !(await siteData.confirm(win, l('siteDataDeleteTitle').replace('%s', name), l('siteDataDeleteDetail'), l('siteDataDeleteButton')))) return false
      await siteData.remove(name, scope)
      return true
    }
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
ipc.handle('miniSiteDataFor', async function (e, op, name, scope) {
  if (!windows.windowFromContents(e.sender)) throw new Error('not allowed')
  if (op === 'list') return siteData.list(siteData.siteOf(String(name || '')))
  if (op === 'remove') {
    await siteData.remove(String(name || ''), scope === 'site' ? 'site' : 'host')
    return true
  }
  throw new Error('unknown')
})
