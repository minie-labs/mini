var defaultFilteringSettings = {
  blockingLevel: 1,
  contentTypes: [],
  exceptionDomains: []
}

var enabledFilteringOptions = {
  blockingLevel: 0,
  contentTypes: [], // script, image
  exceptionDomains: []
}

const globalParamsToRemove = [
  // microsoft
  'msclkid',
  // google
  'gclid',
  'dclid',
  // facebook
  'fbclid',
  // yandex
  'yclid',
  '_openstat',
  // adobe
  'icid',
  // instagram
  'igshid',
  // mailchimp
  'mc_eid'
]
const siteParamsToRemove = {
  'www.amazon.com': [
    '_ref',
    'ref_',
    'pd_rd_r',
    'pd_rd_w',
    'pf_rd_i',
    'pf_rd_m',
    'pf_rd_p',
    'pf_rd_r',
    'pf_rd_s',
    'pf_rd_t',
    'pd_rd_wg'
  ],
  'www.ebay.com': [
    '_trkparms'
  ]
}

// for tracking the number of blocked requests
var unsavedBlockedRequests = 0

setInterval(function () {
  if (unsavedBlockedRequests > 0) {
    var current = settings.get('filteringBlockedCount')
    if (!current) {
      current = 0
    }
    settings.set('filteringBlockedCount', current + unsavedBlockedRequests)
    unsavedBlockedRequests = 0
  }
}, 60000)

// electron uses different names for resource types than ABP
// electron: https://github.com/electron/electron/blob/34c4c8d5088fa183f56baea28809de6f2a427e02/shell/browser/net/atom_network_delegate.cc#L30
// abp: https://adblockplus.org/filter-cheatsheet#filter-options
var electronABPElementTypeMap = {
  mainFrame: 'document',
  subFrame: 'subdocument',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  object: 'object',
  xhr: 'xmlhttprequest',
  other: 'other' // ?
}

var parser = require('./ext/abp-filter-parser-modified/abp-filter-parser.js')
var parsedFilterData = {}

/*
customFilters.txt, in Mini's data folder: your own Adblock Plus filters, as Min's
(https://github.com/minbrowser/min/wiki/Content-blocking-settings), one a line, ! for a note. Blocking rules
(||ads.example.com^, @@ exceptions) join the lists here; hiding rules (example.com##.banner) join
main/cosmeticFiltering.js's. Saved changes apply at once: the folder is watched, and the lists read again.
Settings › Privacy › Content blocking › Custom filters makes the file, opens it, and says what's in it
(the customFiltersInfo setting, as filteringBlockedCount is shown there).
*/
const customFilters = {
  path: path.join(app.getPath('userData'), 'customFilters.txt'),
  template: [
    '! Mini custom filters: one Adblock Plus filter a line (https://adblockplus.org/filter-cheatsheet).',
    '! Saved changes apply at once, wherever blocking is on (Settings › Privacy › Content blocking).',
    '! Lines starting with ! are notes, and do nothing. Some examples:',
    '!',
    '!   ||ads.example.com^              block everything from ads.example.com',
    '!   ||example.com/banners/*         block addresses that start like this',
    '!   @@||cdn.example.com^            never block cdn.example.com',
    '!   example.com##.sticky-banner     hide .sticky-banner on example.com',
    '!   ##.cookie-wall                  hide .cookie-wall on every site',
    '!',
    '! Not supported: regular expressions (/…/), and * together with | or ||.',
    ''
  ].join('\n'),
  text: '',
  // what's in it: rules (not notes), how many hide parts of pages
  describe: function (text, exists) {
    const rules = text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('!') && !line.startsWith('['))
    const hiding = rules.filter(line => /#@?#/.test(line)).length
    return { exists: exists, rules: rules.length, blocking: rules.length - hiding, hiding: hiding, updated: Date.now() }
  },
  read: function () {
    let text = ''
    let exists = false
    try {
      text = fs.readFileSync(customFilters.path, 'utf8')
      exists = true
    } catch (e) {}
    customFilters.text = text
    settings.set('customFiltersInfo', customFilters.describe(text, exists))
    return text
  },
  ensure: function () {
    // a folder that can't be written to (full disk, permissions): left without the file
    try {
      if (!fs.existsSync(customFilters.path)) {
        fs.writeFileSync(customFilters.path, customFilters.template)
      }
    } catch (e) {
      console.warn('custom filters file not made', e)
    }
  },
  // the folder, not the file: editors save by putting a new file in its place
  watcher: null,
  watch: function () {
    if (customFilters.watcher) return
    try {
      let timer = null
      customFilters.watcher = fs.watch(path.dirname(customFilters.path), function (event, name) {
        if (name && name !== path.basename(customFilters.path)) return
        clearTimeout(timer)
        timer = setTimeout(function () {
          const before = customFilters.text
          if (customFilters.read() === before) return
          if (enabledFilteringOptions.blockingLevel > 0) {
            initFilterList()
            cosmeticFilters.reload()
          }
        }, 250)
      })
    } catch (e) {
      console.warn('custom filters not watched', e)
    }
  }
}

