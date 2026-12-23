/*
Tabs put to sleep: a tab left alone for a while (Settings › Tabs, Put tabs to sleep: on unless turned
off, after an hour unless changed) gives up its page, and the memory and work that went with it. It stays in the tab
list, dimmed as a tab not yet loaded is (Dim tabs that aren't loaded), and comes back when it's chosen:
at the same address, with its back and forward and where it was scrolled to (js/webviews.js, add).

Never put to sleep: the tab in front in any task (each window shows one; a window's tab keeps its time
from when it was last chosen, so that alone wouldn't do), the pages beside it in a Split View, a tab
playing sound, a private tab (its page is all there is of it: asleep, it would come back empty), and Mini's
own pages (Settings, History, Bookmarks, Downloads, What's New, a new tab: there's nothing to save by it).
*/
const webviews = require('webviews.js')
const splitView = require('splitView.js')
const settings = require('util/settings/settings.js')
const urlParser = require('util/urlParser.js')

const checkEvery = 60 * 1000
const perCheck = 4
let on = true
let afterMinutes = 720 // 12 hours, unless another is chosen

/*
One of Mini's own pages (Settings, History, Bookmarks, Downloads, What's New, a new tab): a mini:// page that isn't
showing a website's address in its url= (the PDF viewer and Reader View do, and they sleep). Not getSourceURL: it
turns mini://app/pages/settings/index.html into mini://settings, so a test against it never matched.
*/
function isOwnPage (url) {
  if (!urlParser.isInternalURL(url || '')) return false
  try {
    return !new URL(url).searchParams.get('url')
  } catch (e) {
    return true
  }
}

function shownTabs () {
  const shown = new Set()
  tasks.forEach(function (task) {
    const selected = task.tabs.getSelected()
    if (!selected) return
    shown.add(String(selected))
    const split = splitView.splitFor(selected, task)
    if (split) {
      split.tabs.forEach(id => shown.add(String(id)))
    }
  })
  return shown
}

function putToSleep () {
  if (!on || !afterMinutes) return
  const now = Date.now()
  const shown = shownTabs()
  const due = []
  // only this window's own tasks: each window makes and closes its own pages (another's would be told
  // nothing), and every window does this for its own
  tasks.inWindow().forEach(function (task) {
    task.tabs.forEach(function (tab) {
      if (shown.has(String(tab.id)) || tab.selected || !tab.hasWebContents || !tab.url) return
      if (tab.private || tab.hasAudio || isOwnPage(tab.url)) return
      if (now - (tab.lastActivity || now) < afterMinutes * 60 * 1000) return
      due.push(tab)
    })
  })
  // a few at a time, the longest left alone first: after the Mac has slept, every tab can be due at once,
  // and closing them all in one go would be a moment's heavy work in exchange for saving it
  due.sort((a, b) => a.lastActivity - b.lastActivity)
    .slice(0, perCheck)
    .forEach(tab => webviews.destroy(tab.id))
}

module.exports = {
  isOwnPage: isOwnPage,
  initialize: function () {
    settings.listen('tabSleep', function (value) {
      on = value !== false
    })
    settings.listen('tabSleepAfter', function (value) {
      afterMinutes = (typeof value === 'number' && value > 0) ? value : 720
      // 15 minutes, no longer offered (pages/settings): the shortest there is now
      if (afterMinutes < 30) afterMinutes = 30
    })
    setInterval(putToSleep, checkEvery)
  }
}
