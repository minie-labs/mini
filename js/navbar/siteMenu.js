/*
A site's menu, as Search's site card (SiteCard.swift): opened by the tab's Site Information…
(js/navbar/tabContextMenu.js), under the tab.
The site, and whether the connection is secure; Copy Address, Share…; Print; Zoom; Block Ads and Trackers;
Site Permissions (Camera, Microphone, Location, Notifications: Ask, Allow or Deny, for the site, kept in
settings and used by main/permissionManager.js); Site Data (what the site keeps, to delete); Developer Tools.
*/

const remoteMenu = require('remoteMenuRenderer.js')
const webviews = require('webviews.js')
const webviewGestures = require('webviewGestures.js')
const urlParser = require('util/urlParser.js')
const settings = require('util/settings/settings.js')
const contentBlockingToggle = require('navbar/contentBlockingToggle.js')
const PDFViewer = require('pdfViewer.js')

const kinds = ['camera', 'microphone', 'location', 'notifications']

function decision (host, kind) {
  const all = settings.get('sitePermissions') || {}
  return (all[host] && all[host][kind]) || 'ask'
}

function setDecision (host, kind, value) {
  const all = Object.assign({}, settings.get('sitePermissions') || {})
  all[host] = Object.assign({}, all[host] || {})
  if (value === 'ask') {
    delete all[host][kind]
  } else {
    all[host][kind] = value
  }
  settings.set('sitePermissions', all)
}

function zoomOf (tabId) {
  return new Promise(resolve => {
    webviews.callAsync(tabId, 'zoomFactor', function (err, factor) {
      resolve(err || !factor ? 1 : factor)
    })
  })
}

function sizeOf (bytes) {
  if (bytes < 1000) return bytes + ' B'
  if (bytes < 1000 * 1000) return Math.round(bytes / 1000) + ' KB'
  if (bytes < 1000 * 1000 * 1000) return (bytes / 1000 / 1000).toFixed(1) + ' MB'
  return (bytes / 1000 / 1000 / 1000).toFixed(1) + ' GB'
}

