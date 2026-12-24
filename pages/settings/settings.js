document.title = l('ssSettings')

var contentTypeBlockingContainer = document.getElementById('content-type-blocking')
var banner = document.getElementById('restart-required-banner')
var userscriptsCheckbox = document.getElementById('checkbox-userscripts')
var userscriptsShowDirectorySection = document.getElementById('userscripts-show-directory')
var separateTitlebarCheckbox = document.getElementById('checkbox-separate-titlebar')
var openTabsInForegroundCheckbox = document.getElementById('checkbox-open-tabs-in-foreground')
var autoPlayCheckbox = document.getElementById('checkbox-enable-autoplay')
var userAgentCheckbox = document.getElementById('checkbox-user-agent')
var userAgentInput = document.getElementById('input-user-agent')

// "Restart to apply": a toast, there long enough to read and then gone; another change shows it again
var bannerTimer = null
function showRestartRequiredBanner () {
  settings.set('restartNow', true)
  banner.hidden = false
  // restart the fade-in each time it's shown
  banner.classList.remove('is-showing')
  void banner.offsetWidth
  banner.classList.add('is-showing')
  // about a quarter of a second a word, and never less than three seconds
  var words = banner.textContent.trim().split(/\s+/).length
  clearTimeout(bannerTimer)
  bannerTimer = setTimeout(function () {
    banner.classList.remove('is-showing')
    banner.classList.add('is-leaving')
    setTimeout(function () {
      banner.classList.remove('is-leaving')
      banner.hidden = true
    }, 220)
  }, Math.max(3000, 1200 + words * 260))
}
settings.get('restartNow', (value) => {
  if (value === true) {
    showRestartRequiredBanner()
  }
})

/* content blocking settings */

var trackingLevelContainer = document.getElementById('tracking-level-container')
var trackingLevelOptions = Array.from(trackingLevelContainer.querySelectorAll('input[name=blockingLevel]'))
var blockingExceptionsContainer = document.getElementById('content-blocking-information')
var blockingExceptionsInput = document.getElementById('content-blocking-exceptions')
var blockedRequestCount = document.querySelector('#content-blocking-blocked-requests strong')

settings.listen('filteringBlockedCount', function (value) {
  var count = value || 0
  var valueStr
  if (count > 50000) {
    valueStr = new Intl.NumberFormat(navigator.locale, { notation: 'compact', maximumSignificantDigits: 4 }).format(count)
  } else {
    valueStr = new Intl.NumberFormat().format(count)
  }
  blockedRequestCount.textContent = valueStr
})

function updateBlockingLevelUI (level) {
  var radio = trackingLevelOptions[level]
  radio.checked = true

  // the exceptions only count while something is blocked
  blockingExceptionsContainer.hidden = (level === 0)
  // and your own filters (main/filtering.js), the same
  document.getElementById('section-custom-filters').hidden = (level === 0)
}

function changeBlockingLevelSetting (level) {
  settings.get('filtering', function (value) {
    if (!value) {
      value = {}
    }
    value.blockingLevel = level
    settings.set('filtering', value)
    updateBlockingLevelUI(level)
  })
}

function setExceptionInputSize () {
  blockingExceptionsInput.style.height = (blockingExceptionsInput.scrollHeight + 2) + 'px'
}

settings.get('filtering', function (value) {
  // migrate from old settings (<v1.9.0)
  if (value && typeof value.trackers === 'boolean') {
    if (value.trackers === true) {
      value.blockingLevel = 2
    } else if (value.trackers === false) {
      value.blockingLevel = 0
    }
    delete value.trackers
    settings.set('filtering', value)
  }

  if (value && value.blockingLevel !== undefined) {
    updateBlockingLevelUI(value.blockingLevel)
  } else {
    updateBlockingLevelUI(1)
  }

  if (value && value.exceptionDomains && value.exceptionDomains.length > 0) {
    blockingExceptionsInput.value = value.exceptionDomains.join(', ') + ', '
    setExceptionInputSize()
  }
})

trackingLevelOptions.forEach(function (item, idx) {
  item.addEventListener('change', function () {
    changeBlockingLevelSetting(idx)
  })
})

blockingExceptionsInput.addEventListener('input', function () {
  setExceptionInputSize()

  // remove protocols: exceptions are matched against hostnames, so "https://example.com" would never match
  var newValue = this.value.split(',').map(i => i.trim().replace('http://', '').replace('https://', '')).filter(i => !!i)

  settings.get('filtering', function (value) {
    if (!value) {
      value = {}
    }
    value.exceptionDomains = newValue
    settings.set('filtering', value)
  })
})

/* content type settings */

var contentTypes = {
  // humanReadableName: contentType
  scripts: 'script',
  images: 'image'
}

// used for showing localized strings
var contentTypeSettingNames = {
  scripts: 'settingsBlockScriptsToggle',
  images: 'settingsBlockImagesToggle'
}

var contentTypeIcons = {
  scripts: 'carbon:code',
  images: 'carbon:image'
}

for (var contentType in contentTypes) {
  (function (contentType) {
    settings.get('filtering', function (value) {
      // create the settings section for blocking each content type

      // a row like the others: icon, words, switch
      var section = document.createElement('div')
      section.className = 'row'

      var id = 'checkbox-block-' + contentTypes[contentType]

      var icon = document.createElement('span')
      icon.className = 'row-icon i ' + contentTypeIcons[contentType]

      var text = document.createElement('div')
      text.className = 'row-text'

      var label = document.createElement('label')
      label.className = 'row-title'
      label.setAttribute('for', id)
      label.textContent = l(contentTypeSettingNames[contentType])
      text.appendChild(label)

      var control = document.createElement('div')
      control.className = 'row-control'

      var checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.className = 'switch'
      checkbox.id = id

      if (value && value.contentTypes) {
        checkbox.checked = value.contentTypes.indexOf(contentTypes[contentType]) != -1
      }
      control.appendChild(checkbox)

      section.appendChild(icon)
      section.appendChild(text)
      section.appendChild(control)

      contentTypeBlockingContainer.appendChild(section)

      checkbox.addEventListener('change', function (e) {
        settings.get('filtering', function (value) {
          if (!value) {
            value = {}
          }
          if (!value.contentTypes) {
            value.contentTypes = []
          }

          if (e.target.checked) { // add the item to the array
            value.contentTypes.push(contentTypes[contentType])
          } else { // remove the item from the array
            var idx = value.contentTypes.indexOf(contentTypes[contentType])
            value.contentTypes.splice(idx, 1)
          }

          settings.set('filtering', value)
        })
      })
    })
  })(contentType)
}

