/*
Create QR Code: a page's address (or a link's) as a QR code, for a phone's camera to
open. A card hanging under the tab (pages/qrCode), over the window in a see-through view of its own (made as
the dialog's are, main/miniDialog.js); a click outside it, Esc or its × closes it. Its address can be edited,
and the code follows.

The code is made here (qrcode-generator), at the highest error correction, so the fox over its middle still
leaves it readable. Copy puts its picture on the clipboard, Download saves it (qrcode_<site>.png).
*/
const qrcodeGenerator = require('qrcode-generator')
// addresses as UTF-8, as a phone reads them (the library's own default keeps only each character's low byte)
qrcodeGenerator.stringToBytes = qrcodeGenerator.stringToBytesFuncs['UTF-8']

const miniQRCode = {
  views: new Map(), // win -> { view, ready }
  // the most a code at the highest error correction holds, as bytes (version 40)
  maxBytes: 1273,
  matrix: function (text) {
    text = String(text || '')
    if (!text) {
      return { empty: true }
    }
    if (Buffer.byteLength(text, 'utf8') > miniQRCode.maxBytes) {
      return { tooLong: true }
    }
    // at least version 5 (37 modules across): a short address too gets fine dots and room for the fox
    let code = qrcodeGenerator(0, 'H')
    code.addData(text, 'Byte')
    code.make()
    if (code.getModuleCount() < 37) {
      code = qrcodeGenerator(5, 'H')
      code.addData(text, 'Byte')
      code.make()
    }
    const size = code.getModuleCount()
    let modules = ''
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        modules += code.isDark(row, col) ? '1' : '0'
      }
    }
    return { size, modules }
  },
  show: async function (win, url, x, y) {
    const entry = windowOverlay(miniQRCode.views, win, 'qrCode')
    const view = entry.view
    if (!entry.fit) {
      entry.fit = function () {
        if (!win.isDestroyed()) {
          const b = win.getContentBounds()
          view.setBounds({ x: 0, y: 0, width: b.width, height: b.height })
        }
      }
      win.on('resize', entry.fit)
    }
    // above everything in the window, the pages included
    win.getContentView().addChildView(view)
    entry.fit()
    await entry.ready
    if (view.webContents.isDestroyed()) return
    view.webContents.send('qrCodeShow', {
      url: String(url),
      x: x,
      y: y,
      dark: nativeTheme.shouldUseDarkColors,
      strings: {
        title: l('qrCodeTitle'),
        copy: l('qrCodeCopy'),
        copied: l('qrCodeCopied'),
        download: l('qrCodeDownload'),
        close: l('qrCodeClose'),
        tooLong: l('qrCodeTooLong')
      }
    })
    view.webContents.focus()
  },
  // the window the card is in, when it's the card asking
  windowOf: function (sender) {
    for (const [win, entry] of miniQRCode.views) {
      if (entry.view.webContents === sender) return win
    }
    return null
  }
}

// from the window's own UI (js/qrCode.js): Create QR Code, with where to hang the card
ipc.on('showQRCode', function (e, data) {
  const win = windows.windowFromContents(e.sender)?.win
  if (!win || !data || typeof data.url !== 'string') return
  miniQRCode.show(win, data.url, Number(data.x) || 0, Number(data.y) || 0)
})

ipc.handle('qrCodeMatrix', function (e, text) {
  if (!miniQRCode.windowOf(e.sender)) throw new Error('not allowed')
  return miniQRCode.matrix(text)
})

ipc.on('qrCodeClose', function (e) {
  const win = miniQRCode.windowOf(e.sender)
  if (!win || win.isDestroyed()) return
  try { win.getContentView().removeChildView(miniQRCode.views.get(win).view) } catch (err) {}
  // the keyboard back to the window's own UI, which gives it to the page
  const contents = getWindowWebContents(win)
  if (contents && !contents.isDestroyed()) contents.focus()
})

ipc.handle('qrCodeCopy', async function (e, dataURL) {
  if (!miniQRCode.windowOf(e.sender) || !/^data:image\/png;base64,/.test(String(dataURL))) throw new Error('not allowed')
  const png = Buffer.from(String(dataURL).split(',')[1], 'base64')
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })])
  return true
})

// qrcode_github.com.png, in Downloads unless another folder is picked
ipc.handle('qrCodeDownload', async function (e, { dataURL, url }) {
  const win = miniQRCode.windowOf(e.sender)
  if (!win || !/^data:image\/png;base64,/.test(String(dataURL))) throw new Error('not allowed')
  let host = ''
  try { host = new URL(url).hostname } catch (err) {}
  const name = 'qrcode' + (host ? '_' + host.replace(/[^\w.-]/g, '') : '') + '.png'
  const result = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('downloads'), name),
    filters: [{ name: 'PNG', extensions: ['png'] }]
  })
  if (result.canceled || !result.filePath) return false
  await fsPromises.writeFile(result.filePath, Buffer.from(String(dataURL).split(',')[1], 'base64'))
  return true
})