async function open (tabId, x, y) {
  const tab = tabs.get(tabId)
  if (!tab || !tab.url) {
    return
  }
  const address = urlParser.getSourceURL(tab.url)
  let url
  try {
    url = new URL(address)
  } catch (e) {
    return
  }
  const host = url.hostname
  const web = /^https?:$/.test(url.protocol)
  const internal = urlParser.isInternalURL(tab.url)
  const zoom = Math.round((await zoomOf(tabId)) * 100)

  // Connection is secure ›: what that means, and the site's certificate (main/siteCertificates.js). As the
  // tab's mark has it (js/webviews.js): a certificate gone past isn't secure, nor is http, except a local
  // address while Settings › Privacy says so
  const certificate = url.protocol === 'https:' ? await ipc.invoke('siteCertificateInfo', host, tabId).catch(() => ({ has: false })) : { has: false }
  const badCertificate = url.protocol === 'https:' && (tab.certificateError || (certificate.has && !certificate.valid))
  const secure = tab.secure !== false && !badCertificate
  const connection = [
    {
      label: secure ? l('siteMenuSecure') : l('siteMenuNotSecure'),
      sublabel: badCertificate ? l('siteMenuCertificateNotValidDetail') : secure ? l('siteMenuSecureDetail') : l('siteMenuNotSecureDetail'),
      enabled: false
    }
  ]
  if (url.protocol === 'https:') {
    connection.push({ type: 'separator' }, {
      label: l('siteMenuShowCertificate'),
      enabled: certificate.has,
      click: () => setTimeout(() => ipc.send('showSiteCertificate', host), 0)
    })
    // gone past its certificate: Chrome's Turn on warnings, and the page loaded again (the warning, now)
    if (certificate.warningsOff) {
      connection.push({
        label: l('siteMenuTurnOnWarnings'),
        click: function () {
          ipc.invoke('restoreCertificateWarnings', { tabId, host }).then(() => webviews.callAsync(tabId, 'reload'))
        }
      })
    }
  }
  // Mini's own pages (Settings, History, Bookmarks…) say nothing of a connection
  const header = [{ label: host || address, enabled: false }]
  if (!internal) {
    header.push(web
      ? { label: secure ? l('siteMenuSecure') : l('siteMenuNotSecure'), submenu: connection }
      : { label: l('siteMenuSecure'), enabled: false })
  }

  const actions = [
    {
      label: l('siteMenuCopyAddress'),
      accelerator: 'Shift+CmdOrCtrl+C',
      registerAccelerator: false,
      click: function () {
        ipc.send('clipboardWriteItem', { 'text/plain': address })
      }
    },
    {
      label: l('qrCodeCreate'),
      enabled: web,
      click: () => setTimeout(() => require('qrCode.js').forTab(tabId, x, y), 0)
    }
  ]
  if (window.platformType === 'mac' && web) {
    actions.push({
      label: l('tabMenuShare'),
      click: () => setTimeout(() => ipc.send('shareURL', { url: address, x: x, y: y }), 0)
    })
  }

  const printing = [
    {
      label: l('siteMenuPrint'),
      accelerator: 'CmdOrCtrl+P',
      registerAccelerator: false,
      click: function () {
        if (PDFViewer.isPDFViewer(tabId)) {
          PDFViewer.printPDF(tabId)
        } else {
          webviews.callAsync(tabId, 'executeJavaScript', 'window.print()')
        }
      }
    }
  ]

  const site = [
    {
      label: l('siteMenuZoom').replace('%n', zoom),
      submenu: [
        { label: l('siteMenuZoomIn'), click: () => webviewGestures.zoomWebviewIn(tabId) },
        { label: l('siteMenuZoomOut'), click: () => webviewGestures.zoomWebviewOut(tabId) },
        { label: l('siteMenuZoomReset'), enabled: zoom !== 100, click: () => webviewGestures.resetWebviewZoom(tabId) }
      ]
    }
  ]
  if (web) {
    const blocking = contentBlockingToggle.isBlockingEnabled(address)
    site.push({
      label: l('siteMenuBlockAds'),
      type: 'checkbox',
      checked: blocking,
      click: function () {
        if (blocking) {
          contentBlockingToggle.disableBlocking(address)
        } else {
          contentBlockingToggle.enableBlocking(address)
        }
        webviews.callAsync(tabId, 'reload')
      }
    })
    site.push({
      label: l('siteMenuPermissions'),
      submenu: kinds.map(function (kind) {
        const current = decision(host, kind)
        return {
          label: l('sitePermission_' + kind) + '  ·  ' + l('sitePermission' + current.charAt(0).toUpperCase() + current.slice(1)),
          submenu: ['ask', 'allow', 'deny'].map(value => ({
            label: l('sitePermission' + value.charAt(0).toUpperCase() + value.slice(1)),
            type: 'radio',
            checked: current === value,
            click: () => setDecision(host, kind, value)
          }))
        }
      })
    })
  }

  /*
  Site Data, as Chrome's On-device site data: what the site keeps, each of its addresses' to delete, or all of
  it; Manage Site Data… opens Settings › Privacy's list of every site's (main/siteData.js). A private tab's
  session forgets everything when it closes: nothing to list.
  */
  if (web && !tab.private) {
    const kept = await ipc.invoke('miniSiteDataFor', 'list', host).catch(() => [])
    const entry = kept[0]
    const describe = item => [item.bytes ? sizeOf(item.bytes) : null, item.cookies ? (item.cookies === 1 ? l('ssSiteDataCookie') : l('ssSiteDataCookies').replace('%n', item.cookies)) : null].filter(Boolean).join(' · ')
    const removeData = (name, scope) => ipc.invoke('miniSiteDataFor', 'remove', name, scope).catch(() => {})
    const items = entry
      ? entry.hosts.map(h => ({
        label: l('siteMenuSiteDataDeleteHost').replace('%s', h.host),
        sublabel: describe(h),
        click: () => removeData(h.host, 'host')
      })).concat(entry.hosts.length > 1 ? [{ type: 'separator' }, { label: l('siteMenuSiteDataDeleteAll').replace('%s', entry.site), click: () => removeData(entry.site, 'site') }] : [])
      : [{ label: l('siteMenuSiteDataNone'), enabled: false }]
    site.push({
      label: entry ? l('siteMenuSiteDataSize').replace('%s', describe(entry)) : l('siteMenuSiteData'),
      submenu: items.concat([{ type: 'separator' }, { label: l('siteMenuSiteDataManage'), click: () => require('browserUI.js').openSettings({ section: 'privacy' }) }])
    })
  }

  // Developer Mode, as Search's switch: checked while the page's developer tools are open
  const devToolsOpen = await new Promise(resolve => webviews.callAsync(tabId, 'isDevToolsOpened', (err, open) => resolve(!err && !!open)))
  const tools = [
    {
      label: l('siteMenuDeveloperMode'),
      type: 'checkbox',
      checked: devToolsOpen,
      accelerator: 'Alt+CmdOrCtrl+I',
      registerAccelerator: false,
      click: () => webviews.callAsync(tabId, 'toggleDevTools')
    }
  ]

  // as Search's card: the site, its connection, Copy Address and Share… together; then the rest
  remoteMenu.open([header.concat(actions), printing.concat(site, tools)], Math.round(x), Math.round(y))
}

module.exports = { open }
