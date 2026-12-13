/*
Create QR Code (main/miniQRCode.js): a page's address, or a link's, as a QR code a phone's camera opens. From
a tab's menu, the site's menu and the page's own menu. Only web addresses: a phone can't open Mini's own pages
or a file on this computer.
*/
const urlParser = require('util/urlParser.js')

const qrCode = {
  can: function (url) {
    return /^https?:\/\//i.test(String(url || ''))
  },
  // the card hangs under the tab, as the site's menu does; where the pointer was if the tab is out of sight
  show: function (url, tabId, x, y) {
    if (!qrCode.can(url)) return
    const el = document.querySelector('.tab-item[data-tab="' + (tabId || tabs.getSelected()) + '"]')
    const r = el && el.getBoundingClientRect()
    if (r && r.width > 0) {
      x = r.left
      y = r.bottom + 4
    }
    ipc.send('showQRCode', { url: url, x: x || 0, y: y || 0 })
  },
  forTab: function (tabId, x, y) {
    const tab = tabs.get(tabId)
    if (tab && tab.url) qrCode.show(urlParser.getSourceURL(tab.url), tabId, x, y)
  }
}

module.exports = qrCode
