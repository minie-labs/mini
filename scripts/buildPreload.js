const path = require('path')
const fs = require('fs')
const { writeIfChanged } = require('./buildUtils.js')

const outFile = path.resolve(__dirname, '../dist/preload.js')

const modules = [
  'js/preload/default.js',
  'js/util/clickFocus.js',
  'js/preload/youtubeShield.js',
  'js/preload/userscripts.js',
  'js/preload/notifications.js',
  'js/preload/extensionUserScripts.js',
  'js/preload/swipe.js',
  'js/preload/pageQuestions.js',
  'js/preload/screenShare.js',
  'js/preload/textExtractor.js',
  'js/preload/readerDetector.js',
  'js/preload/siteUnbreak.js',
  'js/util/settings/settingsPreload.js',
  'js/preload/bookmarksPage.js',
  'js/preload/miniPages.js',
  'js/preload/passkeys.js',
  'js/preload/passwordFill.js',
  'js/preload/translate.js',
  'js/preload/jsonViewer.js',
  'js/preload/imageViewer.js',
]

function buildPreload() {
  /* concatenate modules */
  let output = ''
  modules.forEach(function (script) {
    output += fs.readFileSync(path.resolve(__dirname, '../', script)) + ';\n'
  })

  return writeIfChanged(outFile, output)
}

if (module.parent) {
  module.exports = buildPreload
} else {
  buildPreload()
}