// what's in it, for Settings, even while blocking is off
app.whenReady().then(() => customFilters.read())

ipc.on('customFilters', function (e, action) {
  try {
    customFilters.ensure()
    customFilters.read()
    customFilters.watch()
  } catch (err) {
    console.warn('custom filters', err)
    return
  }
  // Block Element (js/preload/default.js): its rule on a line of its own, the watcher reads it in
  if (action && typeof action === 'object' && typeof action.add === 'string') {
    const rule = action.add.trim()
    if (!rule || /[\r\n]/.test(rule) || rule.length > 2000 || !rule.includes('##')) return
    if (customFilters.text.split('\n').some(line => line.trim() === rule)) return
    try {
      const gap = customFilters.text && !customFilters.text.endsWith('\n') ? '\n' : ''
      fs.appendFileSync(customFilters.path, gap + rule + '\n')
    } catch (err) {
      console.warn('custom filter not added', err)
      return
    }
    const win = BrowserWindow.fromWebContents(e.sender) || windows.getCurrent()
    miniToast.show(win, l('elementBlocked').replace('%s', rule.split('##')[0]))
  } else if (action === 'open') {
    shell.openPath(customFilters.path)
  } else if (action === 'reveal') {
    shell.showItemInFolder(customFilters.path)
  }
})

function initFilterList () {
  // the lists read into a new store, then put in place at once: blocking carries on with the old one meanwhile
  const next = {}
  const lists = [
    path.join(__dirname, 'ext/filterLists/easylist+easyprivacy-noelementhiding.txt'),
    path.join(__dirname, 'ext/filterLists/minFilters.txt')
  ]
  Promise.all(lists.map(file => fs.promises.readFile(file, 'utf8').catch(() => ''))).then(function (texts) {
    texts.forEach(text => text && parser.parse(text, next))
    const own = customFilters.read()
    if (own) {
      parser.parse(own, next)
    }
    parsedFilterData = next
  })
  customFilters.watch()
}

function removeWWW (domain) {
  return domain.replace(/^www\./i, '')
}

function requestIsThirdParty (baseDomain, requestURL) {
  baseDomain = removeWWW(baseDomain)
  var requestDomain = removeWWW(parser.getUrlHost(requestURL))

  return !(parser.isSameOriginHost(baseDomain, requestDomain) || parser.isSameOriginHost(requestDomain, baseDomain))
}

function requestDomainIsException (domain) {
  return enabledFilteringOptions.exceptionDomains.includes(removeWWW(domain))
}

function filterPopups (url) {
  if (!/^https?:\/\//i.test(url)) {
    return true
  }

  const domain = parser.getUrlHost(url)
  if (enabledFilteringOptions.blockingLevel > 0 && !requestDomainIsException(domain)) {
    if (
      enabledFilteringOptions.blockingLevel === 2 ||
      (enabledFilteringOptions.blockingLevel === 1 && requestIsThirdParty(domain, url))
    ) {
      if (parser.matches(parsedFilterData, url, { domain: domain, elementType: 'popup' })) {
        unsavedBlockedRequests++
        return false
      }
    }
  }

  return true
}

function removeTrackingParams (url) {
  try {
    var urlObj = new URL(url)
    for (const param of urlObj.searchParams) {
      if (globalParamsToRemove.includes(param[0]) ||
        (siteParamsToRemove[urlObj.hostname] &&
          siteParamsToRemove[urlObj.hostname].includes(param[0]))) {
        urlObj.searchParams.delete(param[0])
      }
    }
    return urlObj.toString()
  } catch (e) {
    console.warn(e)
    return url
  }
}

/*
YouTube's ads, as Search's Shield blocks them: most are taken out of the player's own answers in the page
(js/preload/youtubeShield.js); these are what the player asks for its ad breaks all the same, and Google's
in-player ad kit. Blocked on YouTube wherever blocking is on (they're YouTube's own requests, so blocking
third parties alone would miss them), not where the site's shield is down.
*/
const youtubeAds = /^https?:\/\/(?:(?:[^/]+\.)?youtube\.com\/(?:get_midroll_info|youtubei\/v1\/player\/ad_break)|imasdk\.googleapis\.com\/|static\.doubleclick\.net\/instream\/ad_status\.js)/
function isYouTube (host) {
  return !!host && /(^|\.)youtube\.com$/.test(host)
}
// whether the page script takes YouTube's ads out, for a page at this address: if so, what it goes by
// (main/youtubeConfig.js), and false if not
ipc.on('youtubeShield', function (e, url) {
  let host = ''
  try {
    host = new URL(url).hostname
  } catch (err) {}
  const on = enabledFilteringOptions.blockingLevel > 0 && isYouTube(host) && !requestDomainIsException(host)
  e.returnValue = on ? youtubeConfig.get() : false
})

/*
YouTube pages loaded with the shield set aside, the video refused with it (js/preload/youtubeShield.js): their
ad requests let through, until the page goes to another.
*/
const youtubeAside = new Set()
ipc.on('youtubeShieldAside', function (e) {
  const contents = e.sender
  const id = contents.id
  if (youtubeAside.has(id)) return
  youtubeAside.add(id)
  const end = function (event) {
    if (event.isMainFrame && !event.isSameDocument) done()
  }
  const done = function () {
    youtubeAside.delete(id)
    if (!contents.isDestroyed()) contents.off('did-start-navigation', end)
  }
  contents.on('did-start-navigation', end)
  contents.once('destroyed', done)
})