/* the app's icon: light (the one it's built with), or dark when this is on; main/appIcon.js puts it in the Dock */

var darkAppIconCheckbox = document.getElementById('checkbox-dark-app-icon')

settings.get('appIcon', function (value) {
  darkAppIconCheckbox.checked = value === 'dark'
})

darkAppIconCheckbox.addEventListener('change', function () {
  settings.set('appIcon', this.checked ? 'dark' : 'light')
})

/* tab layout setting: a column down the left, or a row across the top */

// the hide-the-tabs row's title follows the layout (below); declared first, as the layout is read straight away
var hideTabsCheckbox = document.getElementById('checkbox-hide-tabs')
var hideTabsTitle = document.getElementById('hide-tabs-title')

function setHideTabsTitle (layout) {
  hideTabsTitle.textContent = l(layout === 'top' ? 'ssHideTabsTop' : 'ssHideTabsSide')
}


var tabLayoutRadios = Array.from(document.querySelectorAll('input[name=tabLayout]'))

// Icons only goes where the column last was, left or right (as Search keeps it): its preview too
var iconsSchematic = document.querySelector('#tab-layout-icons + label .schematic')
function showIconsSide (side) {
  iconsSchematic.classList.toggle('on-right', side === 'right')
}
settings.get('tabsIconsSide', showIconsSide)

settings.get('tabLayout', function (value) {
  var layout = ['top', 'right', 'icons'].includes(value) ? value : 'side'
  tabLayoutRadios.forEach(function (radio) {
    radio.checked = radio.value === layout
  })
  setHideTabsTitle(layout)
})

tabLayoutRadios.forEach(function (radio) {
  radio.addEventListener('change', function () {
    if (this.checked) {
      if (this.value === 'side' || this.value === 'right') {
        var side = this.value === 'right' ? 'right' : 'left'
        settings.set('tabsIconsSide', side)
        showIconsSide(side)
      }
      settings.set('tabLayout', this.value)
      setHideTabsTitle(this.value)
    }
  })
})

/*
Downloads, as Search's (main/download.js): the folder files go to (Change… asks for another), and whether to
ask where each one goes (on unless turned off; off, files go straight to the folder).
*/

var downloadFolderPath = document.getElementById('download-folder-path')
var downloadAskCheckbox = document.getElementById('checkbox-download-ask')
settings.listen('downloadFolderShown', function (value) {
  downloadFolderPath.textContent = value || '~/Downloads'
})
settings.listen('downloadAsk', function (value) {
  downloadAskCheckbox.checked = value !== false
})
downloadAskCheckbox.addEventListener('change', function () {
  settings.set('downloadAsk', this.checked)
})

// Keep downloads in the cache: off unless turned on (main/download.js, dropCachedCopy)
var downloadCacheCheckbox = document.getElementById('checkbox-download-cache')
settings.listen('downloadCache', function (value) {
  downloadCacheCheckbox.checked = value === true
})
downloadCacheCheckbox.addEventListener('change', function () {
  settings.set('downloadCache', this.checked)
})
document.getElementById('download-folder-change').addEventListener('click', function () {
  postMessage({ message: 'chooseDownloadFolder' })
})

/* Ask before closing a window with more than one tab open (main/windowManagement.js); on unless turned off */

var askBeforeClosingCheckbox = document.getElementById('checkbox-ask-before-closing')
settings.listen('askBeforeClosingWindow', function (value) {
  askBeforeClosingCheckbox.checked = value !== false
})
askBeforeClosingCheckbox.addEventListener('change', function () {
  settings.set('askBeforeClosingWindow', this.checked)
})

/*
The tabs hidden until the pointer reaches the window's edge, as in Search: the column down the left
(or the bar across the top) folded away, the page taking the whole window. mod+S does the same.
*/

/* Loading line along the page's top; the page as a card (js/navbar/loadingLine.js, js/sidebar.js) */

var loadingLineCheckbox = document.getElementById('checkbox-loading-line')
settings.listen('loadingLine', function (value) {
  loadingLineCheckbox.checked = value === true
})
loadingLineCheckbox.addEventListener('change', function () {
  settings.set('loadingLine', this.checked)
})

var pageCardRadios = Array.from(document.querySelectorAll('input[name=pageCard]'))
settings.listen('pageCard', function (value) {
  pageCardRadios.forEach(function (radio) {
    radio.checked = radio.value === (value === true ? 'card' : 'edge')
  })
})
pageCardRadios.forEach(function (radio) {
  radio.addEventListener('change', function () {
    if (this.checked) {
      settings.set('pageCard', this.value === 'card')
    }
  })
})

// kept in step while open: mod+S hides and shows them too
settings.listen('sidebarFolded', function (value) {
  hideTabsCheckbox.checked = value === true
})

hideTabsCheckbox.addEventListener('change', function () {
  settings.set('sidebarFolded', this.checked)
})

/* what tabs show beside their titles: the site's icon, a letter, or nothing */

var tabMarkRadios = Array.from(document.querySelectorAll('input[name=tabMark]'))

settings.get('tabMark', function (value) {
  var mark = (value === 'letters' || value === 'none') ? value : 'icons'
  tabMarkRadios.forEach(function (radio) {
    radio.checked = radio.value === mark
  })
})

tabMarkRadios.forEach(function (radio) {
  radio.addEventListener('change', function () {
    if (this.checked) {
      settings.set('tabMark', this.value)
    }
  })
})

/* which PDF viewer: Mini's own, or the browser's built-in one */

var pdfViewerRadios = Array.from(document.querySelectorAll('input[name=pdfViewer]'))
settings.get('pdfViewer', function (value) {
  pdfViewerRadios.forEach(function (radio) {
    radio.checked = radio.value === (value === 'builtin' ? 'builtin' : 'mini')
  })
})
pdfViewerRadios.forEach(function (radio) {
  radio.addEventListener('change', function () {
    if (this.checked) { settings.set('pdfViewer', this.value) }
  })
})

