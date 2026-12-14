/*
Settings › What's New, laid out as Search's: the version and what it brings in a line, its highlights (an
icon, a few words and a line), its new and changed settings with their switches, what's also new, and
Every version's notes (pages/whatsnew). From dist/whatsnew.json, which scripts/buildWhatsNew.js makes from
CHANGELOG.md: the newest version that says anything.

And in Settings › About, the switch for the card after updates (main/miniUpdated.js).
*/
;(function () {
  // what a new setting is until it's been changed: on, unless it's listed here as off
  var onUntilChanged = { showWhatsNewAfterUpdate: true, linkStatus: true, extensionsPinCap: true }

  function el (tag, className, text) {
    var e = document.createElement(tag)
    if (className) e.className = className
    if (text !== undefined) e.textContent = text
    return e
  }
  // the build's own HTML for a line (escaped there; only bold, code and links kept)
  function html (tag, className, markup) {
    var e = el(tag, className)
    e.innerHTML = markup
    return e
  }
  function icon (name, className) {
    var e = el('span')
    window.settingsDrawIcon(e, name, className)
    return e
  }
  function plain (markup) {
    var d = document.createElement('div')
    d.innerHTML = markup
    return d.textContent
  }

  function draw (data) {
    var releases = data.releases || []
    var release = releases.find(r => (r.highlights && r.highlights.length) || r.groups.length) || releases[0]
    if (!release) return
    // "Mini 0.1.0-rc.7 (10 December 2026)": the name and version, as Search's "Search 1.0.28"
    var name = release.preRelease ? 'Mini ' + data.version : release.title.replace(/\s*\(.*\)\s*$/, '')
    var version = name.replace(/^Mini\s*/, '')
    document.getElementById('wn-name').textContent = name

    var count = title => release.groups.filter(g => g.title === title).reduce((n, g) => n + g.items.length, 0)
    var added = count('New') + count('Better')
    var fixed = count('Fixed')
    var line = release.summary ? plain(release.summary) : ''
    if (!line) {
      var parts = []
      if (added) parts.push(l('ssWhatsNewCountNew').replace('%n', added))
      if (fixed) parts.push(l('ssWhatsNewCountFixed').replace('%n', fixed))
      line = (parts.length ? parts.join(', ') + ' ' + l('ssWhatsNewIn').replace('%v', version) + ' ' : '') +
        ((release.settings || []).length ? l('ssWhatsNewToTry') : l('ssWhatsNewNothingToDecide'))
    }
    document.getElementById('wn-summary').textContent = line

    var highlights = document.getElementById('wn-highlights')
    highlights.replaceChildren()
    ;(release.highlights || []).forEach(function (h) {
      var item = el('div', 'wn-highlight')
      item.appendChild(icon(h.icon, 'wn-highlight-icon'))
      var words = el('div', 'wn-highlight-words')
      words.appendChild(html('div', 'wn-highlight-title', h.title))
      words.appendChild(html('div', 'wn-highlight-line', h.line))
      item.appendChild(words)
      highlights.appendChild(item)
    })
    highlights.hidden = !highlights.children.length

    var list = document.getElementById('wn-settings')
    list.replaceChildren()
    ;(release.settings || []).forEach(function (s) {
      var row = el('div', 'wn-setting')
      var tile = el('span', 'wn-setting-tile')
      tile.appendChild(icon(s.icon))
      row.appendChild(tile)
      var words = el('div', 'wn-setting-words')
      var id = 'wn-setting-' + s.key
      var title = html('label', 'wn-setting-title', s.title)
      title.htmlFor = id
      words.appendChild(title)
      words.appendChild(html('div', 'wn-setting-line', s.line))
      row.appendChild(words)
      var control = el('input', 'switch')
      control.type = 'checkbox'
      control.id = id
      settings.get(s.key, function (value) {
        control.checked = value === undefined ? !!onUntilChanged[s.key] : !!value
      })
      control.addEventListener('change', () => settings.set(s.key, control.checked))
      row.appendChild(control)
      list.appendChild(row)
    })
    document.getElementById('wn-settings-group').hidden = !list.children.length

    var also = document.getElementById('wn-also')
    also.replaceChildren()
    ;(release.also || []).forEach(function (markup) {
      var item = el('div', 'wn-also-item')
      item.appendChild(el('span', 'wn-dot'))
      item.appendChild(html('span', 'wn-also-line', markup))
      also.appendChild(item)
    })
    document.getElementById('wn-also-group').hidden = !also.children.length
  }

  window.settingsDrawIcon(document.getElementById('wn-also-icon'), 'mini:sparkle', 'wn-sparkle')
  fetch('../../dist/whatsnew.json')
    .then(response => response.json())
    .then(draw)
    .catch(function () {
      document.getElementById('wn-summary').textContent = l('whatsNewMissing')
    })

  // Settings › About: the card after updates
  var card = document.getElementById('about-whats-new-card')
  if (card) {
    settings.get('showWhatsNewAfterUpdate', value => { card.checked = value !== false })
    card.addEventListener('change', () => settings.set('showWhatsNewAfterUpdate', card.checked))
  }
})()
