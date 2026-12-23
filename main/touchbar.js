const TouchBar = require('electron').TouchBar
const nativeImage = require('electron').nativeImage
const { TouchBarLabel, TouchBarButton, TouchBarSpacer } = TouchBar

function buildTouchBar () {
  if (process.platform !== 'darwin') {
    return null
  }

  function getTouchBarIcon (name) {
    // the icons created by nativeImage are too big by default, shrink them to the correct size for the touchbar
    var image = nativeImage.createFromNamedImage(name, { hslShift: [-1, 0, 1] })
    var size = image.getSize()
    return image.resize({
      width: Math.round(size.width * 0.65),
      height: Math.round(size.height * 0.65)
    })
  }
  return new TouchBar({
    items: [
      new TouchBarButton({
        accessibilityLabel: l('goBack'),
        icon: getTouchBarIcon('NSImageNameTouchBarGoBackTemplate'),
        click: function () {
          sendIPCToWindow(windows.getCurrent(), 'goBack')
        }
      }),
      new TouchBarButton({
        accessibilityLabel: l('goForward'),
        icon: getTouchBarIcon('NSImageNameTouchBarGoForwardTemplate'),
        click: function () {
          sendIPCToWindow(windows.getCurrent(), 'goForward')
        }
      }),
      new TouchBarSpacer({ size: 'small' }),
      // reloads the page, as ⌘R does (js/menuRenderer.js)
      new TouchBarButton({
        accessibilityLabel: l('touchBarReload'),
        icon: getTouchBarIcon('NSImageNameTouchBarRefreshTemplate'),
        click: function () {
          sendIPCToWindow(windows.getCurrent(), 'reload')
        }
      }),
      new TouchBarSpacer({ size: 'flexible' }),
      new TouchBarButton({
        icon: getTouchBarIcon('NSImageNameTouchBarSearchTemplate'),
        iconPosition: 'left',
        // padded with spaces to look like a field (TODO: a better way to set the size). Kept short enough that
        // Reload, + and View Tasks still fit: macOS leaves off whatever doesn't fit on the Touch Bar
        label: '  ' + l('searchbarPlaceholder') + '        ',
        click: function () {
          sendIPCToWindow(windows.getCurrent(), 'openEditor')
        }
      }),
      new TouchBarSpacer({ size: 'flexible' }),
      new TouchBarButton({
        icon: getTouchBarIcon('NSImageNameTouchBarAdd'),
        accessibilityLabel: l('newTabAction'),
        click: function () {
          sendIPCToWindow(windows.getCurrent(), 'addTab')
        }
      }),
      new TouchBarButton({
        accessibilityLabel: l('viewTasks'),
        icon: getTouchBarIcon('NSImageNameTouchBarListViewTemplate'),
        click: function () {
          sendIPCToWindow(windows.getCurrent(), 'toggleTaskOverlay')
        }
      })
    ]
  })
}