/* the PDF viewer's page counter and look: dimmed beside the page, or hidden until the pointer is near */

var pdfControlsRadios = Array.from(document.querySelectorAll('input[name=pdfControls]'))

settings.get('pdfControls', function (value) {
  pdfControlsRadios.forEach(function (radio) {
    radio.checked = radio.value === (value === 'hidden' ? 'hidden' : 'dimmed')
  })
})

pdfControlsRadios.forEach(function (radio) {
  radio.addEventListener('change', function () {
    if (this.checked) {
      settings.set('pdfControls', this.value)
    }
  })
})

/* dark mode setting */
var darkModeNever = document.getElementById('dark-mode-never')
var darkModeNight = document.getElementById('dark-mode-night')
var darkModeAlways = document.getElementById('dark-mode-always')
var darkModeSystem = document.getElementById('dark-mode-system')

// -1 - off ; 0 - auto ; 1 - on
settings.get('darkMode', function (value) {
  darkModeNever.checked = (value === -1)
  darkModeNight.checked = (value === 0)
  darkModeAlways.checked = (value === 1 || value === true)
  darkModeSystem.checked = (value === 2 || value === undefined || value === false)
})

darkModeNever.addEventListener('change', function (e) {
  if (this.checked) {
    settings.set('darkMode', -1)
  }
})
darkModeNight.addEventListener('change', function (e) {
  if (this.checked) {
    settings.set('darkMode', 0)
  }
})
darkModeAlways.addEventListener('change', function (e) {
  if (this.checked) {
    settings.set('darkMode', 1)
  }
})
darkModeSystem.addEventListener('change', function (e) {
  if (this.checked) {
    settings.set('darkMode', 2)
  }
})

/* startup settings */

var startupSettingInput = document.getElementById('startup-options')

settings.get('startupTabOption', function(value = 2) {
  startupSettingInput.value = value
})

startupSettingInput.addEventListener('change', function() {
  settings.set('startupTabOption', parseInt(this.value))
})

/* tabs put to sleep after a while (js/tabSleep.js): on unless turned off, and how long a tab is left first */

var tabSleepSwitch = document.getElementById('checkbox-tab-sleep')
var tabSleepInput = document.getElementById('tab-sleep-options')
var tabSleepAfterRow = document.getElementById('section-tab-sleep-after')

settings.get('tabSleep', function (value) {
  tabSleepSwitch.checked = value !== false
  tabSleepAfterRow.hidden = !tabSleepSwitch.checked
})

tabSleepSwitch.addEventListener('change', function () {
  settings.set('tabSleep', tabSleepSwitch.checked)
  tabSleepAfterRow.hidden = !tabSleepSwitch.checked
})

settings.get('tabSleepAfter', function (value) {
  // 15 minutes, no longer offered: the shortest there is now
  if (value === 15) value = 30
  tabSleepInput.value = [30, 60, 240, 720, 1440].includes(value) ? value : 720
})

tabSleepInput.addEventListener('change', function () {
  settings.set('tabSleepAfter', parseInt(this.value))
})

/* where a new tab goes (js/tabState/tab.js): next to the one you're on, or at the end of the line */

var newTabPositionInput = document.getElementById('new-tab-position')

// kept as a yes or no (newTabsAtEnd), so What's New can show it as a switch (and turned there, shown here)
settings.listen('newTabsAtEnd', function (value) {
  newTabPositionInput.value = value === true ? 'end' : 'next'
})

newTabPositionInput.addEventListener('change', function () {
  settings.set('newTabsAtEnd', this.value === 'end')
})

/* userscripts setting */

settings.get('userscriptsEnabled', function (value) {
  if (value === true) {
    userscriptsCheckbox.checked = true
    userscriptsShowDirectorySection.hidden = false
  }
})

userscriptsCheckbox.addEventListener('change', function (e) {
  settings.set('userscriptsEnabled', this.checked)
  userscriptsShowDirectorySection.hidden = !this.checked
})

userscriptsShowDirectorySection.getElementsByTagName('a')[0].addEventListener('click', function() {
  postMessage({ message: 'showUserscriptDirectory' })
})

/* show divider between tabs setting */

/* language setting*/

var languagePicker = document.getElementById('setting-language-picker')

for (var language in languages) { //from localization.build.js
  var item = document.createElement('option')
  item.textContent = languages[language].name
  item.value = languages[language].identifier
  languagePicker.appendChild(item)
}

languagePicker.value = getCurrentLanguage()
// a regional variant Mini has no translation for (en-GB) falls back to its language (en-US)
if (languagePicker.selectedIndex === -1) {
  var base = getCurrentLanguage().split('-')[0]
  var closest = Array.from(languagePicker.options).find(o => o.value.split('-')[0] === base)
  languagePicker.value = closest ? closest.value : 'en-US'
}

languagePicker.addEventListener('change', function () {
  settings.set('userSelectedLanguage', this.value)
  showRestartRequiredBanner()
})

/* separate titlebar setting */

settings.get('useSeparateTitlebar', function (value) {
  if (value === true) {
    separateTitlebarCheckbox.checked = true
  }
})

separateTitlebarCheckbox.addEventListener('change', function (e) {
  settings.set('useSeparateTitlebar', this.checked)
  showRestartRequiredBanner()
})

/* tabs in foreground setting */

/* the search field on an empty tab (js/navbar/tabEditor.js): on unless turned off */

var emptyTabSearchCheckbox = document.getElementById('checkbox-empty-tab-search')
settings.get('emptyTabSearch', function (value) {
  emptyTabSearchCheckbox.checked = value !== false
})
emptyTabSearchCheckbox.addEventListener('change', function () {
  settings.set('emptyTabSearch', this.checked)
})

/* Split View (js/splitView.js): on unless turned off */

var splitViewCheckbox = document.getElementById('checkbox-split-view')
settings.get('splitView', function (value) {
  splitViewCheckbox.checked = value !== false
})
splitViewCheckbox.addEventListener('change', function () {
  settings.set('splitView', this.checked)
})

