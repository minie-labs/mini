/*
Copy Text from Image, from a picture's menu (js/webviewMenu.js), as Brave's: the words in the picture, on the
clipboard. macOS reads them (Vision, as Live Text does), through osascript, so nothing is bundled for it. The
picture comes as the page draws it: Copy Image puts it on the clipboard, and it's read from there, so one only the
page can load (behind a sign-in, a blob:) is read as well as any. The words then take the clipboard's place; a
line at the foot of the page says what happened.
*/
;(function () {
  const { execFile } = require('child_process')
  const os = require('os')

  // run(argv): the words in the picture at argv[0], a line each, top to bottom
  const script = `ObjC.import('Vision')
function run (argv) {
  const request = $.VNRecognizeTextRequest.alloc.init
  request.recognitionLevel = 0
  request.usesLanguageCorrection = true
  if (request.respondsToSelector('setAutomaticallyDetectsLanguage:')) request.automaticallyDetectsLanguage = true
  const handler = $.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(argv[0]), $({}))
  if (!handler.performRequestsError($([request]), null)) return ''
  const results = request.results
  const lines = []
  for (let i = 0; i < results.count; i++) {
    const best = results.objectAtIndex(i).topCandidates(1)
    if (best.count) lines.push(best.objectAtIndex(0).string.js)
  }
  return lines.join('\\n')
}`

  function read (file) {
    return new Promise(function (resolve, reject) {
      execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, file], { timeout: 20000, maxBuffer: 8 * 1024 * 1024 }, function (err, stdout) {
        if (err) reject(err)
        else resolve(stdout.replace(/\n$/, ''))
      })
    })
  }

  // the picture Copy Image put on the clipboard, as PNG bytes: it comes a moment after it's asked for
  async function pictureOnClipboard () {
    const started = Date.now()
    while (Date.now() - started < 5000) {
      try {
        for (const item of await clipboard.read()) {
          const type = (item.types || []).find(t => t === 'image/png')
          if (type) return Buffer.from(await (await item.getType(type)).arrayBuffer())
        }
      } catch (e) {}
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return null
  }

  let busy = false

  ipc.on('copyTextFromImage', async function (e, data) {
    if (process.platform !== 'darwin' || busy || !data) return
    const view = getView(data.tabId)
    if (!view || view.webContents.isDestroyed()) return
    const win = BrowserWindow.fromWebContents(e.sender)
    busy = true
    let folder = null
    try {
      await clipboard.clear()
      view.webContents.copyImageAt(Math.round(data.x), Math.round(data.y))
      const image = await pictureOnClipboard()
      if (!image) throw new Error('the picture never reached the clipboard')
      folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mini-image-text-'))
      const file = path.join(folder, 'image.png')
      await fs.promises.writeFile(file, image)
      const text = (await read(file)).trim()
      if (text) {
        await clipboard.writeText(text)
        miniToast.show(win, l('textFromImageCopied'))
      } else {
        miniToast.show(win, l('textFromImageNone'))
      }
    } catch (err) {
      console.warn('Copy Text from Image', err)
      miniToast.show(win, l('textFromImageFailed'))
    } finally {
      busy = false
      if (folder) fs.promises.rm(folder, { recursive: true, force: true }).catch(() => {})
    }
  })
})()
