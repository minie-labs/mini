/*
Two of Settings › Appearance › Advanced, applied as they change:

Scroll the tabs across the top (on unless turned off). Off, the row never scrolls while it can help it:
the tabs narrow together to fit, and one too narrow for three letters of its title shows its icon alone,
centred, as Search's do (its close a small disc on its corner, as in the icons-only column). Only when
even their icons can't all fit does the row scroll after all.

Back, forward, reload, bookmarks, extensions, the tasks' icons and settings, each shown or not (on unless
unticked), as in Search; their keys and menu items work either way (⌘←, ⌘→, ⌘R, ⌥⌘B, ⌥⌘X, ⇧⌘E, ⌘,), a
popover or menu opened from the keyboard pointing where its button would be (js/util/anchorRect.js).

And from Settings › Tabs › Advanced: Dim tabs that aren't loaded (on unless turned off; css/barOptions.css).

And Settings › Appearance › Advanced › Column in the page's colour (off unless turned on; css/barOptions.css): the tabs
down the side on the page's own colour, the empty page's, rather than the window's darker frame.

And Settings › Tabs › Advanced › Back, forward and reload on the left (off unless turned on;
css/barOptions.css): with the tabs across the top, those three at the bar's left end, before the tasks' icons.
*/

const settings = require('util/settings/settings.js')

// narrower than this, a tab's title can't show three letters: its icon alone
const narrowBelow = 84
const barButtons = ['back', 'forward', 'reload', 'bookmarks', 'extensions', 'tasks', 'settings']

let fitting = null

function fitTabs () {
  fitting = null
  const top = document.body.classList.contains('tabs-top')
  document.querySelectorAll('#tabs-inner > .tab-item').forEach(function (tab) {
    tab.classList.toggle('tab-narrow', top && tab.offsetWidth > 0 && tab.offsetWidth < narrowBelow)
  })
}

function fitSoon () {
  if (!fitting) fitting = requestAnimationFrame(fitTabs)
}

module.exports = {
  initialize: function () {
    settings.listen('topTabsScroll', function (value) {
      document.body.classList.toggle('tabs-squeeze', value === false)
      fitSoon()
    })
    settings.listen('tabTiles', value => document.body.classList.toggle('tab-tiles', value !== false))
    // the line under the tabs across the top (off unless turned on)
    settings.listen('tabBarLine', value => document.body.classList.toggle('no-tab-bar-line', value !== true))
    settings.listen('dimUnloadedTabs', value => document.body.classList.toggle('no-dim-unloaded', value === false))
    settings.listen('columnPageColor', value => document.body.classList.toggle('column-page-color', value === true))
    settings.listen('navButtonsLeft', value => document.body.classList.toggle('nav-buttons-left', value === true))
    barButtons.forEach(function (name) {
      const key = 'show' + name.charAt(0).toUpperCase() + name.slice(1) + 'Button'
      settings.listen(key, value => document.body.classList.toggle('hide-' + name + '-button', value === false))
    })

    // the row's width, its tabs, or the layout changing: each tab's look again
    const row = document.getElementById('tabs-inner')
    const sizes = new ResizeObserver(fitSoon)
    sizes.observe(row)
    new MutationObserver(function (changes) {
      changes.forEach(c => c.addedNodes.forEach(n => n.nodeType === 1 && sizes.observe(n)))
      fitSoon()
    }).observe(row, { childList: true })
    row.querySelectorAll('.tab-item').forEach(t => sizes.observe(t))
    new MutationObserver(fitSoon).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  }
}