// Glass tab (js/navbar/tabLens.js): the tab you're on under a pane of glass that slides to the next; off
// unless turned on, as Search's Liquid Glass tab
var glassTabsCheckbox = document.getElementById('checkbox-glass-tabs')
settings.get('glassTabs', function (value) {
  glassTabsCheckbox.checked = value === true
})
glassTabsCheckbox.addEventListener('change', function () {
  settings.set('glassTabs', this.checked)
})

var splitControlsCheckbox = document.getElementById('checkbox-split-controls')
settings.get('splitControls', function (value) {
  splitControlsCheckbox.checked = value !== false
})
splitControlsCheckbox.addEventListener('change', function () {
  settings.set('splitControls', this.checked)
})

/* address field suggestions (js/searchbar/searchbarPlugins.js), and the card showing a hovered link's address (main/miniLinkStatus.js): on unless turned off */

;[['checkbox-suggestions-on-start', 'suggestionsOnStart'], ['checkbox-suggestions-while-typing', 'suggestionsWhileTyping'], ['checkbox-link-status', 'linkStatus']].forEach(function ([id, key]) {
  var checkbox = document.getElementById(id)
  settings.get(key, function (value) {
    checkbox.checked = value !== false
  })
  checkbox.addEventListener('change', function () {
    settings.set(key, this.checked)
  })
})

/* site icons in private tabs (js/navbar/tabFavicon.js): off unless turned on, the site's letter instead */

// Privacy › Advanced: a local address over http:// counts as secure (js/webviews.js); on unless turned off
var localAddressesSecureCheckbox = document.getElementById('checkbox-local-addresses-secure')
settings.get('localAddressesSecure', function (value) {
  localAddressesSecureCheckbox.checked = value !== false
})
localAddressesSecureCheckbox.addEventListener('change', function () {
  settings.set('localAddressesSecure', this.checked)
})

var privateFaviconsCheckbox = document.getElementById('checkbox-private-favicons')
settings.get('privateFavicons', function (value) {
  privateFaviconsCheckbox.checked = value === true
})
privateFaviconsCheckbox.addEventListener('change', function () {
  settings.set('privateFavicons', this.checked)
})

/* always show the address bar (js/navbar/addressBar.js): applies at once */

var alwaysShowAddressBarCheckbox = document.getElementById('checkbox-always-show-address-bar')

settings.get('alwaysShowAddressBar', function (value) {
  alwaysShowAddressBarCheckbox.checked = value === true
})

alwaysShowAddressBarCheckbox.addEventListener('change', function () {
  settings.set('alwaysShowAddressBar', this.checked)
})

settings.get('openTabsInForeground', function (value) {
  if (value === true) {
    openTabsInForegroundCheckbox.checked = true
  }
})

openTabsInForegroundCheckbox.addEventListener('change', function (e) {
  settings.set('openTabsInForeground', this.checked)
})

/* media autoplay setting */

settings.get('enableAutoplay', function (value) {
  autoPlayCheckbox.checked = value
})

autoPlayCheckbox.addEventListener('change', function (e) {
  settings.set('enableAutoplay', this.checked)
})

/* user agent settting */

settings.get('customUserAgent', function (value) {
  if (value) {
    userAgentCheckbox.checked = true
    userAgentInput.parentNode.hidden = false
    userAgentInput.value = value
  }
})

userAgentCheckbox.addEventListener('change', function (e) {
  if (this.checked) {
    userAgentInput.parentNode.hidden = false
  } else {
    settings.set('customUserAgent', null)
    userAgentInput.parentNode.hidden = true
    showRestartRequiredBanner()
  }
})

userAgentInput.addEventListener('input', function (e) {
  const value = this.value.slice(0, 200)
  if (value !== this.value) {
    this.value = value
  }
  if (value) {
    settings.set('customUserAgent', value)
  } else {
    settings.set('customUserAgent', null)
  }
  showRestartRequiredBanner()
})

/* update notifications setting */

var updateNotificationsCheckbox = document.getElementById('checkbox-update-notifications')

settings.get('updateNotificationsEnabled', function (value) {
  if (value === false) {
    updateNotificationsCheckbox.checked = false
  } else {
    updateNotificationsCheckbox.checked = true
  }
})

updateNotificationsCheckbox.addEventListener('change', function (e) {
  settings.set('updateNotificationsEnabled', this.checked)
})

/* default search engine setting */

var searchEngineDropdown = document.getElementById('default-search-engine')
var searchEngineInput = document.getElementById('custom-search-engine')

searchEngineInput.setAttribute('placeholder', l('customSearchEngineDescription'))

settings.onLoad(function () {
  if (currentSearchEngine.custom) {
    searchEngineInput.hidden = false
    searchEngineInput.value = currentSearchEngine.searchURL
  }

  for (var searchEngine in searchEngines) {
    var item = document.createElement('option')
    item.textContent = searchEngines[searchEngine].name

    if (searchEngines[searchEngine].name == currentSearchEngine.name) {
      item.setAttribute('selected', 'true')
    }

    searchEngineDropdown.appendChild(item)
  }

  // add custom option
  item = document.createElement('option')
  item.textContent = 'custom'
  if (currentSearchEngine.custom) {
    item.setAttribute('selected', 'true')
  }
  searchEngineDropdown.appendChild(item)
})

searchEngineDropdown.addEventListener('change', function (e) {
  if (this.value === 'custom') {
    searchEngineInput.hidden = false
  } else {
    searchEngineInput.hidden = true
    settings.set('searchEngine', { name: this.value })
  }
})

searchEngineInput.addEventListener('input', function (e) {
  settings.set('searchEngine', { url: this.value })
})

/* key map settings: shortcuts in groups, like Search's Keyboard & Mouse */

