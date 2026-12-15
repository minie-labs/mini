var defaultKeyMap = {
  quitMin: 'mod+q',
  addTab: 'mod+t',
  addPrivateTab: 'shift+mod+p',
  duplicateTab: 'shift+mod+d',
  addTask: 'mod+n',
  addWindow: 'shift+mod+n',
  addPrivateWindow: 'alt+shift+mod+n',
  toggleTasks: 'shift+mod+e',
  goBack: 'mod+left',
  goForward: 'mod+right',
  enterEditMode: ['mod+l', 'mod+k'],
  runShortcut: 'mod+e',
  completeSearchbar: 'mod+enter',
  copyPageURL: 'shift+mod+c',
  closeTab: 'mod+w',
  restoreTab: 'shift+mod+t',
  gotoFirstTab: 'shift+mod+9',
  gotoLastTab: 'mod+9',
  addToFavorites: 'mod+d',
  showBookmarks: 'shift+mod+b',
  showDownloadsPage: 'shift+mod+j',
  bookmarksPopover: 'option+mod+b',
  extensionsPopover: 'option+mod+x',
  downloadsPopover: 'option+mod+l',
  toggleReaderView: 'shift+mod+r',
  switchToNextTab: ['option+mod+right', 'ctrl+tab', 'shift+mod+pagedown', 'shift+mod+]'],
  switchToPreviousTab: ['option+mod+left', 'shift+ctrl+tab', 'shift+mod+pageup', 'shift+mod+['],
  moveTabLeft: 'option+mod+shift+left',
  moveTabRight: 'option+mod+shift+right',
  switchToNextTask: 'mod+]',
  switchToPreviousTask: 'mod+[',
  closeAllTabs: 'option+mod+shift+n',
  closeWindow: 'shift+mod+w',
  reload: ['mod+r', 'f5'],
  reloadIgnoringCache: 'mod+f5',
  showMenu: 'ctrl+m',
  followLink: 'mod+enter',
  fillPassword: 'mod+\\',
  toggleTabAudio: 'shift+mod+m',
  showHistory: 'shift+mod+h',
  toggleSidebar: 'mod+s',
  splitView: 'option+mod+n',
  moveTabToNewWindow: 'ctrl+mod+n',
  focusLeftPane: 'ctrl+mod+left',
  focusRightPane: 'ctrl+mod+right'
}
/* Utility function to override default mapping with user settings */
function userKeyMap (settings) {
  var keyMapCopy = Object.assign({}, defaultKeyMap)
  if (settings) {
    // override the default keymap by the user defined ones
    Object.keys(keyMapCopy).forEach(function (key) {
      if (settings[key]) {
        keyMapCopy[key] = settings[key]
      }
    })
  }
  return keyMapCopy
}

// a stored combo ("shift+mod+t") as the menus write it: ⇧⌘T on a Mac, Ctrl+Shift+T elsewhere
var keySymbols = { left: '←', right: '→', up: '↑', down: '↓', enter: '↩', esc: '⎋', tab: '⇥', backspace: '⌫', delete: '⌦', pageup: '⇞', pagedown: '⇟', space: 'Space' }
function describeCombo (combo) {
  var mac = navigator.platform === 'MacIntel'
  var parts = combo.toLowerCase().split('+').map(p => p.trim()).filter(Boolean)
  var mods = { ctrl: false, option: false, shift: false, mod: false, super: false }
  var keys = []
  parts.forEach(function (p) {
    if (p === 'alt') p = 'option'
    if (p === 'command' || p === 'cmd') p = mac ? 'mod' : 'super'
    if (p === 'control') p = 'ctrl'
    if (p in mods) {
      mods[p] = true
    } else {
      keys.push(keySymbols[p] || (p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)))
    }
  })
  if (mac) {
    // the order the menus use: ⌃ ⌥ ⇧ ⌘
    return (mods.ctrl ? '⌃' : '') + (mods.option ? '⌥' : '') + (mods.shift ? '⇧' : '') + ((mods.mod || mods.super) ? '⌘' : '') + keys.join('')
  }
  var names = []
  if (mods.mod || mods.ctrl) names.push('Ctrl')
  if (mods.option) names.push('Alt')
  if (mods.shift) names.push('Shift')
  if (mods.super) names.push('Win')
  return names.concat(keys).join('+')
}

if (typeof module !== 'undefined') {
  module.exports = { defaultKeyMap, userKeyMap, describeCombo }
}
