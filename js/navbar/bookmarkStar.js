const places = require('places/places.js')
const bookmarks = require('bookmarks.js')
const bookmarkEditor = require('searchbar/bookmarkEditor.js')
const searchbar = require('searchbar/searchbar.js')
const searchbarPlugins = require('searchbar/searchbarPlugins.js')

const bookmarkStar = {
  create: function () {
    const star = document.createElement('button')
    // the fine star, filled when the page is bookmarked (css/tabEditor.css, .carbon:star-filled)
    star.className = 'tab-editor-button bookmarks-button carbon:star'
    star.innerHTML = require('util/icons.js').svg('star')
    star.setAttribute('aria-pressed', false)
    star.setAttribute('title', l('addBookmark'))
    star.setAttribute('aria-label', l('addBookmark'))

    star.addEventListener('click', function (e) {
      bookmarkStar.onClick(star)
    })

    return star
  },
  onClick: function (star) {
    var tabId = star.getAttribute('data-tab')

    // the page as it's kept (none for Mini's own pages: the star isn't shown on them)
    const url = bookmarks.addressToKeep(tabs.get(tabId).url)
    if (!url) {
      return
    }

    searchbarPlugins.clearAll()

    /*
    The page bookmarked: the star (or ⌘D) takes it off again, as in other browsers, and its tags go with it
    (js/bookmarks.js, remove). Asked of the bookmarks themselves, not the star as drawn: removed from the
    bookmarks button or the Bookmarks page, the star here can still be filled.
    */
    places.getItem(url).then(function (item) {
      if (item && item.isBookmarked) {
        return bookmarks.remove(url).then(function () {
          star.classList.add('carbon:star')
          star.classList.remove('carbon:star-filled')
          star.setAttribute('aria-pressed', false)
          searchbar.showResults('')
        })
      }
      return bookmarkStar.addBookmark(star, tabId, url)
    })
  },
  addBookmark: function (star, tabId, url) {
    // the title too: in a private tab it may not have been saved yet
    return bookmarks.add(url, tabs.get(tabId).title)
    .then(function () {
      star.classList.remove('carbon:star')
      star.classList.add('carbon:star-filled')
      star.setAttribute('aria-pressed', true)

      var editorInsertionPoint = document.createElement('div')
      searchbarPlugins.getContainer('simpleBookmarkTagInput').appendChild(editorInsertionPoint)
      bookmarkEditor.show(url, editorInsertionPoint, function (newBookmark) {
        if (!newBookmark) {
          // the editor's delete: the bookmark goes (it only emptied the star before, and stayed kept)
          bookmarks.remove(url)
          star.classList.add('carbon:star')
          star.classList.remove('carbon:star-filled')
          star.setAttribute('aria-pressed', false)
          searchbar.showResults('')
          searchbar.associatedInput.focus()
        }
      }, { simplified: true, autoFocus: true })
    })
  },
  update: function (tabId, star) {
    star.setAttribute('data-tab', tabId)
    // only on a page that can be kept: not on Bookmarks, Settings or a new tab (js/bookmarks.js)
    const currentURL = bookmarks.addressToKeep(tabs.get(tabId).url)
    star.hidden = !currentURL
    if (!currentURL) {
      return
    }

    // check if the page is bookmarked or not, and update the star to match

    places.getItem(currentURL).then(function (item) {
      if (item && item.isBookmarked) {
        star.classList.remove('carbon:star')
        star.classList.add('carbon:star-filled')
        star.setAttribute('aria-pressed', true)
      } else {
        star.classList.add('carbon:star')
        star.classList.remove('carbon:star-filled')
        star.setAttribute('aria-pressed', false)
      }
    })
  }
}

searchbarPlugins.register('simpleBookmarkTagInput', {
  index: 0
})

module.exports = bookmarkStar