// which group each command is in; anything not listed goes under Other
var keyMapGroups = [
  { title: 'ssKeysWindow', icon: 'carbon:application', actions: ['addWindow', 'addPrivateWindow', 'closeWindow', 'toggleSidebar', 'extensionsPopover', 'showMenu', 'quitMin'] },
  { title: 'ssKeysTabs', icon: 'carbon:copy', actions: ['addTab', 'addPrivateTab', 'duplicateTab', 'closeTab', 'restoreTab', 'closeAllTabs', 'switchToNextTab', 'switchToPreviousTab', 'gotoFirstTab', 'gotoLastTab', 'moveTabLeft', 'moveTabRight', 'toggleTabAudio', 'splitView', 'focusLeftPane', 'focusRightPane'] },
  { title: 'ssKeysAddress', icon: 'carbon:search', actions: ['enterEditMode', 'completeSearchbar', 'followLink', 'runShortcut', 'copyPageURL'] },
  { title: 'ssKeysPage', icon: 'carbon:document', actions: ['goBack', 'goForward', 'reload', 'reloadIgnoringCache', 'toggleReaderView', 'fillPassword'] },
  { title: 'ssKeysTasks', icon: 'carbon:grid', actions: ['addTask', 'toggleTasks', 'switchToNextTask', 'switchToPreviousTask'] },
  { title: 'ssKeysPlaces', icon: 'carbon:bookmark', actions: ['addToFavorites', 'showBookmarks', 'bookmarksPopover', 'showHistory', 'downloadsPopover', 'showDownloadsPage'] }
]

// the menu button only exists without a menu bar, so on a Mac its shortcut isn't listed at all
var keyMapHidden = navigator.platform === 'MacIntel' ? ['showMenu'] : []

function renderKeyMap (keyMapSettings) {
  var keyMap = userKeyMap(keyMapSettings)
  var container = document.getElementById('key-map-list')
  container.textContent = ''

  var listed = new Set()
  var groups = keyMapGroups.map(function (group) {
    var actions = group.actions.filter(a => a in keyMap && !keyMapHidden.includes(a))
    actions.forEach(a => listed.add(a))
    return { title: group.title, icon: group.icon, actions: actions }
  })
  var others = Object.keys(keyMap).filter(a => !listed.has(a) && !keyMapHidden.includes(a))
  if (others.length) {
    groups.push({ title: 'ssKeysOther', icon: 'carbon:keyboard', actions: others })
  }

  groups.forEach(function (group) {
    if (!group.actions.length) {
      return
    }
    var groupEl = document.createElement('div')
    groupEl.className = 'group'

    var title = document.createElement('div')
    title.className = 'group-title'
    var icon = document.createElement('span')
    icon.className = 'i ' + group.icon
    var text = document.createElement('span')
    text.textContent = l(group.title)
    title.appendChild(icon)
    title.appendChild(text)

    var card = document.createElement('ul')
    card.className = 'card'
    group.actions.forEach(function (action) {
      card.appendChild(createKeyMapListItem(action, keyMap))
    })

    groupEl.appendChild(title)
    groupEl.appendChild(card)
    container.appendChild(groupEl)
  })

  // and every other shortcut, as it stands
  var fixedNote = document.createElement('p')
  fixedNote.className = 'group-note fixed-note'
  fixedNote.textContent = l('ssShortcutsFixedNote')
  container.appendChild(fixedNote)
  renderFixedShortcuts(container)
}

/*
Every other shortcut Mini has, listed after the ones that can be changed, as Search's Keyboard & Mouse lists
all of its own: the app menu's (main/menu.js), the ones defined in code (js/defaultKeybindings.js, the find
bar, the address field's list), and what the mouse and trackpad do. Shown as they stand; they can't be
changed here. `keys`: combos as the key map writes them (a range is "mod+1", "mod+8"); `text`: words.
*/
var fixedShortcutGroups = function () {
  var mac = navigator.platform === 'MacIntel'
  return [
    {
      title: 'ssKeysFixedTabs', icon: 'carbon:copy',
      rows: [
        { label: 'ssFixed_gotoTab', range: ['mod+1', 'mod+8'] },
        mac ? { label: 'ssFixed_gotoTask', range: ['ctrl+1', 'ctrl+9'] } : null,
        { label: 'ssFixed_gotoTaskAlso', range: ['shift+option+mod+1', 'shift+option+mod+9'] }
      ]
    },
    {
      title: 'ssKeysFixedPage', icon: 'carbon:document',
      rows: [
        { label: 'ssFixed_find', keys: ['mod+f'] },
        { label: 'ssFixed_findNext', keys: ['enter'] },
        { label: 'ssFixed_findPrevious', keys: ['shift+enter'] },
        { label: 'ssFixed_print', keys: ['mod+p'] },
        { label: 'ssFixed_savePage', keys: ['shift+mod+s'] },
        { label: 'ssFixed_zoomIn', keys: ['mod+='] },
        { label: 'ssFixed_zoomOut', keys: ['mod+-'] },
        { label: 'ssFixed_actualSize', keys: ['mod+0'] },
        { label: 'ssFixed_devTools', keys: mac ? ['option+mod+i', 'f12'] : ['shift+mod+i', 'f12'] }
      ]
    },
    {
      title: 'ssKeysFixedAddress', icon: 'carbon:search',
      rows: [
        { label: 'ssFixed_suggestionNext', keys: ['down', 'tab'] },
        { label: 'ssFixed_suggestionPrevious', keys: ['up', 'shift+tab'] },
        { label: 'ssFixed_suggestionComplete', keys: ['right', 'space'] },
        { label: 'ssFixed_close', keys: ['esc'] }
      ]
    },
    {
      title: 'ssKeysFixedWindow', icon: 'carbon:application',
      rows: [
        { label: 'ssFixed_settings', keys: ['mod+,'] },
        { label: 'ssFixed_fullScreen', keys: mac ? ['ctrl+mod+f'] : ['f11'] },
        { label: 'ssFixed_minimize', keys: ['mod+m'] },
        mac ? { label: 'ssFixed_hide', keys: ['mod+h'] } : null,
        mac ? { label: 'ssFixed_hideOthers', keys: ['option+mod+h'] } : null
      ]
    },
    {
      title: 'ssKeysFixedEdit', icon: 'carbon:edit',
      rows: [
        { label: 'ssFixed_undo', keys: ['mod+z'] },
        { label: 'ssFixed_redo', keys: ['shift+mod+z'] },
        { label: 'ssFixed_cut', keys: ['mod+x'] },
        { label: 'ssFixed_copy', keys: ['mod+c'] },
        { label: 'ssFixed_paste', keys: ['mod+v'] },
        { label: 'ssFixed_pasteMatch', keys: ['shift+mod+v'] },
        { label: 'ssFixed_selectAll', keys: ['mod+a'] }
      ]
    },
    {
      title: 'ssKeysMouse', icon: 'carbon:cursor-1',
      rows: [
        { label: 'ssMouse_pickTab', text: mac ? '⌘ Click' : 'Ctrl+Click' },
        { label: 'ssMouse_pickRun', text: mac ? '⇧ Click' : 'Shift+Click' },
        { label: 'ssMouse_optionClickTab', text: mac ? '⌥ Click' : 'Alt+Click' },
        { label: 'ssMouse_dragTabToEdge', text: 'ssMouse_drag' },
        { label: 'ssMouse_middleClickTab', text: 'ssMouse_middleClick' },
        { label: 'ssMouse_rightClickTab', text: 'ssMouse_rightClick' },
        { label: 'ssMouse_dividerDoubleClick', text: 'ssMouse_doubleClick' },
        { label: 'ssMouse_clickPane', text: 'ssMouse_click' },
        { label: 'ssMouse_swipe', text: 'ssMouse_twoFingers' },
        { label: 'ssMouse_zoom', text: mac ? '⌘ Scroll' : 'Ctrl+Scroll' },
        { label: 'ssMouse_linkNewTab', text: mac ? '⌘ Click' : 'Ctrl+Click' },
        { label: 'ssMouse_columnEdge', text: 'ssMouse_drag' }
      ]
    }
  ]
}

