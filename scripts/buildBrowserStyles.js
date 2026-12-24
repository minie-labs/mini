const path = require('path')
const fs = require('fs')
const { writeIfChanged } = require('./buildUtils.js')

const outFile = path.resolve(__dirname, '../dist/bundle.css')

const modules = [
  'css/base.css',
  'css/windowControls.css',
  'css/modal.css',
  'css/tabBar.css',
  'css/layouts.css',
  'css/tabEditor.css',
  'css/webviews.css',
  'css/newTabPage.css',
  'css/searchbar.css',
  'css/listItem.css',
  'css/bookmarkManager.css',
  'css/downloadManager.css',
  'css/sidePanel.css',
  'css/passwordManager.css',
  'css/passwordCapture.css',
  'css/passwordViewer.css',
  'css/updateCard.css',
  'css/barOptions.css',
  'css/squircle.css'
]

function buildBrowserStyles () {
  /* concatenate modules */
  let output = ''
  modules.forEach(function (script) {
    output += fs.readFileSync(path.resolve(__dirname, '../', script)) + '\n'
  })

  return writeIfChanged(outFile, output)
}

if (module.parent) {
  module.exports = buildBrowserStyles
} else {
  buildBrowserStyles()
}
