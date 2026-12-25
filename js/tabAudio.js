var webviews = require('webviews.js')
var keybindings = require('keybindings.js')
var icons = require('util/icons.js')

var tabAudio = {
  getButton: function (tabId) {
    var button = document.createElement('button')
    button.className = 'tab-icon tab-audio-button'

    button.setAttribute('data-tab', tabId)
    button.setAttribute('role', 'button')

    button.addEventListener('click', function (e) {
      e.stopPropagation()
      tabAudio.toggleAudio(tabId)
    })

    tabAudio.updateButton(tabId, button)

    return button
  },
  /*
  The speaker of a tab shown as its icon alone (narrowed across the top, or the icons-only column), as
  Search's CornerSpeaker (SideIcons.swift): small, on a disc in the icon's bottom corner, while the page
  plays sound or is muted; a click mutes or unmutes it. Shown by css/layouts.css and css/barOptions.css.
  */
  getCornerButton: function (tabId) {
    var button = document.createElement('button')
    button.className = 'tab-corner-speaker'
    button.tabIndex = -1
    button.setAttribute('data-tab', tabId)
    button.addEventListener('click', function (e) {
      e.stopPropagation()
      tabAudio.toggleAudio(tabId)
    })
    tabAudio.updateButton(tabId, button)
    return button
  },
  updateButton: function (tabId, button) {
    var tab = tabs.get(tabId)
    // Mini's fine icons: the speaker, or the speaker crossed out
    var icon = tab.muted ? 'speakerMuted' : (tab.hasAudio ? 'speaker' : null)
    var buttons = button ? [button] : document.querySelectorAll('.tab-audio-button[data-tab="{id}"], .tab-corner-speaker[data-tab="{id}"]'.replace(/\{id\}/g, tabId))
    buttons.forEach(function (button) {
      button.hidden = !icon
      if (icon && button.getAttribute('data-icon') !== icon) {
        button.setAttribute('data-icon', icon)
        button.innerHTML = icons.svg(icon)
      }
      if (button.classList.contains('tab-corner-speaker')) {
        button.setAttribute('aria-label', tab.muted ? l('tabMenuUnmute') : l('tabMenuMute'))
      }
    })
  },
  toggleAudio: function (tabId) {
    var tab = tabs.get(tabId)
    // can be muted if has audio, can be unmuted if muted
    if (tab.hasAudio || tab.muted) {
      webviews.callAsync(tabId, 'setAudioMuted', !tab.muted)
      tabs.update(tabId, { muted: !tab.muted })
    }
  },
  initialize: function () {
    keybindings.defineShortcut('toggleTabAudio', function () {
      tabAudio.toggleAudio(tabs.getSelected())
    })

    webviews.bindEvent('media-started-playing', function (tabId) {
      tabs.update(tabId, { hasAudio: true })
    })
    webviews.bindEvent('media-paused', function (tabId) {
      tabs.update(tabId, { hasAudio: false })
    })
  }
}

tabAudio.initialize()

module.exports = tabAudio