function renderFixedShortcuts (container) {
  fixedShortcutGroups().forEach(function (group) {
    var rows = group.rows.filter(Boolean)
    var groupEl = document.createElement('div')
    groupEl.className = 'group'
    var title = document.createElement('div')
    title.className = 'group-title'
    var icon = document.createElement('span')
    icon.className = 'i ' + group.icon
    var text = document.createElement('span')
    text.textContent = l(group.title)
    title.appendChild(icon)
    title.appendChild(text)
    var card = document.createElement('ul')
    card.className = 'card'
    rows.forEach(function (row) {
      var li = document.createElement('li')
      li.className = 'row row-shortcut row-fixed'
      var label = document.createElement('span')
      label.className = 'row-title'
      label.textContent = l(row.label)
      var caps = document.createElement('span')
      caps.className = 'keycaps keycaps-fixed'
      var add = function (str) {
        var cap = document.createElement('span')
        cap.className = 'keycap'
        cap.textContent = str
        caps.appendChild(cap)
      }
      if (row.range) {
        add(describeCombo(row.range[0]))
        var dash = document.createElement('span')
        dash.className = 'keycap-more'
        dash.textContent = '–'
        caps.appendChild(dash)
        add(describeCombo(row.range[1]))
      } else if (row.keys) {
        row.keys.forEach(k => add(describeCombo(k)))
      } else {
        // words, or a string to look up
        var words = /^ss[A-Z]/.test(row.text) ? l(row.text) : row.text
        add(words)
      }
      li.appendChild(label)
      li.appendChild(caps)
      card.appendChild(li)
    })
    groupEl.appendChild(title)
    groupEl.appendChild(card)
    container.appendChild(groupEl)
  })

}

function formatCamelCase (text) {
  var result = text.replace(/([a-z])([A-Z])/g, '$1 $2')
  return result.charAt(0).toUpperCase() + result.slice(1)
}

function describeKeyValue (value) {
  var combos = value instanceof Array ? value : String(value || '').split(',')
  return combos.map(c => c.trim()).filter(Boolean).map(describeCombo)
}

function createKeyMapListItem (action, keyMap) {
  var li = document.createElement('li')
  var label = document.createElement('label')
  var keys = document.createElement('button')
  var input = document.createElement('input')
  li.className = 'row row-shortcut'
  label.className = 'row-title'
  var name = l('ssKey_' + action)
  label.innerText = (name && name !== 'ssKey_' + action) ? name : formatCamelCase(action)
  label.htmlFor = action

  // at rest: the keys as keycaps; clicked: the text to edit
  keys.type = 'button'
  keys.className = 'keycaps'
  function showKeys (value) {
    keys.textContent = ''
    var described = describeKeyValue(value)
    if (!described.length) {
      var none = document.createElement('span')
      none.className = 'keycap keycap-none'
      none.textContent = '—'
      keys.appendChild(none)
    }
    // two at most; the rest are counted, and all of them are in the tooltip
    described.slice(0, 2).forEach(function (text) {
      var cap = document.createElement('span')
      cap.className = 'keycap'
      cap.textContent = text
      keys.appendChild(cap)
    })
    if (described.length > 2) {
      var more = document.createElement('span')
      more.className = 'keycap-more'
      more.textContent = '+' + (described.length - 2)
      keys.appendChild(more)
    }
    keys.title = described.join('   ')
  }
  showKeys(keyMap[action])

  input.type = 'text'
  input.id = input.name = action
  input.spellcheck = false
  input.hidden = true
  input.value = formatKeyValue(keyMap[action])
  input.addEventListener('input', onKeyMapChange)

  keys.addEventListener('click', function () {
    keys.hidden = true
    input.hidden = false
    input.focus()
    input.select()
  })
  function finishEditing () {
    if (input.hidden) {
      return
    }
    input.hidden = true
    keys.hidden = false
    // empty means the default again
    showKeys(input.value.trim() ? parseKeyInput(input.value) : defaultKeyMap[action])
  }
  input.addEventListener('blur', finishEditing)
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault()
      input.blur()
    }
  })

  li.appendChild(label)
  li.appendChild(keys)
  li.appendChild(input)

  return li
}

// after everything above is defined: settings.get can call back at once
settings.get('keyMap', renderKeyMap)

// General > Reset All Settings: asked first, then Mini starts again with every preference as it comes
document.getElementById('reset-all-settings').addEventListener('click', function () {
  settings.reset()
})

document.getElementById('key-map-reset').addEventListener('click', function () {
  settings.set('keyMap', {})
  renderKeyMap({})
  showRestartRequiredBanner()
})

