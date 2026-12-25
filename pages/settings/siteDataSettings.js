/*
Settings › Privacy: Site Permissions, Clear and Site Data (main/siteData.js does the work; the page's
preload carries the messages, js/util/settings/settingsPreload.js).

  - Site Permissions: each site's kept choices (the sitePermissions setting, as the site menu sets them),
    each site's to forget, or all of them at once (Search's Forget choices).
  - Clear: Search's Sign out of everything (every cookie) and Cache.
  - Site Data: as Brave's All sites, what each site keeps (size, cookies): the ten used most recently, and
    Show all N sites › for every one (sorted, filtered), each site's (or each of its addresses') to delete,
    or every site's.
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
  The card holds the ten sites used most recently; the filter looks through every site. Show all N sites ›
  puts All Sites in Privacy's place (as Brave's All sites): every site, sorted by when it was last used, by
  size or by name, filtered, with ‹ Privacy (or Escape) going back to where you were.
  */
  const LATEST = 10
  const list = document.getElementById('site-data-list')
  const total = document.getElementById('site-data-total')
  const filter = document.getElementById('site-data-filter')
  const deleteAll = document.getElementById('site-data-delete-all')
  const all = {
    view: document.getElementById('site-data-all'),
    list: document.getElementById('site-data-all-list'),
    total: document.getElementById('site-data-all-total'),
    count: document.getElementById('site-data-all-count'),
    filter: document.getElementById('site-data-all-filter'),
    deleteAll: document.getElementById('site-data-all-delete-all'),
    back: document.getElementById('site-data-back')
  }
  filter.placeholder = l('ssSiteDataFilter')
  all.filter.placeholder = l('ssSiteDataFilter')
  let sites = null
  let sortBy = 'recent'
  const open = new Set() // the sites whose addresses are shown

  const sorters = {
    recent: (a, b) => b.used - a.used || b.bytes - a.bytes || a.site.localeCompare(b.site),
    size: (a, b) => b.bytes - a.bytes || b.cookies - a.cookies || a.site.localeCompare(b.site),
    name: (a, b) => a.site.localeCompare(b.site)
  }
  const matching = function (wanted) {
    wanted = wanted.trim().toLowerCase()
    return sites.filter(s => !wanted || s.site.includes(wanted) || s.hosts.some(h => h.host.includes(wanted)))
  }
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
    control.appendChild(trashButton(l('ssSiteDataDelete').replace('%s', s.site), () => remove(s.site)))
    row.appendChild(control)
    if (open.has(s.site)) {
      const hosts = el('div', 'row-extra site-data-hosts')
      s.hosts.forEach(function (h) {
        const line = el('div', 'site-data-host')
        const words = el('div', 'site-data-host-text')
        words.appendChild(el('span', 'site-data-host-name', h.host))
        words.appendChild(el('span', 'site-data-host-meta', describe(h)))
        line.appendChild(words)
        line.appendChild(trashButton(l('ssSiteDataDelete').replace('%s', h.host), () => remove(h.host)))
        hosts.appendChild(line)
      })
      row.appendChild(hosts)
    }
    return row
  }

  function render () {
    list.textContent = ''
    all.list.textContent = ''
    if (!sites) return
    const kept = size(sites.reduce((n, s) => n + s.bytes, 0))
    total.textContent = l('ssSiteDataTotal').replace('%s', kept)
    all.total.textContent = total.textContent
    all.count.textContent = l('ssSiteDataAllCount').replace('%n', sites.length)
    deleteAll.disabled = all.deleteAll.disabled = sites.length === 0

    // the card: the latest ten, or (filtered) every site that matches
    const wanted = filter.value.trim()
    const shown = wanted ? matching(wanted).sort(sorters.recent) : sites.slice().sort(sorters.recent).slice(0, LATEST)
    if (!shown.length) list.appendChild(emptyRow(l(sites.length ? 'ssSiteDataNoMatch' : 'ssSiteDataNone')))
    shown.forEach(s => list.appendChild(siteRow(s)))
    if (!wanted && sites.length > LATEST) {
      const more = el('button', 'row site-data-show-all')
      more.type = 'button'
      more.appendChild(el('span', 'site-data-show-all-text', l('ssSiteDataShowAll').replace('%n', sites.length)))
      const chevron = el('span', 'site-data-show-all-chevron')
      chevron.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6L15 12L9 18"/></svg>'
      more.appendChild(chevron)
      more.addEventListener('click', showAll)
      list.appendChild(more)
    }

    // All Sites, while it's shown
    if (!all.view.hidden) {
      const every = matching(all.filter.value).sort(sorters[sortBy])
      if (!every.length) all.list.appendChild(emptyRow(l(sites.length ? 'ssSiteDataNoMatch' : 'ssSiteDataNone')))
      every.forEach(s => all.list.appendChild(siteRow(s)))
    }
  }

  // the element Privacy scrolls in
  const scroller = function () {
    for (let node = section.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node
    }
    return document.scrollingElement
  }
  let returnTo = 0
  function showAll () {
    const box = scroller()
    returnTo = box.scrollTop
    all.view.hidden = false
    section.classList.add('showing-all-sites')
    render()
    box.scrollTop = 0
  }
  function hideAll () {
    if (all.view.hidden) return
    all.view.hidden = true
    section.classList.remove('showing-all-sites')
    all.filter.value = ''
    all.list.textContent = ''
    scroller().scrollTop = returnTo
  }
  all.back.addEventListener('click', hideAll)
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !all.view.hidden) {
      e.preventDefault()
      hideAll()
    }
  })
  // another section of Settings: back to Privacy itself, for when it's come back to
  window.addEventListener('hashchange', function () {
    if (location.hash !== '#privacy') hideAll()
  })
  document.getElementById('site-data-sort').addEventListener('change', function (e) {
    sortBy = e.target.value
    render()
  })
  all.filter.addEventListener('input', render)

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
  function remove (name) {
    ask('remove', name).then(done => { if (done) load() }, () => {})
  }
  const removeAll = function () {
    ask('removeAll').then(done => { if (done) load() }, () => {})
  }
  deleteAll.addEventListener('click', removeAll)
  all.deleteAll.addEventListener('click', removeAll)
  filter.addEventListener('input', render)

  // counted when Privacy is first shown, and again whenever it's come back to
  let wasShown = false
  const watch = new IntersectionObserver(function (entries) {
    const shown = entries.some(e => e.isIntersecting)
    if (shown && !wasShown) load()
    wasShown = shown
  })
  watch.observe(document.getElementById('site-data-card'))
})()
