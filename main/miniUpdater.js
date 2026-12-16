/*
Updates, as Search does them (its CHANGELOG): Mini looks for a newer release by itself at every launch and
then every hour. With "Install updates on its own" (Settings › About, on unless turned off) it fetches it,
checks it and makes it ready; switched off, it says "Update available" and fetches it only when Install is
pressed. A ready one shows as "Update ready" with Restart: a card at the foot of the sidebar, or a pill at
the far end of the tabs across the top (js/navbar/updateCard.js), its × putting it away until the next
version; and in Mini › Check for Updates…, which follows it (Install Update, Downloading Update…, Restart to
Update; Download Update… when Mini can't replace itself where it is). Restart quits Mini, puts the new Mini
in place of this one and opens it again, the tabs as they were (js/sessionRestore.js); quitting with one
ready puts it in too, for next time.

The releases are this repository's on GitHub (.github/workflows/release.yml publishes them), the Mac
zip for this Mac's chip. Nothing is installed that doesn't match the SHA-256 GitHub gives for it, isn't the
version it says, or fails codesign's check. Macs only for now; elsewhere nothing is looked for.
*/

const updaterRepo = 'minie-labs/mini'
const updaterFirstCheckDelay = 15 * 1000
const updaterCheckInterval = 60 * 60 * 1000

