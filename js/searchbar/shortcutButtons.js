/*
History, bookmarks, and every command: three buttons at the far end of the address field (after the
bookmark star and content blocking, on a page), as the field's own tools rather than a row under the
suggestions. A click fills in the command and shows what it finds.
*/

const searchbar = require('searchbar/searchbar.js')
const icons = require('util/icons.js')

const shortcuts = [
  { icon: 'history', label: 'searchHistory', text: '!history ' },
  { icon: 'bookmark', label: 'searchBookmarks', text: '!bookmarks ' },
  { icon: 'moreDots', label: 'showMoreBangs', text: '!' }
]

function initialize () {
  const field = document.getElementById('tab-editor')
  const input = document.getElementById('tab-editor-input')

  shortcuts.forEach(function (shortcut) {
    const button = document.createElement('button')
    button.className = 'tab-editor-button tab-editor-shortcut'
    button.innerHTML = icons.svg(shortcut.icon)
    button.title = l(shortcut.label)
    button.setAttribute('aria-label', l(shortcut.label))
    button.tabIndex = -1
    button.addEventListener('click', function () {
      input.value = shortcut.text
      input.focus()
      searchbar.showResults(shortcut.text)
    })
    field.appendChild(button)
  })
}

module.exports = { initialize }
