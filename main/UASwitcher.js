/* Use the same user agent as Chrome (without the app and Electron tokens) to improve site compatibility
and increase fingerprinting resistance */

const defaultUserAgent = app.userAgentFallback
let hasCustomUserAgent = false
let newUserAgent

if (settings.get('customUserAgent')) {
  newUserAgent = settings.get('customUserAgent')
  hasCustomUserAgent = true
} else {
  newUserAgent = defaultUserAgent.replace(/Mini\/\S+\s/i, '').replace(/Electron\/\S+\s/, '').replace(process.versions.chrome, process.versions.chrome.split('.').map((v, idx) => (idx === 0) ? v : '0').join('.'))
}
app.userAgentFallback = newUserAgent

function getFirefoxUA () {
  const rootUAs = {
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:FXVERSION.0) Gecko/20100101 Firefox/FXVERSION.0',
    windows: 'Mozilla/5.0 (Windows NT 10.0; WOW64; rv:FXVERSION.0) Gecko/20100101 Firefox/FXVERSION.0',
    linux: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:FXVERSION.0) Gecko/20100101 Firefox/FXVERSION.0'
  }

  let rootUA
  if (process.platform === 'win32') {
    rootUA = rootUAs.windows
  } else if (process.platform === 'darwin') {
    rootUA = rootUAs.mac
  } else {
    // 'aix', 'freebsd', 'linux', 'openbsd', 'sunos'
    rootUA = rootUAs.linux
  }

  /*
  Guess at an appropriate Firefox version to use in the UA.
  We want a recent version (ideally the latest), but not a version that hasn't been released yet.
  New releases are every ~4 weeks, with some delays for holidays. So assume 4.1 weeks, and estimate
  starting from v91 on 2021-08-10
  */

  // one behind that estimate: a version a few days from its release is one Google hasn't seen yet
  const fxVersion = 90 + Math.floor((Date.now() - 1628553600000) / (4.1 * 7 * 24 * 60 * 60 * 1000))

  return rootUA.replace(/FXVERSION/g, fxVersion)
}

/*
Google's sign-in refuses browsers built on Electron ("This browser or app may not be secure"), so it's
told Mini is Firefox, which it lets in, and told so consistently: the request's user agent, no client
hints (Firefox sends none), and the page's own scripts (js/preload/default.js, firefoxUA below). Told
Firefox in the request alone while its scripts saw Chromium, as before, it refused; told Chrome
throughout, it refused too. Only Google's account hosts (isGoogleSignIn): everywhere else Mini is Chrome. One
of them told otherwise (accounts.youtube.com, framed by the sign-in page, once told Electron as the rest of
YouTube is) and the sign-in refused again.

The Chrome Web Store wants Chrome itself, Google Chrome named among the brands (and to its scripts, in
the same preload), or it says to switch to Chrome.
*/
function wantsChrome (url) {
  return url.startsWith('https://chromewebstore.google.com/')
}

// Google's account hosts: the sign-in page itself, and accounts.youtube.com, which the sign-in page frames
// (CheckConnection) and the signed-in redirect passes through (SetSID). All of them see the same browser.
function isGoogleSignIn (url) {
  return /^https:\/\/accounts\.(google|youtube)\.com\//.test(url)
}

/*
And everything the sign-in page loads: its scripts (Google's check that the browser is what it says among
them, from www.gstatic.com), its fonts, its reporting pings (play.google.com). Told Chrome, with Chromium's
client hints, while the page said Firefox, they gave Mini away as two browsers at once, and Google refused it
now and then. A navigation goes by where it's going; anything else by the page that asked for it.
*/
function signsInAsFirefox (details) {
  if (hasCustomUserAgent) return false
  if (isGoogleSignIn(details.url)) return true
  if (details.resourceType === 'mainFrame' || details.resourceType === 'subFrame') return false
  let from = ''
  try { from = (details.frame && details.frame.url) || (details.webContents && details.webContents.getURL()) || '' } catch (e) {}
  return isGoogleSignIn(from)
}