function handleRequest (details, callback) {
  /* eslint-disable standard/no-callback-literal */
  extensionWebRequest.observe('onBeforeRequest', details)

  // webContentsId may not exist if this request is a mainFrame or subframe
  let domain
  if (details.webContentsId) {
    domain = pageHost(details.webContentsId)
  }

  const isExceptionDomain = domain && requestDomainIsException(domain)

  const modifiedURL = (enabledFilteringOptions.blockingLevel > 0 && !isExceptionDomain) ? removeTrackingParams(details.url) : details.url

  if (!(details.url.startsWith('http://') || details.url.startsWith('https://')) || details.resourceType === 'mainFrame') {
    callback({
      cancel: false,
      requestHeaders: details.requestHeaders,
      redirectURL: (modifiedURL !== details.url) ? modifiedURL : undefined
    })
    return
  }

  // block javascript and images if needed

  if (enabledFilteringOptions.contentTypes.length > 0) {
    for (var i = 0; i < enabledFilteringOptions.contentTypes.length; i++) {
      if (details.resourceType === enabledFilteringOptions.contentTypes[i]) {
        callback({
          cancel: true,
          requestHeaders: details.requestHeaders
        })
        return
      }
    }
  }

  if (enabledFilteringOptions.blockingLevel > 0 && !isExceptionDomain && isYouTube(domain) && youtubeAds.test(details.url) && !youtubeAside.has(details.webContentsId)) {
    unsavedBlockedRequests++
    callback({ cancel: true, requestHeaders: details.requestHeaders })
    return
  }

  if (enabledFilteringOptions.blockingLevel > 0 && !isExceptionDomain) {
    if (
      (enabledFilteringOptions.blockingLevel === 1 && (!domain || requestIsThirdParty(domain, details.url))) ||
      (enabledFilteringOptions.blockingLevel === 2)
    ) {
      // by doing this check second, we can skip checking same-origin requests if only third-party blocking is enabled
      var matchesFilters = parser.matches(parsedFilterData, details.url, {
        domain: domain,
        elementType: electronABPElementTypeMap[details.resourceType]
      })
      if (matchesFilters) {
        unsavedBlockedRequests++

        callback({
          cancel: true,
          requestHeaders: details.requestHeaders
        })
        return
      }
    }
  }

  callback({
    cancel: false,
    requestHeaders: details.requestHeaders,
    redirectURL: (modifiedURL !== details.url) ? modifiedURL : undefined
  })
  /* eslint-enable standard/no-callback-literal */
}

function setFilteringSettings (settings) {
  if (!settings) {
    settings = {}
  }

  for (var key in defaultFilteringSettings) {
    if (settings[key] === undefined) {
      settings[key] = defaultFilteringSettings[key]
    }
  }

  if (settings.blockingLevel > 0 && !(enabledFilteringOptions.blockingLevel > 0)) { // we're enabling tracker filtering
    initFilterList()
  }

  enabledFilteringOptions.contentTypes = settings.contentTypes
  enabledFilteringOptions.blockingLevel = settings.blockingLevel
  enabledFilteringOptions.exceptionDomains = settings.exceptionDomains.map(d => removeWWW(d))
}

/*
The host of the page a request comes from, remembered per page until it navigates.
This runs for every request a page makes (hundreds on a busy page), on the same thread
that hands input to pages, so it should be cheap: one lookup, not a call into the page each time.
*/
const pageHosts = new Map()
const watchedPages = new Set()
function pageHost (webContentsId) {
  let host = pageHosts.get(webContentsId)
  if (host === undefined) {
    const contents = webContents.fromId(webContentsId)
    if (!contents) {
      return undefined
    }
    host = parser.getUrlHost(contents.getURL())
    pageHosts.set(webContentsId, host)
    // listen once per page, however often its host is looked up again
    if (!watchedPages.has(webContentsId)) {
      watchedPages.add(webContentsId)
      contents.on('did-start-navigation', () => pageHosts.delete(webContentsId))
      contents.once('destroyed', () => {
        pageHosts.delete(webContentsId)
        watchedPages.delete(webContentsId)
      })
    }
  }
  return host
}

function registerFiltering (ses) {
  // only web requests come through here; the app's own pages, data: and blob: URLs never needed to. And an
  // extension's _favicon address (Chrome's site icons for extensions, main/extensionSystem.js): a session has
  // only the one onBeforeRequest
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'chrome-extension://*/_favicon/*'] }, function (details, callback) {
    if (details.url.startsWith('chrome-extension://')) {
      extensionSystem.favicon(details, callback)
      return
    }
    handleRequest(details, callback)
  })
}

app.whenReady().then(function () {
  registerFiltering(session.defaultSession)
})

app.on('session-created', registerFiltering)

settings.listen('filtering', function (value) {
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

  setFilteringSettings(value)
})