function formatKeyValue (value) {
  // multiple shortcuts should be separated by commas
  if (value instanceof Array) {
    value = value.join(', ')
  }
  // use either command or ctrl depending on the platform
  if (navigator.platform === 'MacIntel') {
    value = value.replace(/\bmod\b/g, 'command')
  } else {
    value = value.replace(/\bmod\b/g, 'ctrl')
    value = value.replace(/\boption\b/g, 'alt')
  }
  if (navigator.platform === 'Win32') {
    value = value.replace(/\bsuper\b/g, 'win')
  }
  return value
}

function parseKeyInput (input) {
  // input may be a single mapping or multiple mappings comma separated.
  var parsed = input.toLowerCase().split(',')
  parsed = parsed.map(function (e) { return e.trim() })
  // Remove empty
  parsed = parsed.filter(Boolean)
  // convert key names back to generic equivalents
  parsed = parsed.map(function (e) {
    if (navigator.platform === 'MacIntel') {
      e = e.replace(/\b(command)|(cmd)\b/g, 'mod')
    } else {
      e = e.replace(/\b(control)|(ctrl)\b/g, 'mod')
      e = e.replace(/\balt\b/g, 'option')
      e = e.replace(/\bwin\b/g, 'super')
    }
    return e
  })
  return parsed.length > 1 ? parsed : parsed[0]
}

function onKeyMapChange (e) {
  var action = this.name
  var newValue = this.value

  settings.get('keyMap', function (keyMapSettings) {
    if (!keyMapSettings) {
      keyMapSettings = {}
    }

    keyMapSettings[action] = parseKeyInput(newValue)
    settings.set('keyMap', keyMapSettings)
    showRestartRequiredBanner()
  })
}

/* Password auto-fill settings  */

var passwordManagersDropdown = document.getElementById('selected-password-manager')
for (var manager in passwordManagers) {
  var item = document.createElement('option')
  item.textContent = passwordManagers[manager].name
  passwordManagersDropdown.appendChild(item)
}

settings.listen('passwordManager', function (value) {
  passwordManagersDropdown.value = currentPasswordManager.name
})

passwordManagersDropdown.addEventListener('change', function (e) {
  if (this.value === 'none') {
    settings.set('passwordManager', { name: 'none' })
  } else {
    settings.set('passwordManager', { name: this.value })
  }
})

var keychainViewLink = document.getElementById('keychain-view-link')

keychainViewLink.addEventListener('click', function () {
  postMessage({ message: 'showCredentialList' })
})

settings.listen('passwordManager', function (value) {
  keychainViewLink.hidden = !(currentPasswordManager.name === 'Built-in password manager')
  // Touch ID before filling: Mini's own passwords, on a Mac (main/keychainService.js)
  document.getElementById('section-ask-before-filling').hidden = keychainViewLink.hidden || !navigator.platform.startsWith('Mac')
  document.getElementById('section-delete-all-passwords').hidden = keychainViewLink.hidden
})

// Delete All…: Mini asks (its dialog, then Touch ID) before anything goes (main/keychainService.js)
document.getElementById('delete-all-passwords').addEventListener('click', function () {
  postMessage({ message: 'deleteAllPasswords' })
})
// Delete All… passkeys: the same, for this Mac's passkeys alone (main/miniPasskeys.js)
document.getElementById('delete-all-passkeys').addEventListener('click', function () {
  postMessage({ message: 'deleteAllPasskeys' })
})
bindSwitch('checkbox-ask-before-filling', 'passwordsAskBeforeFilling', false)

/* proxy settings */

const proxyTypeInput = document.getElementById('selected-proxy-type')
const proxyInputs = Array.from(document.querySelectorAll('#proxy-settings-container input'))

const toggleProxyOptions = proxyType => {
  document.getElementById('manual-proxy-section').hidden = proxyType != 1
  document.getElementById('pac-option').hidden = proxyType != 2
}

const setProxy = (key, value) => {
  settings.get('proxy', (proxy = {}) => {
    proxy[key] = value
    settings.set('proxy', proxy)
  })
}

settings.get('proxy', (proxy = {}) => {
  toggleProxyOptions(proxy.type)

  proxyTypeInput.options.selectedIndex = proxy.type || 0
  proxyInputs.forEach(item => item.value = proxy[item.name] || '')
})

proxyTypeInput.addEventListener('change', e => {
  const proxyType = e.target.options.selectedIndex
  setProxy('type', proxyType)
  toggleProxyOptions(proxyType)
})

proxyInputs.forEach(item => item.addEventListener('change', e => setProxy(e.target.name, e.target.value)))

/*
Settings › Appearance › Advanced: Scroll the tabs across the top (on unless turned off), and which of back,
forward, reload and bookmarks the bar shows (each on unless unticked; js/navbar/barOptions.js).
Settings › Tabs › Advanced: Dim tabs that aren't loaded (on unless turned off; js/navbar/barOptions.js).
*/
function bindSwitch (id, key, onByDefault) {
  const box = document.getElementById(id)
  if (!box) return
  settings.get(key, value => { box.checked = onByDefault ? value !== false : value === true })
  box.addEventListener('change', () => settings.set(key, box.checked))
}
bindSwitch('checkbox-top-tabs-scroll', 'topTabsScroll', true)
bindSwitch('checkbox-tab-tiles', 'tabTiles', true)
bindSwitch('checkbox-tab-bar-line', 'tabBarLine', false)
bindSwitch('checkbox-column-color', 'columnPageColor', false)
bindSwitch('checkbox-nav-buttons-left', 'navButtonsLeft', false)
bindSwitch('checkbox-dim-unloaded', 'dimUnloadedTabs', true)
bindSwitch('checkbox-extension-pin-cap', 'extensionsPinCap', true)
document.querySelectorAll('#bar-buttons input[data-setting]').forEach(function (box) {
  const key = box.dataset.setting
  // on unless unticked, but for those off unless ticked (data-default="off": Downloads, kept in the bar)
  const offByDefault = box.dataset.default === 'off'
  settings.get(key, value => { box.checked = offByDefault ? value === true : value !== false })
  box.addEventListener('change', () => settings.set(key, box.checked))
})

