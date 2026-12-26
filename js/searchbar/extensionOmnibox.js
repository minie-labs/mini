/*
An extension's keyword in the address field (chrome.omnibox: main/extensionSystem.js), as in Chrome: its
keyword and a space, and what's typed after goes to the extension, its suggestions under the field; Return, or
one chosen, is the extension's to act on (omnibox.onInputEntered).
*/
const { ipcRenderer } = require('electron')
const tabEditor = require('navbar/tabEditor.js')
const searchbarPlugins = require('searchbar/searchbarPlugins.js')

let keywords = [] // { id, keyword, name, icon }
let fetched = 0
let active = null // the extension whose keyword is being typed
let asked = 0

function refresh () {
  if (Date.now() - fetched < 3000) return
  fetched = Date.now()
  ipcRenderer.invoke('miniOmnibox', 'keywords').then(list => { keywords = Array.isArray(list) ? list : [] }, () => {})
}

// the extension a text is for, and what follows its keyword
function parse (text) {
  const m = /^(\S+)\s(.*)$/s.exec(text || '')
  if (!m) return null
  const found = keywords.find(k => k.keyword === m[1].toLowerCase())
  return found ? { extension: found, text: m[2] } : null
}

// an omnibox description is Chrome's little markup (<match>, <dim>, <url>): its words alone
function plainText (description) {
  return String(description || '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}

function enter (id, text) {
  tabEditor.hide()
  ipcRenderer.invoke('miniOmnibox', 'entered', id, text).catch(() => {})
  active = null
}

function leave () {
  if (active) ipcRenderer.invoke('miniOmnibox', 'cancelled', active).catch(() => {})
  active = null
}

function showResults (text) {
  const parsed = parse(text)
  if (!parsed) return
  const { extension } = parsed
  if (active !== extension.id) {
    leave()
    active = extension.id
    ipcRenderer.invoke('miniOmnibox', 'started', extension.id).catch(() => {})
  }
  const asking = ++asked
  searchbarPlugins.reset('extensionOmnibox')
  searchbarPlugins.addResult('extensionOmnibox', {
    title: extension.name,
    secondaryText: parsed.text,
    iconImage: extension.icon || undefined,
    icon: extension.icon ? undefined : 'carbon:application',
    click: () => enter(extension.id, parsed.text)
  }, { allowDuplicates: true })
  ipcRenderer.invoke('miniOmnibox', 'changed', extension.id, parsed.text).then(function (result) {
    if (asking !== asked || !result) return
    searchbarPlugins.reset('extensionOmnibox')
    searchbarPlugins.addResult('extensionOmnibox', {
      title: extension.name,
      secondaryText: result.defaultSuggestion ? plainText(result.defaultSuggestion).replace(/%s/g, parsed.text) : parsed.text,
      iconImage: extension.icon || undefined,
      icon: extension.icon ? undefined : 'carbon:application',
      click: () => enter(extension.id, parsed.text)
    }, { allowDuplicates: true })
    for (const suggestion of result.suggestions || []) {
      if (!suggestion || typeof suggestion.content !== 'string') continue
      searchbarPlugins.addResult('extensionOmnibox', {
        title: plainText(suggestion.description) || suggestion.content,
        icon: 'carbon:search',
        click: () => enter(extension.id, suggestion.content)
      }, { allowDuplicates: true })
    }
  }, () => {})
}

function initialize () {
  refresh()
  searchbarPlugins.register('extensionOmnibox', {
    index: 0,
    trigger: function (text) {
      refresh()
      const matched = !!parse(text)
      if (!matched) leave()
      return matched
    },
    showResults
  })
  searchbarPlugins.registerURLHandler(function (text) {
    const parsed = parse(text)
    if (!parsed) return false
    enter(parsed.extension.id, parsed.text)
    return true
  })
}

module.exports = { initialize }
