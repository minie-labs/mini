var browserUI = require('browserUI.js')
var settings = require('util/settings/settings.js')
var keyMapModule = require('util/keyMap.js')

var addTabButton = document.getElementById('add-tab-button')

function initialize () {
  addTabButton.addEventListener('click', function (e) {
    browserUI.addBlankTab()
  })

  // the tooltip names the shortcut too ("New Tab (⌘T)"), the first one if it was given several in Settings
  var binding = keyMapModule.userKeyMap(settings.get('keyMap')).addTab
  var combo = (binding instanceof Array ? binding : String(binding || '').split(','))[0]
  if (combo && combo.trim()) {
    var label = l('newTabAction') + ' (' + keyMapModule.describeCombo(combo.trim()) + ')'
    addTabButton.title = label
    addTabButton.setAttribute('aria-label', label)
  }
}

module.exports = { initialize }
