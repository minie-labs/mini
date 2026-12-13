/*
The settings page, after Search's: sections down the left, one shown at a time on the right,
and "Find a setting" (mod+F) that shows every matching row from every section.
*/

(function () {
  // an icon: mini:<name> drawn with Mini's fine strokes (no font glyph for it), else the icon font's
  var miniIcons = {
    // Search's What's New: a four-pointed star, filled
    sparkle: '<path fill="currentColor" stroke="none" d="M12 2.5C12.5 7.3 16.7 11.5 21.5 12C16.7 12.5 12.5 16.7 12 21.5C11.5 16.7 7.3 12.5 2.5 12C7.3 11.5 11.5 7.3 12 2.5Z"/>',
    // a QR code (Create QR Code): its three corner squares and a few dots
    qr: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M14 14h.01M17.5 14h.01M21 14h.01M14 17.5h.01M17.5 17.5h.01M14 21h.01M21 21h.01M17.5 21h.01M21 17.5h.01" stroke-width="2.5"/><path d="M6.5 6.5h.01M17.5 6.5h.01M6.5 17.5h.01" stroke-width="3"/>',
    puzzle: '<path d="M12.83 6C12.94 5.69 13 5.35 13 5C13 3.34 11.66 2 10 2C8.34 2 7 3.34 7 5C7 5.35 7.06 5.69 7.17 6C4.89 6.01 3.67 6.09 2.88 6.88C2.09 7.67 2.01 8.89 2 11.17C2.31 11.06 2.65 11 3 11C4.66 11 6 12.34 6 14C6 15.66 4.66 17 3 17C2.65 17 2.31 16.94 2 16.83C2.01 19.11 2.09 20.33 2.88 21.12C3.67 21.91 4.89 21.99 7.17 22C7.06 21.69 7 21.35 7 21C7 19.34 8.34 18 10 18C11.66 18 13 19.34 13 21C13 21.35 12.94 21.69 12.83 22C15.11 21.99 16.33 21.91 17.12 21.12C17.91 20.33 17.99 19.11 18 16.83C18.31 16.94 18.65 17 19 17C20.66 17 22 15.66 22 14C22 12.34 20.66 11 19 11C18.65 11 18.31 11.06 18 11.17C17.99 8.89 17.91 7.67 17.12 6.88C16.33 6.09 15.11 6.01 12.83 6Z"/>'
  }
  function drawIcon (el, name, extraClass) {
    name = name || ''
    if (name.startsWith('mini:') && miniIcons[name.slice('mini:'.length)]) {
      el.className = (extraClass ? extraClass + ' ' : '') + 'mini-icon'
      el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + miniIcons[name.slice('mini:'.length)] + '</svg>'
    } else {
      el.className = (extraClass ? extraClass + ' ' : '') + 'i ' + name
      el.textContent = ''
    }
  }

  // for what other scripts draw (whatsNewSettings.js)
  window.settingsDrawIcon = drawIcon

  var nav = document.getElementById('settings-nav')
  var find = document.getElementById('settings-find')
  var pageIcon = document.querySelector('.page-icon')
  var pageTitle = document.querySelector('.page-title')
  var noResults = document.getElementById('settings-no-results')
  var pages = Array.from(document.querySelectorAll('.settings-page'))
  var navItems = new Map()
  var current = null

  find.placeholder = l('ssFindSetting')

  // motion: transform and opacity only (composited, no layout), and none at all with Reduce Motion
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  function animate (el, frames, duration) {
    if (reduceMotion.matches || !el.animate) {
      return
    }
    el.animate(frames, { duration: duration, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
  }

  // one highlight under the current section, slid from row to row rather than redrawn on each
  var highlight = document.createElement('div')
  highlight.className = 'rail-highlight'
  nav.appendChild(highlight)
  var highlightPlaced = false
  function moveHighlight (item) {
    if (!item) {
      highlight.classList.add('hidden')
      return
    }
    highlight.classList.remove('hidden')
    // the first placement happens without a slide
    highlight.classList.toggle('no-slide', !highlightPlaced || reduceMotion.matches)
    highlight.style.transform = 'translateY(' + item.offsetTop + 'px)'
    highlight.style.height = item.offsetHeight + 'px'
    highlightPlaced = true
  }

  // menus get the up-and-down chevron of a macOS pop-up button
  document.querySelectorAll('#settings-content select').forEach(function (select) {
    var wrap = document.createElement('span')
    wrap.className = 'select-wrap'
    select.parentNode.insertBefore(wrap, select)
    wrap.appendChild(select)
    var chevron = document.createElement('span')
    chevron.className = 'i carbon:chevron-sort select-chevron'
    wrap.appendChild(chevron)
  })

  // each Advanced fold says how many rows it holds
  var folds = Array.from(document.querySelectorAll('details.advanced'))
  function countFolds () {
    folds.forEach(function (fold) {
      var n = fold.querySelectorAll('.row:not([hidden])').length
      fold.querySelector('.advanced-count').textContent = n || ''
      fold.hidden = n === 0
    })
  }
  countFolds()
  // rows filled in later by settings.js (content blocking types) count too
  setTimeout(countFolds, 300)

  // the rail: sections in blocks, with a hairline between blocks
  var lastBlock = null
  pages.forEach(function (page) {
    var block = page.getAttribute('data-block')
    if (lastBlock !== null && block !== lastBlock) {
      var rule = document.createElement('div')
      rule.className = 'rail-rule'
      nav.appendChild(rule)
    }
    lastBlock = block

    var item = document.createElement('button')
    item.className = 'rail-item'
    item.type = 'button'

    var icon = document.createElement('span')
    drawIcon(icon, page.getAttribute('data-icon'))
    item.appendChild(icon)

    var name = document.createElement('span')
    name.className = 'rail-name'
    name.textContent = l(page.getAttribute('data-title'))
    item.appendChild(name)

    var count = document.createElement('span')
    count.className = 'rail-count'
    item.appendChild(count)

    item.addEventListener('click', function () {
      find.value = ''
      show(page.getAttribute('data-page'))
    })

    nav.appendChild(item)
    navItems.set(page, item)
  })

  // the words each row can be found by: its title, the line under it, its options, and its group
  function rowWords (row) {
    if (!row.searchWords) {
      var group = row.closest('.group')
      var groupTitle = group ? group.querySelector('.group-title') : null
      row.searchWords = [row.textContent, groupTitle ? groupTitle.textContent : '']
        .concat(Array.from(row.querySelectorAll('option, label')).map(el => el.textContent))
        .join(' ').toLowerCase().replace(/\s+/g, ' ')
    }
    return row.searchWords
  }

  function setHeader (icon, title) {
    drawIcon(pageIcon, icon, 'page-icon')
    pageIcon.hidden = !icon
    pageTitle.textContent = title
  }

  // put a section on screen: everything except the rail, which moves on its own
  function swapTo (page) {
    pages.forEach(function (p) {
      p.hidden = p !== page
    })
    // undo anything a search hid or opened
    document.querySelectorAll('.find-hidden').forEach(el => el.classList.remove('find-hidden'))
    folds.forEach(function (fold) {
      if (fold.openedByFind) {
        fold.open = false
        fold.openedByFind = false
      }
    })
    setHeader(page.getAttribute('data-icon'), l(page.getAttribute('data-title')))
    document.getElementById('settings-content').scrollTop = 0
    window.scrollTo(0, 0)
  }

  /*
  Going from one section to another: the one you leave drifts away and fades, then the next
  rises into place, in the direction you moved down or up the rail. Opacity and transform only.
  A click while it's moving starts again from wherever things are.
  */
  var transition = null
  var header = document.querySelector('.page-header')
  var easeOut = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
  var easeIn = 'cubic-bezier(0.4, 0, 1, 1)'

  function show (name) {
    var page = pages.find(p => p.getAttribute('data-page') === name) || pages[0]
    var finding = document.body.classList.contains('is-finding')
    var leaving = finding ? null : pages.find(p => !p.hidden)
    var from = current
    current = page
    document.body.classList.remove('is-finding')
    noResults.hidden = true

    // the rail answers at once; its highlight glides
    pages.forEach(function (p) {
      navItems.get(p).classList.toggle('active', p === page)
      navItems.get(p).querySelector('.rail-count').textContent = ''
    })
    moveHighlight(navItems.get(page))
    if (location.hash !== '#' + page.getAttribute('data-page')) {
      history.replaceState(null, '', '#' + page.getAttribute('data-page'))
    }
    // remembered for next time Settings opens
    try {
      localStorage.setItem('settingsLastPage', page.getAttribute('data-page'))
    } catch (e) {}

    var token = {}
    transition = token
    // stop anything still moving, wherever it got to
    pages.concat(header).forEach(el => el.getAnimations().forEach(anim => anim.cancel()))

    // opening: straight to the section, no animation from another
    if (opening || !leaving || leaving === page || reduceMotion.matches || !page.animate) {
      swapTo(page)
      return
    }

    var down = pages.indexOf(page) > pages.indexOf(from || leaving)
    var away = leaving.animate([
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(' + (down ? -6 : 6) + 'px)' }
    ], { duration: 110, easing: easeIn, fill: 'forwards' })
    header.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: easeIn, fill: 'forwards' })

    away.finished.then(function () {
      if (transition !== token) {
        return
      }
      leaving.getAnimations().forEach(anim => anim.cancel())
      header.getAnimations().forEach(anim => anim.cancel())
      swapTo(page)
      page.animate([
        { opacity: 0, transform: 'translateY(' + (down ? 10 : -10) + 'px)' },
        { opacity: 1, transform: 'none' }
      ], { duration: 260, easing: easeOut })
      header.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: easeOut })
    }).catch(function () {
      // cancelled by a newer click; that one takes over
    })
  }

  function search (query) {
    var words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) {
      show(current ? current.getAttribute('data-page') : null)
      return
    }

    document.body.classList.add('is-finding')
    var total = 0

    pages.forEach(function (page) {
      var count = 0
      page.querySelectorAll('.row:not([hidden])').forEach(function (row) {
        var match = words.every(w => rowWords(row).includes(w))
        row.classList.toggle('find-hidden', !match)
        if (match) count++
      })
      // hide groups with nothing left in them, and open the folds that hold a match
      page.querySelectorAll('.group, details.advanced').forEach(function (group) {
        var any = Array.from(group.querySelectorAll('.row:not([hidden])')).some(r => !r.classList.contains('find-hidden'))
        group.classList.toggle('find-hidden', !any)
        if (group.tagName === 'DETAILS' && any && !group.open) {
          group.open = true
          group.openedByFind = true
        }
      })
      page.hidden = count === 0
      total += count

      var item = navItems.get(page)
      item.classList.remove('active')
      item.querySelector('.rail-count').textContent = count ? String(count) : ''
      item.classList.toggle('has-count', count > 0)
    })

    setHeader(null, l('ssMatching').replace('%s', query.trim()))
    moveHighlight(null)
    noResults.hidden = total > 0
  }

  find.addEventListener('input', function () {
    search(find.value)
  })

  find.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      find.value = ''
      search('')
      find.blur()
    }
  })

  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      find.focus()
      find.select()
    }
  })

  // an Advanced fold's card eases in as it opens
  folds.forEach(function (fold) {
    fold.addEventListener('toggle', function () {
      if (fold.open && !fold.openedByFind) {
        animate(fold.querySelector('.card'), [{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }], 160)
      }
    })
  })

  // the section asked for (mini://settings#privacy), else the one last open, else General
  var lastPage = null
  try {
    lastPage = localStorage.getItem('settingsLastPage')
  } catch (e) {}
  // asked to go to a section while open (Manage Extensions..., say): it goes there
  window.addEventListener('hashchange', function () {
    var name = location.hash.slice(1)
    if (name && (!current || current.getAttribute('data-page') !== name)) {
      show(name)
    }
  })
  var opening = true
  show(location.hash.slice(1) || lastPage || 'general')
  opening = false
  document.documentElement.classList.remove('settings-booting')
})()
