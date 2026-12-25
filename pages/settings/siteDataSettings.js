/*
Settings › Privacy: Site Permissions, Clear and Site Data (main/siteData.js does the work; the page's
preload carries the messages, js/util/settings/settingsPreload.js).

  - Site Permissions: each site's kept choices (the sitePermissions setting, as the site menu sets them),
    each site's to forget, or all of them at once (Search's Forget choices).
  - Clear: Search's Sign out of everything (every cookie) and Cache.
  - Site Data: as Brave's All sites, what each site keeps (size, cookies): the five used most recently, and
    Show all N sites › unfolding the rest in place (as Search's rows unfold), a filter through every site,
    each site's (or each of its addresses') to delete, or every site's.
*/
(function () {
  const section = document.querySelector('[data-page="privacy"]')
  if (!section || !document.getElementById('site-data-list')) {
    return
  }

  // ---- talking to the main process ----

  let nextRequest = 1
  const pending = new Map()
  function ask (op, arg) {
    return new Promise(function (resolve, reject) {
      const requestId = nextRequest++
      pending.set(requestId, { resolve, reject })
      window.postMessage({ message: 'siteDataRequest', requestId, op, arg }, window.location.toString())
    })
  }
  window.addEventListener('message', function (e) {
    if (!e.data || e.origin !== window.location.origin || e.data.message !== 'siteDataResult') return
    const waiting = pending.get(e.data.requestId)
    if (!waiting) return
    pending.delete(e.data.requestId)
    if (e.data.error) waiting.reject(new Error(e.data.error))
    else waiting.resolve(e.data.result)
  })

  const el = function (tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }
  const size = function (bytes) {
    if (bytes < 1000) return bytes + ' B'
    if (bytes < 1000 * 1000) return Math.round(bytes / 1000) + ' KB'
    if (bytes < 1000 * 1000 * 1000) return (bytes / 1000 / 1000).toFixed(1) + ' MB'
    return (bytes / 1000 / 1000 / 1000).toFixed(1) + ' GB'
  }
  const cookiesText = n => n === 1 ? l('ssSiteDataCookie') : l('ssSiteDataCookies').replace('%n', n)
  const describe = item => [item.bytes ? size(item.bytes) : null, item.cookies ? cookiesText(item.cookies) : null].filter(Boolean).join(' · ') || '0 B'
  // the site's first letter on a tile, as a tab's mark without an icon
  const mark = function (name) {
    const tile = el('span', 'row-icon site-data-mark', (name.replace(/^www\./, '')[0] || '?').toUpperCase())
    tile.setAttribute('aria-hidden', 'true')
    return tile
  }
  const trashButton = function (label, onClick) {
    const b = el('button', 'site-data-trash')
    b.type = 'button'
    b.setAttribute('aria-label', label)
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 5.5L18.88 15.63C18.72 18.21 18.64 19.5 18 20.43C17.68 20.89 17.27 21.27 16.79 21.56C15.82 22.15 14.53 22.15 11.94 22.15C9.35 22.15 8.06 22.15 7.08 21.56C6.6 21.27 6.19 20.89 5.87 20.42C5.24 19.5 5.16 18.2 5.01 15.61L4.5 5.5"/><path d="M3 5.5H21M16.06 5.5L15.38 4.09C14.93 3.16 14.7 2.69 14.31 2.4C14.22 2.33 14.13 2.28 14.04 2.23C13.61 2 13.09 2 12.05 2C10.99 2 10.46 2 10.02 2.23C9.92 2.29 9.83 2.34 9.75 2.41C9.35 2.71 9.13 3.19 8.69 4.15L8.09 5.5"/><path d="M9.5 16.5V10.5M14.5 16.5V10.5"/></svg>'
    b.addEventListener('click', function (e) {
      e.stopPropagation()
      onClick()
    })
    return b
  }

  // ---- Site Permissions ----

  const permissionsList = document.getElementById('site-permissions-list')
  const forgetAll = document.getElementById('site-permissions-forget-all')
  let sitePermissions = {}
  const valueName = v => l('sitePermission' + v.charAt(0).toUpperCase() + v.slice(1))
  function renderPermissions () {
    permissionsList.textContent = ''
    const hosts = Object.keys(sitePermissions).filter(h => Object.keys(sitePermissions[h] || {}).some(k => sitePermissions[h][k] !== 'ask')).sort()
    forgetAll.disabled = hosts.length === 0
    if (!hosts.length) {
      const row = el('div', 'row site-data-empty')
      row.appendChild(el('div', 'row-sub', l('ssSitePermissionsNone')))
      permissionsList.appendChild(row)
      return
    }
    hosts.forEach(function (host) {
      const row = el('div', 'row')
      row.appendChild(mark(host))
      const text = el('div', 'row-text')
      text.appendChild(el('div', 'row-title', host))
      const choices = Object.keys(sitePermissions[host]).filter(k => sitePermissions[host][k] !== 'ask')
        .map(k => l('sitePermission_' + k) + ': ' + valueName(sitePermissions[host][k]))
      text.appendChild(el('div', 'row-sub', choices.join(' · ')))
      row.appendChild(text)
      const control = el('div', 'row-control')
      const forget = el('button', 'pill-button', l('ssSitePermissionsForget'))
      forget.type = 'button'
      forget.addEventListener('click', function () {
        const all = Object.assign({}, sitePermissions)
        delete all[host]
        settings.set('sitePermissions', all)
      })
      control.appendChild(forget)
      row.appendChild(control)
      permissionsList.appendChild(row)
    })
  }
  settings.listen('sitePermissions', function (value) {
    sitePermissions = value || {}
    renderPermissions()
  })
  forgetAll.addEventListener('click', function () {
    settings.set('sitePermissions', {})
  })

  // ---- Clear ----

  document.getElementById('clear-cookies').addEventListener('click', function () {
    ask('signOut').then(done => { if (done) load() }, () => {})
  })
  const clearCache = document.getElementById('clear-cache')
  clearCache.addEventListener('click', function () {
    clearCache.disabled = true
    ask('clearCache').then(function () {
      clearCache.textContent = l('ssClearCacheDone')
      load()
      setTimeout(function () {
        clearCache.textContent = l('ssClearCacheButton')
        clearCache.disabled = false
      }, 1800)
    }, function () {
      clearCache.disabled = false
    })
  })

  // ---- Site Data ----

  /*
  The card holds the five sites used most recently; the filter looks through every site. Show all N sites ›
  unfolds the rest in place, in the same order, as Search's rows unfold (its chevron turning down); Show fewer
  folds them away again.
  */
  const LATEST = 5
  const list = document.getElementById('site-data-list')
  const total = document.getElementById('site-data-total')
  const filter = document.getElementById('site-data-filter')
  const deleteAll = document.getElementById('site-data-delete-all')
  filter.placeholder = l('ssSiteDataFilter')
  let sites = null
  let showingAll = false
  const open = new Set() // the sites whose addresses are shown

  const latestFirst = (a, b) => b.used - a.used || b.bytes - a.bytes || a.site.localeCompare(b.site)
  const emptyRow = function (text) {
    const row = el('div', 'row site-data-empty')
    row.appendChild(el('div', 'row-sub', text))
    return row
  }

  function siteRow (s) {
    const row = el('div', 'row site-data-row')
    row.appendChild(mark(s.site))
    const text = el('div', 'row-text')
    text.appendChild(el('div', 'row-title', s.site))
    text.appendChild(el('div', 'row-sub', describe(s)))
    row.appendChild(text)
    const control = el('div', 'row-control site-data-controls')
    // more than one address under the site: a chevron shows each one's, as Brave's
    if (s.hosts.length > 1 || (s.hosts[0] && s.hosts[0].host !== s.site)) {
      const more = el('button', 'site-data-more' + (open.has(s.site) ? ' open' : ''))
      more.type = 'button'
      more.setAttribute('aria-label', l('ssSiteDataShowHosts'))
      more.setAttribute('aria-expanded', open.has(s.site) ? 'true' : 'false')
      more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9L12 15L6 9"/></svg>'
      more.addEventListener('click', function () {
        if (open.has(s.site)) open.delete(s.site)
        else open.add(s.site)
        render()
      })
      control.appendChild(more)
    }
    // the site's bin: every address under it
    control.appendChild(trashButton(l('ssSiteDataDelete').replace('%s', s.site), () => remove(s.site, 'site')))
    row.appendChild(control)
    if (open.has(s.site)) {
      const hosts = el('div', 'row-extra site-data-hosts')
      s.hosts.forEach(function (h) {
        const line = el('div', 'site-data-host')
        const words = el('div', 'site-data-host-text')
        words.appendChild(el('span', 'site-data-host-name', h.host))
        words.appendChild(el('span', 'site-data-host-meta', describe(h)))
        line.appendChild(words)
        // an address's bin: that address's alone (wikipedia.org's, not www.wikipedia.org's too)
        line.appendChild(trashButton(l('ssSiteDataDelete').replace('%s', h.host), () => remove(h.host, 'host')))
        hosts.appendChild(line)
      })
      row.appendChild(hosts)
    }
    return row
  }

  function render () {
    list.textContent = ''
    if (!sites) return
    total.textContent = l('ssSiteDataTotal').replace('%s', size(sites.reduce((n, s) => n + s.bytes, 0)))
    deleteAll.disabled = sites.length === 0
    const wanted = filter.value.trim().toLowerCase()
    const ordered = sites.slice().sort(latestFirst)
    // filtered: every site that matches; otherwise the latest five, or all of them once unfolded
    const shown = wanted
      ? ordered.filter(s => s.site.includes(wanted) || s.hosts.some(h => h.host.includes(wanted)))
      : (showingAll ? ordered : ordered.slice(0, LATEST))
    if (!shown.length) list.appendChild(emptyRow(l(sites.length ? 'ssSiteDataNoMatch' : 'ssSiteDataNone')))
    shown.forEach(s => list.appendChild(siteRow(s)))
    if (!wanted && sites.length > LATEST) {
      const fold = el('button', 'row site-data-show-all' + (showingAll ? ' open' : ''))
      fold.type = 'button'
      fold.setAttribute('aria-expanded', showingAll ? 'true' : 'false')
      fold.appendChild(el('span', 'site-data-show-all-text', showingAll ? l('ssSiteDataShowFewer') : l('ssSiteDataShowAll').replace('%n', sites.length)))
      const chevron = el('span', 'site-data-show-all-chevron')
      chevron.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6L15 12L9 18"/></svg>'
      fold.appendChild(chevron)
      fold.addEventListener('click', function () {
        showingAll = !showingAll
        render()
        // folding away: the fold stays where the pointer is, rather than the page jumping
        if (!showingAll) list.querySelector('.site-data-show-all').scrollIntoView({ block: 'nearest' })
      })
      list.appendChild(fold)
    }
  }

  let loading = null
  function load () {
    if (loading) return loading
    loading = ask('list').then(function (result) {
      sites = result || []
      render()
    }, function () {
      sites = []
      render()
    }).finally(function () {
      loading = null
    })
    return loading
  }
  function remove (name, scope) {
    ask('remove', { name, scope }).then(done => { if (done) load() }, () => {})
  }
  deleteAll.addEventListener('click', function () {
    ask('removeAll').then(done => { if (done) load() }, () => {})
  })
  filter.addEventListener('input', render)

  // counted when Privacy is first shown, and again whenever it's scrolled or switched back to
  let wasShown = false
  const watch = new IntersectionObserver(function (entries) {
    const shown = entries.some(e => e.isIntersecting)
    if (shown && !wasShown) load()
    wasShown = shown
  })
  watch.observe(document.getElementById('site-data-card'))
  // and when Settings is come back to from browsing, while the card's in view
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && wasShown) load()
  })
})()