/*
YouTube, told Mini is Chrome, holds it to Chrome's own check that it's a real browser, which only Chrome
itself passes: a video stopped a minute in ("Something went wrong. Refresh or try again later"), its
stream cut off once the check came back failed. Told it's built on Electron, as an Electron app's user
agent says, YouTube doesn't ask for it and the video plays on. So YouTube and its video servers are told
(the requests' user agent only: that's what it goes by); everywhere else Mini is Chrome. Not with a user
agent of your own (Settings).
*/
function sendsElectronUA (url) {
  return !isGoogleSignIn(url) && /^https:\/\/([^/]+\.)?(youtube\.com|youtube-nocookie\.com|googlevideo\.com)\//.test(url)
}

// the platform as Chrome names it in Sec-CH-UA-Platform
const clientHintPlatform = process.platform === 'darwin' ? '"macOS"' : process.platform === 'win32' ? '"Windows"' : '"Linux"'

function enableGoogleUASwitcher (ses) {
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    // Do Not Track and referrers, as an extension may have set them (privacy.websites: main/extensionSystem.js)
    extensionSystem.requestHeaders(details.requestHeaders)
    extensionWebRequest.observe('onBeforeSendHeaders', details)
    if (!hasCustomUserAgent && sendsElectronUA(details.url)) {
      details.requestHeaders['User-Agent'] = newUserAgent + ' Electron/' + process.versions.electron
    }
    if (signsInAsFirefox(details)) {
      details.requestHeaders['User-Agent'] = getFirefoxUA()
      // what only Chromium sends: its client hints, and whether the page may use its cookies when framed
      Object.keys(details.requestHeaders).forEach(k => { if (/^(sec-ch-ua|sec-fetch-storage-access$)/i.test(k)) delete details.requestHeaders[k] })
      if (details.resourceType === 'mainFrame' || details.resourceType === 'subFrame') {
        details.requestHeaders.Accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
      callback({ cancel: false, requestHeaders: details.requestHeaders })
      return
    }
    const chromiumVersion = process.versions.chrome.split('.')[0]
    details.requestHeaders['SEC-CH-UA'] = `"Chromium";v="${chromiumVersion}", " Not A;Brand";v="99"`
    if (wantsChrome(details.url)) {
      details.requestHeaders['SEC-CH-UA'] += `, "Google Chrome";v="${chromiumVersion}"`
      const full = details.requestHeaders['Sec-CH-UA-Full-Version-List'] || details.requestHeaders['SEC-CH-UA-FULL-VERSION-LIST']
      if (full && !/Google Chrome/.test(full)) {
        details.requestHeaders['Sec-CH-UA-Full-Version-List'] = full + `, "Google Chrome";v="${process.versions.chrome}"`
      }
    }
    details.requestHeaders['SEC-CH-UA-MOBILE'] = '?0'
    /*
    And the platform, as Chrome sends with the other two on every request. A page Mini loads itself (an
    address typed, a tab restored) went without it, Chromium adding no hints there: brands without a
    platform is how a scraper dressed as Chrome looks, and Codeberg served such a request made-up text
    ("If you are an AI scraper…") in place of the page.
    */
    if (!Object.keys(details.requestHeaders).some(k => k.toLowerCase() === 'sec-ch-ua-platform')) {
      details.requestHeaders['Sec-CH-UA-Platform'] = clientHintPlatform
    }

    callback({ cancel: false, requestHeaders: details.requestHeaders })
  })
}

app.whenReady().then(function () {
  enableGoogleUASwitcher(session.defaultSession)
})

app.on('session-created', enableGoogleUASwitcher)

// what Google's sign-in page is told it's running in (js/preload/default.js); none with a user agent of your own
ipc.on('firefoxUA', function (e) {
  e.returnValue = hasCustomUserAgent ? null : getFirefoxUA()
})
