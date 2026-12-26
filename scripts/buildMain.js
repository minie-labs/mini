const path = require('path')
const fs = require('fs')
const { writeIfChanged } = require('./buildUtils.js')

const outFile = path.resolve(__dirname, '../main.build.js')

const modules = [
  // first: no error the main process misses shows as a dialog (main/errorGuard.js)
  'main/errorGuard.js',
  'dist/localization.build.js',
  'main/windowManagement.js',
  'js/util/keyMap.js',
  'main/menu.js',
  'main/touchbar.js',
  'main/registryConfig.js',
  'js/util/settings/settingsMain.js',
  'main/main.js',
  'main/miniInternalProtocol.js',
  'main/youtubeConfig.js',
  'main/filtering.js',
  'main/userscriptsEarly.js',
  'main/cosmeticFiltering.js',
  'main/viewManager.js',
  'main/download.js',
  'main/UASwitcher.js',
  'main/permissionManager.js',
  'main/miniDialog.js',
  'main/miniQRCode.js',
  'main/miniImageText.js',
  'main/miniDocumentPip.js',
  'main/miniTooltip.js',
  'main/miniSwipe.js',
  'main/miniPaneControls.js',
  'main/miniPaneLabels.js',
  'main/miniPaneQuestions.js',
  'main/miniFindBar.js',
  'main/miniLinkStatus.js',
  'main/miniToast.js',
  'main/miniDragStrip.js',
  'main/miniTabGhost.js',
  'main/miniCommand.js',
  'main/remoteMenu.js',
  'main/siteCertificates.js',
  'main/remoteActions.js',
  'main/keychainService.js',
  'main/miniPasskeys.js',
  'js/util/proxy.js',
  'main/themeMain.js',
  'main/appIcon.js',
  'main/permissionToast.js',
  'main/screenShare.js',
  'main/pageChrome.js',
  'main/sidePanel.js',
  'main/extensions.js',
  'main/miniUpdater.js',
  'main/miniUpdated.js',
  'main/sessionCookies.js',
  'main/miniSmallWindow.js',
  'main/levelDBRead.js',
  'main/siteData.js',
  'main/extensionAPI.js',
  'main/extensionTabs.js',
  'main/extensionPlaces.js',
  'main/extensionSystem.js',
  'main/extensionWebRequest.js',
  'main/extensionDownloads.js'
]

function buildMain (options = {}) {
  // build localization support first, since it is included in the bundle
  // (scripts/build.js builds it once for every step, and says so)
  if (!options.skipLocalization) {
    require('./buildLocalization.js')()
  }

  /* concatenate modules */
  let output = ''
  modules.forEach(function (script) {
    output += fs.readFileSync(path.resolve(__dirname, '../', script)) + ';\n'
  })

  return writeIfChanged(outFile, output)
}

if (module.parent) {
  module.exports = buildMain
} else {
  buildMain()
}