/*
Settings › Browsing › Custom bangs, as Min's (https://github.com/minbrowser/min/wiki#custom-bangs): a phrase
to type in the address field (!wiki), what it's for, and the address it opens, with %s standing for the
words typed after it (!wiki moon opens …?search=moon). Kept in the customBangs setting as
[{ phrase, snippet, redirect }]; js/searchbar/userBangs.js makes them bangs.
*/
;(function () {
  const addButton = document.getElementById('custom-bang-add')
  const form = document.getElementById('custom-bang-form')
  const phraseInput = document.getElementById('custom-bang-phrase')
  const snippetInput = document.getElementById('custom-bang-snippet')
  const redirectInput = document.getElementById('custom-bang-redirect')
  const errorLine = document.getElementById('custom-bang-error')
  const list = document.getElementById('custom-bang-list')
  if (!form || !list) return

  phraseInput.placeholder = l('ssCustomBangPhrase')
  snippetInput.placeholder = l('ssCustomBangSnippet')
  redirectInput.placeholder = l('ssCustomBangRedirect')

  let bangs = []
  let editing = -1 // the one the form is changing, or -1 for a new one

  // "wiki", "!Wiki ", "!!wiki" -> "!wiki"
  function normalizePhrase (text) {
    const word = text.trim().replace(/^!+/, '').split(/\s+/)[0].toLowerCase()
    return word ? '!' + word : ''
  }

  function validRedirect (text) {
    try {
      const u = new URL(text.replace(/%s/g, 'x'))
      return ['http:', 'https:', 'mini:', 'file:'].includes(u.protocol)
    } catch (e) {
      return false
    }
  }

  function save () {
    settings.set('customBangs', bangs)
    render()
  }

  function showForm (index) {
    editing = index
    const bang = bangs[index] || { phrase: '', snippet: '', redirect: '' }
    phraseInput.value = bang.phrase
    snippetInput.value = bang.snippet || ''
    redirectInput.value = bang.redirect
    errorLine.hidden = true
    form.hidden = false
    addButton.hidden = true
    phraseInput.focus()
  }

  function hideForm () {
    form.hidden = true
    addButton.hidden = false
    editing = -1
  }

  function pill (text, onClick, danger) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'pill-button' + (danger ? ' danger' : '')
    b.textContent = text
    b.addEventListener('click', onClick)
    return b
  }

  function render () {
    list.textContent = ''
    bangs.forEach(function (bang, index) {
      const row = document.createElement('div')
      row.className = 'row custom-bang-row'

      const icon = document.createElement('span')
      icon.className = 'row-icon i carbon:terminal'

      const text = document.createElement('div')
      text.className = 'row-text'
      const title = document.createElement('div')
      title.className = 'row-title'
      title.textContent = bang.phrase + (bang.snippet ? ' — ' + bang.snippet : '')
      const sub = document.createElement('div')
      sub.className = 'row-sub custom-bang-url'
      sub.textContent = bang.redirect
      text.append(title, sub)

      const control = document.createElement('div')
      control.className = 'row-control custom-bang-controls'
      control.append(
        pill(l('ssCustomBangEdit'), () => showForm(index)),
        pill(l('ssCustomBangRemove'), function () {
          bangs.splice(index, 1)
          hideForm()
          save()
        }, true)
      )

      row.append(icon, text, control)
      list.appendChild(row)
    })
  }

  addButton.addEventListener('click', () => showForm(-1))
  document.getElementById('custom-bang-cancel').addEventListener('click', hideForm)
  form.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hideForm()
  })

  form.addEventListener('submit', function (e) {
    e.preventDefault()
    const phrase = normalizePhrase(phraseInput.value)
    const redirect = redirectInput.value.trim()
    let problem = null
    if (!phrase) {
      problem = l('ssCustomBangNeedsPhrase')
    } else if (bangs.some((b, i) => i !== editing && b.phrase === phrase)) {
      problem = l('ssCustomBangTaken').replace('%s', phrase)
    } else if (!validRedirect(redirect)) {
      problem = l('ssCustomBangNeedsURL')
    }
    if (problem) {
      errorLine.textContent = problem
      errorLine.hidden = false
      return
    }
    const bang = { phrase: phrase, snippet: snippetInput.value.trim(), redirect: redirect }
    if (editing >= 0) {
      bangs[editing] = bang
    } else {
      bangs.push(bang)
    }
    hideForm()
    save()
  })

  settings.get('customBangs', function (value) {
    bangs = Array.isArray(value) ? value.filter(b => b && b.phrase && b.redirect) : []
    render()
  })
})()

/*
Settings › Privacy › Content blocking › Custom filters: customFilters.txt in Mini's data folder, your own
Adblock Plus filters (main/filtering.js). Edit… makes it (with notes on how to write them) and opens it in your
text editor; Show in Finder shows where it is. What's in it is told here as it's saved: it applies at once.
*/
;(function () {
  const status = document.getElementById('custom-filters-status')
  const openButton = document.getElementById('custom-filters-open')
  const revealButton = document.getElementById('custom-filters-reveal')
  if (!status) return

  if (!navigator.platform.startsWith('Mac')) {
    revealButton.textContent = l('ssCustomFiltersRevealFolder')
  }

  function count (n, one, many) {
    return l(n === 1 ? one : many).replace('%n', new Intl.NumberFormat().format(n))
  }

  settings.listen('customFiltersInfo', function (info) {
    const exists = !!(info && info.exists)
    openButton.textContent = l(exists ? 'ssCustomFiltersEdit' : 'ssCustomFiltersCreate')
    revealButton.hidden = !exists
    if (!exists) {
      status.textContent = l('ssCustomFiltersNone')
    } else if (!info.rules) {
      status.textContent = l('ssCustomFiltersEmpty')
    } else {
      const parts = []
      if (info.blocking) parts.push(count(info.blocking, 'ssCustomFiltersBlockingOne', 'ssCustomFiltersBlockingMany'))
      if (info.hiding) parts.push(count(info.hiding, 'ssCustomFiltersHidingOne', 'ssCustomFiltersHidingMany'))
      status.textContent = parts.join(' · ') + ' — ' + l('ssCustomFiltersLive')
    }
  })

  openButton.addEventListener('click', () => postMessage({ message: 'customFilters', action: 'open' }))
  revealButton.addEventListener('click', () => postMessage({ message: 'customFilters', action: 'reveal' }))
})()
