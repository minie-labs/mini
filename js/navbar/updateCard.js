/*
"Update ready" in the window, as Search has it (main/miniUpdater.js has the rest): while a downloaded update
waits, a small card at the foot of the sidebar, just above its buttons, with Restart; with the tabs across
the top, a pill at the far end of the tabs, which restarts when clicked; in the icons-only column, its
icon. With installing on its own off, it says "Update available" and Install, and once that's fetched,
"Update ready". Its × on the card or the pill (or right-click › Hide) puts it away until the next version; Settings › About ›
Show when an update is ready keeps it out of the window altogether.
*/

const remoteMenu = require('remoteMenuRenderer.js')

// a down arrow in a circle
const updateIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V16"/><path d="M8.5 12.5C8.5 12.5 11.08 16 12 16C12.92 16 15.5 12.5 15.5 12.5"/></svg>'
const closeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 18L6 6"/><path d="M18 6L6 18"/></svg>'

let card = null
let info = null

function ask (op) {
  return ipc.invoke('miniUpdate', op).catch(e => console.warn('update:', e.message))
}

// what it says, and what its button does, as the update stands; null: nothing to show
function look () {
  if (!info || !info.shown) return null
  if (info.state === 'ready') {
    return { title: l('updateReady'), button: l('updateRestart'), act: () => ask('restart') }
  }
  if (info.state === 'available') {
    return info.canReplace
      ? { title: l('updateAvailable'), button: l('updateInstall'), act: () => ask('fetch') }
      : { title: l('updateAvailable'), button: l('updateDownload'), act: () => ask('openPage') }
  }
  // asked for (Install) and coming in
  if (info.state === 'downloading' && !info.autoInstall) {
    return { title: l('updateDownloading'), button: null, act: null }
  }
  return null
}

function build () {
  card = document.createElement('div')
  card.id = 'update-card'
  card.hidden = true
  card.setAttribute('role', 'status')
  card.innerHTML =
    '<button type="button" class="update-card-main" tabindex="-1">' +
      '<span class="update-card-icon">' + updateIcon + '</span>' +
      '<span class="update-card-words"><span class="update-card-title"></span><span class="update-card-version"></span></span>' +
    '</button>' +
    '<button type="button" class="update-card-button" tabindex="-1"></button>' +
    '<button type="button" class="update-card-close" tabindex="-1">' + closeIcon + '</button>'

  // the pill (and the icon) is one button: a click there does what the card's button does
  card.querySelector('.update-card-main').addEventListener('click', function () {
    if (!card.classList.contains('as-card')) {
      const now = look()
      if (now && now.act) now.act()
    }
  })
  card.querySelector('.update-card-button').addEventListener('click', function () {
    const now = look()
    if (now && now.act) now.act()
  })
  card.querySelector('.update-card-close').title = l('updateHideTip')
  card.querySelector('.update-card-close').addEventListener('click', () => ask('hide'))
  card.addEventListener('contextmenu', function (e) {
    e.preventDefault()
    remoteMenu.open([[{ label: l('updateHide'), click: () => ask('hide') }]])
  })

  // at the foot of the column, above its buttons; across the top, at the far end of the tabs (css/updateCard.css)
  const navbar = document.getElementById('navbar')
  navbar.insertBefore(card, document.getElementById('sidebar-footer'))
}

function render () {
  const now = look()
  if (!now) {
    card.hidden = true
    return
  }
  card.hidden = false
  card.querySelector('.update-card-title').textContent = now.title
  card.querySelector('.update-card-version').textContent = info.version ? l('updateCardVersion').replace('%s', info.version) : ''
  const button = card.querySelector('.update-card-button')
  button.hidden = !now.button
  button.textContent = now.button || ''
  card.title = now.title + (info.version ? ' · ' + l('updateCardVersion').replace('%s', info.version) : '')
  card.classList.toggle('as-card', !document.body.classList.contains('tabs-top') && !document.body.classList.contains('tabs-icons'))
}

module.exports = {
  initialize: function () {
    build()
    ipc.on('updateState', function (e, state) {
      info = state
      render()
    })
    ask('state').then(function (state) {
      if (state) {
        info = state
        render()
      }
    })
    // the layout changing changes its shape
    new MutationObserver(() => card.hidden || render()).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  },
  // tests read it
  current: () => info
}