const miniUpdater = {
  // idle, checking, available (waiting for Install), downloading, ready, latest (none newer), error
  state: 'idle',
  version: null, // the version being fetched or ready
  readyApp: null, // the unpacked Mini.app, ready to go in
  pageURL: null, // the release's page
  error: null,
  checkedAt: null,
  busy: null,
  timer: null,

  // tests (and only they) point it at a release of their own and say what version this is
  testing: process.env.MINI_UPDATE_TESTING === '1',
  currentVersion: function () {
    return (miniUpdater.testing && process.env.MINI_UPDATE_CURRENT) || app.getVersion()
  },
  feedURL: function () {
    return (miniUpdater.testing && process.env.MINI_UPDATE_FEED) || 'https://api.github.com/repos/' + updaterRepo + '/releases?per_page=30'
  },
  supported: function () {
    return process.platform === 'darwin' && (app.isPackaged || miniUpdater.testing)
  },
  enabled: function () {
    return settings.get('updateNotificationsEnabled') !== false
  },
  autoInstall: function () {
    return settings.get('autoInstallUpdates') !== false
  },
  // where it can't replace itself (not writable): the release's page, to download it by hand
  canReplace: function () {
    try {
      fs.accessSync(path.dirname(miniUpdater.bundlePath()), fs.constants.W_OK)
      return true
    } catch (e) {
      return false
    }
  },
  // the app bundle this Mini runs from (…/Mini.app)
  bundlePath: function () {
    return (miniUpdater.testing && process.env.MINI_UPDATE_BUNDLE) || path.resolve(app.getPath('exe'), '../../..')
  },
  dir: function () {
    return path.join(app.getPath('userData'), 'Updates')
  },

  // 1.2.10 > 1.2.9; a pre-release (1.3.0-beta.1) comes before its release
  newer: function (a, b) {
    const parse = v => {
      const [main, pre] = String(v).replace(/^v/, '').split('-')
      return { parts: main.split('.').map(n => parseInt(n, 10) || 0), pre: pre || null }
    }
    const x = parse(a)
    const y = parse(b)
    for (let i = 0; i < 3; i++) {
      if ((x.parts[i] || 0) !== (y.parts[i] || 0)) return (x.parts[i] || 0) > (y.parts[i] || 0)
    }
    if (x.pre && !y.pre) return false
    if (!x.pre && y.pre) return true
    return !!x.pre && x.pre.localeCompare(y.pre, undefined, { numeric: true }) > 0
  },

  set: function (state, fields = {}) {
    Object.assign(miniUpdater, { state }, fields)
    miniUpdater.broadcast()
    if (typeof refreshUpdateMenu === 'function') refreshUpdateMenu()
  },
  info: function () {
    return {
      state: miniUpdater.state,
      version: miniUpdater.version,
      current: miniUpdater.currentVersion(),
      error: miniUpdater.error,
      checkedAt: miniUpdater.checkedAt,
      supported: miniUpdater.supported(),
      autoInstall: miniUpdater.autoInstall(),
      canReplace: miniUpdater.canReplace(),
      pageURL: miniUpdater.pageURL,
      // in the window at all (Settings › About › Show when an update is ready), and not put away (its ×) for
      // this version
      shown: settings.get('showUpdateReady') !== false && settings.get('updateCardHidden') !== miniUpdater.version
    }
  },
  // every window's bar, and Settings, hear how it's going
  broadcast: function () {
    const info = miniUpdater.info()
    for (const win of windows.getAll()) {
      try { getWindowWebContents(win)?.send('updateState', info) } catch (e) {}
    }
    for (const contents of webContents.getAllWebContents()) {
      if (!contents.isDestroyed() && contents.getURL().startsWith('mini://app/pages/settings/')) {
        contents.send('updateState', info)
      }
    }
  },

  // look, and fetch what's newer (installing on its own, or asked to: Install); again while one is under
  // way, the same one
  check: function ({ byHand = false, fetch = miniUpdater.autoInstall() } = {}) {
    if (!miniUpdater.supported() || (!byHand && !miniUpdater.enabled())) return Promise.resolve(miniUpdater.info())
    if (miniUpdater.state === 'ready') return Promise.resolve(miniUpdater.info())
    if (miniUpdater.busy) return miniUpdater.busy
    miniUpdater.busy = miniUpdater.fetchNewest(fetch).catch(function (e) {
      console.warn('update:', e.message)
      // a download under way when the network goes stays what it was, and is tried again next time
      miniUpdater.set('error', { error: e.message })
    }).then(function () {
      miniUpdater.busy = null
      miniUpdater.checkedAt = Date.now()
      miniUpdater.broadcast()
      return miniUpdater.info()
    })
    return miniUpdater.busy
  },

  fetchNewest: async function (fetchIt) {
    miniUpdater.set('checking', { error: null })
    const response = await net.fetch(miniUpdater.feedURL(), {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Mini-updater' },
      bypassCustomProtocolHandlers: true
    })
    if (!response.ok) throw new Error('the release list answered ' + response.status)
    /*
    The newest release after this one. Until Mini's first general release every version is a release
    candidate (0.1.0-rc.3), published as a pre-release: a Mini that is itself one takes them; a Mini on a
    general release takes only general releases.
    */
    const listed = await response.json()
    const current = miniUpdater.currentVersion()
    const takesCandidates = current.includes('-')
    const arch = process.arch === 'arm64' ? 'arm64' : 'x86'
    const zipOf = r => (r.assets || []).find(a => a.name === 'mini-' + r.tag_name + '-mac-' + arch + '.zip')
    // a release made on GitHub's page is there while its packages are still being built: passed over
    // until this Mac's zip is attached
    const release = (Array.isArray(listed) ? listed : [listed])
      .filter(r => r && !r.draft && r.tag_name && (takesCandidates || !(r.prerelease || String(r.tag_name).includes('-'))))
      .filter(r => zipOf(r))
      .sort((a, b) => miniUpdater.newer(a.tag_name, b.tag_name) ? -1 : 1)[0] || {}
    const version = String(release.tag_name || '').replace(/^v/, '')
    if (!version || !miniUpdater.newer(version, current)) {
      miniUpdater.set('latest', { version: null })
      return
    }
    const asset = zipOf(release)
    miniUpdater.pageURL = /^https:\/\/github\.com\//.test(release.html_url || '') ? release.html_url : 'https://github.com/' + updaterRepo + '/releases/latest'
    // waiting to be asked; or where Mini can't replace itself, the release's page to download it from
    if (!fetchIt || !miniUpdater.canReplace()) {
      miniUpdater.set('available', { version })
      return
    }

    miniUpdater.set('downloading', { version })
    const dir = miniUpdater.dir()
    await fs.promises.rm(dir, { recursive: true, force: true })
    await fs.promises.mkdir(dir, { recursive: true })
    const zipPath = path.join(dir, asset.name)

    // the zip, then its SHA-256 against the one GitHub gives for it
    const download = await net.fetch(asset.browser_download_url, { headers: { 'User-Agent': 'Mini-updater' } })
    if (!download.ok) throw new Error('the download answered ' + download.status)
    const bytes = Buffer.from(await download.arrayBuffer())
    if (asset.size && bytes.length !== asset.size) throw new Error('the download is ' + bytes.length + ' bytes, not ' + asset.size)
    const sha256 = require('crypto').createHash('sha256').update(bytes).digest('hex')
    const expected = String(asset.digest || '').replace(/^sha256:/, '')
    if (!expected && !miniUpdater.testing) throw new Error('the release gives no checksum for ' + asset.name)
    if (expected && expected !== sha256) throw new Error('the download doesn’t match its checksum')
    await fs.promises.writeFile(zipPath, bytes)

    // unpacked as the Finder does, then: Mini, the version it says, intact
    const unpacked = path.join(dir, 'unpacked')
    await miniUpdater.run('/usr/bin/ditto', ['-x', '-k', zipPath, unpacked])
    const newApp = path.join(unpacked, 'Mini.app')
    const plist = await miniUpdater.run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', path.join(newApp, 'Contents/Info.plist')])
    if (plist.trim() !== version) throw new Error('the download is Mini ' + plist.trim() + ', not ' + version)
    await miniUpdater.run('/usr/bin/codesign', ['--verify', '--deep', newApp])
    await miniUpdater.run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', newApp]).catch(() => {})
    await fs.promises.rm(zipPath, { force: true })

    miniUpdater.set('ready', { readyApp: newApp })
  },

  run: function (command, args) {
    return new Promise(function (resolve, reject) {
      require('child_process').execFile(command, args, { maxBuffer: 1024 * 1024 }, function (error, stdout, stderr) {
        if (error) reject(new Error(path.basename(command) + ': ' + (stderr || error.message).trim()))
        else resolve(stdout)
      })
    })
  },

  /*
  In: once Mini has quit, a small script outside it moves this Mini aside, puts the new one in its place
  (putting this one back should that fail), and opens it again unless Mini was only being quit.
  */
  install: function ({ relaunch = true } = {}) {
    if (miniUpdater.state !== 'ready' || !miniUpdater.readyApp || miniUpdater.installing) return false
    const bundle = miniUpdater.bundlePath()
    try {
      fs.accessSync(path.dirname(bundle), fs.constants.W_OK)
    } catch (e) {
      miniUpdater.set('error', { error: 'Mini can’t replace itself in ' + path.dirname(bundle) })
      return false
    }
    miniUpdater.installing = true
    windows.quitting = true
    const aside = bundle + '.old-' + Date.now()
    const script = [
      'while kill -0 "$MINI_PID" 2>/dev/null; do sleep 0.2; done',
      'if mv "$MINI_BUNDLE" "$MINI_ASIDE"; then',
      '  if mv "$MINI_NEW" "$MINI_BUNDLE"; then rm -rf "$MINI_ASIDE"; else mv "$MINI_ASIDE" "$MINI_BUNDLE"; fi',
      'fi',
      '[ "$MINI_RELAUNCH" = 1 ] && /usr/bin/open "$MINI_BUNDLE"',
      'exit 0'
    ].join('\n')
    const child = require('child_process').spawn('/bin/sh', ['-c', script], {
      detached: true,
      stdio: 'ignore',
      env: {
        PATH: '/usr/bin:/bin',
        MINI_PID: String(process.pid),
        MINI_BUNDLE: bundle,
        MINI_ASIDE: aside,
        MINI_NEW: miniUpdater.readyApp,
        MINI_RELAUNCH: relaunch ? '1' : '0'
      }
    })
    child.unref()
    if (relaunch) app.quit()
    return true
  },

  initialize: function () {
    if (!miniUpdater.supported()) return
    miniUpdater.timer = setTimeout(function again () {
      miniUpdater.check()
      miniUpdater.timer = setTimeout(again, updaterCheckInterval)
    }, (miniUpdater.testing && Number(process.env.MINI_UPDATE_DELAY)) || updaterFirstCheckDelay)
    // quitting with one ready: in, for next time, without opening again
    app.on('will-quit', function () {
      miniUpdater.install({ relaunch: false })
    })
    settings.listen('autoInstallUpdates', () => miniUpdater.broadcast())
    settings.listen('updateCardHidden', () => miniUpdater.broadcast())
    settings.listen('showUpdateReady', () => miniUpdater.broadcast())
  }
}

// the bar's button and Settings › About ask for these: Mini's own pages only
ipc.handle('miniUpdate', function (e, op) {
  const url = e.sender.getURL()
  if (!url.startsWith('mini://app/')) throw new Error('not allowed')
  if (op === 'state') return miniUpdater.info()
  if (op === 'check') return miniUpdater.check({ byHand: true })
  // Install (waiting for it): fetched now, then ready to restart
  if (op === 'fetch') return miniUpdater.check({ byHand: true, fetch: true })
  if (op === 'restart') return miniUpdater.install()
  if (op === 'hide') { settings.set('updateCardHidden', miniUpdater.version); return true }
  if (op === 'openPage') { electron.shell.openExternal(miniUpdater.pageURL || 'https://github.com/' + updaterRepo + '/releases/latest'); return true }
  throw new Error('unknown: ' + op)
})

app.whenReady().then(() => miniUpdater.initialize())
