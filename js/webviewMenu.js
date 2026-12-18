
const webviews = require('webviews.js')
const browserUI = require('browserUI.js')
const searchEngine = require('util/searchEngine.js')
const userscripts = require('userscripts.js')
const settings = require('util/settings/settings.js')
const pageTranslations = require('pageTranslations.js')
const PasswordManagers = require('passwordManager/passwordManager.js')

const remoteMenu = require('remoteMenuRenderer.js')

const webviewMenu = {
  menuData: null,
  // the selection as the menu names it: one line, cut short past 22 characters
  shortSelection: function (text) {
    const one = text.trim().replace(/\s+/g, ' ')
    return one.length > 22 ? one.slice(0, 21).trimEnd() + '…' : one
  },
  showMenu: function (data, extraData) { // data comes from a context-menu event
    var currentTab = tabs.get(tabs.getSelected())

    var menuSections = []

    /* Look Up: macOS's own dictionary panel for the selected word or phrase (as Safari's, and Search's) */

    if (window.platformType === 'mac' && data.selectionText && data.selectionText.trim()) {
      menuSections.push([
        {
          label: l('lookUp').replace('%s', webviewMenu.shortSelection(data.selectionText)),
          click: function () {
            webviews.callAsync(tabs.getSelected(), 'showDefinitionForSelection')
          }
        }
      ])
    }

    const openInBackground = !settings.get('openTabsInForeground')

    /* Picture in Picture: after the link's items (a video on YouTube is in a link: Open in New Tab first) */

    // a video under the pointer: on the page, or in a frame inside it (the menu's own params say so)
    var pictureInPictureSection = null
    if (extraData.hasVideo || data.mediaType === 'video') {
      pictureInPictureSection = [
        {
          label: l('pictureInPicture'),
          click: function () {
            // the main process runs it as a click would (main/viewManager.js)
            ipc.send('pictureInPicture', { id: tabs.getSelected(), x: data.x, y: data.y })
          }
        }
      ]
    }

    /* Spellcheck */

    if (data.misspelledWord) {
      var suggestionEntries = data.dictionarySuggestions.slice(0, 3).map(function (suggestion) {
        return {
          label: suggestion,
          click: function () {
            webviews.callAsync(tabs.getSelected(), 'replaceMisspelling', suggestion)
          }
        }
      })

      // https://www.electronjs.org/docs/api/session#sesaddwordtospellcheckerdictionaryword
      // "This API will not work on non-persistent (in-memory) sessions"
      if (!currentTab.private) {
        suggestionEntries.push({
          label: l('addToDictionary'),
          click: function () {
            ipc.invoke('addWordToSpellCheckerDictionary', data.misspelledWord)
          }
        })
      }

      if (suggestionEntries.length > 0) {
        menuSections.push(suggestionEntries)
      }
    }

    /* links */

    var link = data.linkURL

    // show link items for embedded frames, but not the top-level page (which will also be listed as a frameURL)
    if (!link && data.frameURL && data.frameURL !== currentTab.url) {
      link = data.frameURL
    }

    if (link === 'about:srcdoc') {
      /* srcdoc is used in reader view, but it can't actually be opened anywhere outside of the reader page */
      link = null
    }

    if (link) {
      var linkActions = [
        {
          label: (link.length > 60) ? link.substring(0, 60) + '...' : link,
          enabled: false
        }
      ]

      if (!currentTab.private) {
        linkActions.push({
          label: l('openInNewTab'),
          click: function () {
            browserUI.addTab(tabs.add({ url: link }), { enterEditMode: false, openInBackground: openInBackground })
          }
        })
      }

      linkActions.push({
        label: l('openInNewPrivateTab'),
        click: function () {
          browserUI.addTab(tabs.add({ url: link, private: true }), { enterEditMode: false, openInBackground: openInBackground })
        }
      })

      if (require('qrCode.js').can(link)) {
        linkActions.push({
          label: l('qrCodeForLink'),
          click: () => setTimeout(() => require('qrCode.js').show(link), 0)
        })
      }

      linkActions.push({
        label: l('saveLinkAs'),
        click: function () {
          webviews.callAsync(tabs.getSelected(), 'downloadURL', [link])
        }
      })

      menuSections.push(linkActions)
    }

    if (pictureInPictureSection) {
      menuSections.push(pictureInPictureSection)
    }

    /* images */

    var mediaURL = data.srcURL

    // a picture's menu is Brave's, with View Image first: Open Image in New Tab, Save Image As…, Copy Image,
    // Copy Image Address, Copy Text from Image, Create QR Code for This Image, then Block Element and Inspect Element
    const isImage = !!(mediaURL && data.mediaType === 'image')

    if (isImage) {
      var imageActions = []

      // View Image: a picture on a page, in this tab; not the picture the tab already shows on its own
      if (mediaURL !== currentTab.url) {
        imageActions.push({
          label: l('viewImage'),
          click: function () {
            webviews.update(tabs.getSelected(), mediaURL)
          }
        })
      }

      imageActions.push({
        label: l('openImageInNewTab'),
        click: function () {
          browserUI.addTab(tabs.add({ url: mediaURL, private: currentTab.private }), { enterEditMode: false, openInBackground: openInBackground })
        }
      })

      imageActions.push({
        label: l('saveImageAs'),
        click: function () {
          webviews.callAsync(tabs.getSelected(), 'downloadURL', [mediaURL])
        }
      })

      // the rest as Brave's: Copy Image, Copy Image Address, Copy Text from Image, Create QR Code for This Image
      imageActions.push({
        label: l('copyImage'),
        click: function () {
          webviews.callAsync(tabs.getSelected(), 'copyImageAt', [data.x, data.y])
        }
      })

      if (!mediaURL.startsWith('blob:')) {
        imageActions.push({
          label: l('copyImageAddress'),
          click: function () {
            ipc.send('clipboardWriteItem', { 'text/plain': mediaURL })
          }
        })
      }

      // macOS reads the words in the picture (main/miniImageText.js)
      if (window.platformType === 'mac') {
        const tabId = tabs.getSelected()
        imageActions.push({
          label: l('copyTextFromImage'),
          click: function () {
            ipc.send('copyTextFromImage', { tabId: tabId, x: data.x, y: data.y })
          }
        })
      }

      if (require('qrCode.js').can(mediaURL)) {
        imageActions.push({
          label: l('qrCodeForImage'),
          click: () => setTimeout(() => require('qrCode.js').show(mediaURL), 0)
        })
      }

      menuSections.push(imageActions)
    }

    /* selected text */

    var selection = data.selectionText

    if (selection) {
      var textActions = [
        {
          label: l('searchWith').replace('%s', searchEngine.getCurrent().name),
          click: function () {
            var newTab = tabs.add({
              url: searchEngine.getCurrent().searchURL.replace('%s', encodeURIComponent(selection)),
              private: currentTab.private
            })
            browserUI.addTab(newTab, {
              enterEditMode: false,
              openInBackground: false
            })
          }
        }
      ]
      menuSections.push(textActions)
    }

    var clipboardActions = []

    // a picture's Copy Image is with its other items, above
    if (selection) {
      clipboardActions.push({
        label: l('copy'),
        click: function () {
          webviews.callAsync(tabs.getSelected(), 'copy')
        }
      })
    }

    if (data.editFlags && data.editFlags.canPaste) {
      clipboardActions.push({
        label: l('paste'),
        click: function () {
          webviews.callAsync(tabs.getSelected(), 'paste')
        }
      })
    }

    if (data.editFlags && data.editFlags.canPaste) {
      clipboardActions.push({
        label: l('pasteAndMatchStyle'),
        click: function () {
          webviews.callAsync(tabs.getSelected(), 'pasteAndMatchStyle')
        }
      })
    }

    // a picture's address is Copy Image Address, above
    if (link || (mediaURL && data.mediaType !== 'image' && !mediaURL.startsWith('blob:'))) {
      if (link && link.startsWith('mailto:')) {
        var ematch = link.match(/(?<=mailto:)[^\?]+/)
        if (ematch) {
          clipboardActions.push({
            label: l('copyEmailAddress'),
            click: function () {
              ipc.send('clipboardWriteItem', {
                'text/plain': ematch[0]
              })
            }
          })
        }
      } else {
        clipboardActions.push({
          label: l('copyLink'),
          click: function () {
            ipc.send('clipboardWriteItem', {
              'text/plain': link || mediaURL
            })
          }
        })
      }
    }

    if (clipboardActions.length !== 0) {
      menuSections.push(clipboardActions)
    }

    if (data.formControlType === 'input-password' && PasswordManagers.getActivePasswordManager()?.saveCredential) {
      menuSections.push([
        {
          label: l('generatePassword'),
          click: function () {
            webviews.callAsync(tabs.getSelected(), 'send', ['generate-password', { x: data.x, y: data.y }])
          }
        }
      ])
    }

    var navigationActions = [
      {
        label: l('goBack'),
        click: function () {
          try {
            webviews.goBackIgnoringRedirects(tabs.getSelected())
          } catch (e) { }
        }
      },
      {
        label: l('goForward'),
        click: function () {
          try {
            webviews.callAsync(tabs.getSelected(), 'goForward')
          } catch (e) { }
        }
      }
    ]

    // Create QR Code for This Page: on the page itself, not a link or a picture on it
    if (!link && !mediaURL && require('qrCode.js').can(currentTab.url)) {
      navigationActions.push({
        label: l('qrCodeForPage'),
        click: () => setTimeout(() => require('qrCode.js').forTab(currentTab.id), 0)
      })
    }

    if (!isImage) {
      menuSections.push(navigationActions)
    }

    /* extensions' items (chrome.contextMenus) */

    if (extraData.extensionItems && extraData.extensionItems.length) {
      const toMenu = items => items.map(function (item) {
        if (item.type === 'separator') return { type: 'separator' }
        const entry = { label: item.label, enabled: item.enabled }
        if (item.type) {
          entry.type = item.type
          entry.checked = item.checked
        }
        if (item.submenu) {
          entry.submenu = toMenu(item.submenu)
        } else {
          entry.click = () => ipc.send('miniExtensionsMenuPick', item.key)
        }
        return entry
      })
      menuSections.push(toMenu(extraData.extensionItems))
    }

    /* block element, inspect element */
    const pageActions = []

    // Block Element: hides what was pressed on, and keeps it hidden on the site, as a rule in your custom filters
    // (js/preload/default.js picks it out; main/filtering.js writes the rule)
    if (/^https?:\/\//i.test(currentTab.url || '')) {
      pageActions.push({
        label: l('blockElement'),
        click: function () {
          webviews.callAsync(tabs.getSelected(), 'send', ['blockElement', { x: data.x || 0, y: data.y || 0, image: data.mediaType === 'image' }])
        }
      })
    }

    pageActions.push({
      label: l('inspectElement'),
      click: function () {
        webviews.callAsync(tabs.getSelected(), 'inspectElement', [data.x || 0, data.y || 0])
      }
    })

    menuSections.push(pageActions)

    /* Userscripts */

    var contextMenuScripts = userscripts.getMatchingScripts(tabs.get(tabs.getSelected()).url).filter(function (script) {
      if (script.options['run-at'] && script.options['run-at'].includes('context-menu')) {
        return true
      }
    })

    if (contextMenuScripts.length > 0) {
      var scriptActions = [
        {
          label: l('runUserscript'),
          enabled: false
        }
      ]
      contextMenuScripts.forEach(function (script) {
        scriptActions.push({
          label: script.name,
          click: function () {
            userscripts.runScript(tabs.getSelected(), script)
          }
        })
      })
      menuSections.push(scriptActions)
    }

    var translateMenu = {
      label: l('translatePage'),
      submenu: []
    }

    const translateLangList = pageTranslations.getLanguageList()

    translateLangList[0].forEach(function (language) {
      translateMenu.submenu.push({
        label: language.name,
        click: function () {
          pageTranslations.translateInto(tabs.getSelected(), language.code)
        }
      })
    })

    if (translateLangList[1].length > 0) {
      translateMenu.submenu.push({
        type: 'separator'
      })
      translateLangList[1].forEach(function (language) {
        translateMenu.submenu.push({
          label: language.name,
          click: function () {
            pageTranslations.translateInto(tabs.getSelected(), language.code)
          }
        })
      })
    }

    translateMenu.submenu.push({
      type: 'separator'
    })

    translateMenu.submenu.push({
      label: 'Send Feedback',
      click: function () {
        browserUI.addTab(tabs.add({ url: 'https://github.com/minie-labs/mini/issues/new?title=Translation%20feedback%20for%20' + encodeURIComponent(tabs.get(tabs.getSelected()).url) }), { enterEditMode: false, openInBackground: false })
      }
    })

    if (!isImage) {
      menuSections.push([translateMenu])
    }

    // Electron's default menu position is sometimes wrong on Windows with a touchscreen
    var offset = webviews.getViewBounds()
    remoteMenu.open(menuSections, data.x + offset.x, data.y + offset.y)
  },
  initialize: function () {
    webviews.bindEvent('context-menu', function (tabId, data) {
      // the Bookmarks page gives its rows menus of their own (js/bookmarksPage.js); a page's menu there only
      // for its fields (cut, copy, paste)
      const tab = tabs.get(tabId)
      if (tab && require('browserUI.js').isBookmarksURL(tab.url) && !data.isEditable) {
        return
      }
      webviewMenu.menuData = data
      webviews.callAsync(tabs.getSelected(), 'send', ['getContextMenuData', { x: data.x, y: data.y }])
    })
    // the rule for an element Block Element picked out, from the page: into the custom filters
    webviews.bindIPC('blockElementRule', function (tabId, args) {
      const rule = args[0] && args[0].rule
      if (typeof rule === 'string' && rule.includes('##')) {
        ipc.send('customFilters', { add: rule })
      }
    })
    webviews.bindIPC('contextMenuData', function (tabId, args) {
      const data = webviewMenu.menuData
      webviewMenu.menuData = null
      if (!data) return
      // the extensions' own items for the place pressed (main/extensions.js), then the menu
      ipc.invoke('miniExtensionsMenu', tabId).catch(() => []).then(function (items) {
        webviewMenu.showMenu(data, Object.assign({}, args[0], { extensionItems: items || [] }))
      })
    })
  }
}

module.exports = webviewMenu
