function buildAppMenu (options = {}) {
  const keyMap = userKeyMap(settings.get('keyMap'))

  function getFormattedKeyMapEntry (keybinding) {
    const value = keyMap[keybinding]

    if (value) {
      if (Array.isArray(value)) {
        // value is array if multiple entries are set
        return value[0].replace('mod', 'CmdOrCtrl')
      } else {
        return value.replace('mod', 'CmdOrCtrl')
      }
    }

    return null
  }

  var tabTaskActions = [
    {
      label: l('appMenuNewTab'),
      accelerator: getFormattedKeyMapEntry('addTab'),
      click: function (item, window, event) {
        // keyboard shortcuts for these items are handled in the renderer
        if (!event.triggeredByAccelerator) {
          sendIPCToWindow(window, 'addTab')
        }
      }
    },
    {
      label: l('appMenuNewPrivateTab'),
      accelerator: getFormattedKeyMapEntry('addPrivateTab'),
      click: function (item, window, event) {
        if (!event.triggeredByAccelerator) {
          sendIPCToWindow(window, 'addPrivateTab')
        }
      }
    },
    {
      id: 'newTask',
      label: l('appMenuNewTask'),
      accelerator: getFormattedKeyMapEntry('addTask'),
      click: function (item, window, event) {
        if (!event.triggeredByAccelerator) {
          sendIPCToWindow(window, 'addTask')
        }
      }
    },
    {
      label: l('appMenuNewPrivateTask'),
      click: function (item, window) {
        sendIPCToWindow(window, 'addPrivateTask')
      }
    },
    {
      label: l('appMenuNewWindow'),
      accelerator: getFormattedKeyMapEntry('addWindow'),
      click: function () {
        createWindow()
      }
    },
    {
      label: l('appMenuNewPrivateWindow'),
      accelerator: getFormattedKeyMapEntry('addPrivateWindow'),
      click: function () {
        createWindow({ privateWindow: true })
      }
    },
    { type: 'separator' },
    {
      id: 'reopenClosedTab',
      label: l('tabMenuReopenClosed'),
      accelerator: getFormattedKeyMapEntry('restoreTab'),
      click: function (item, window, event) {
        if (!event.triggeredByAccelerator) {
          sendIPCToWindow(window || windows.getCurrent(), 'reopenClosedTab')
        }
      }
    }
  ]

  var personalDataItems = [
    {
      label: l('appMenuBookmarks'),
      accelerator: getFormattedKeyMapEntry('showBookmarks'),
      click: function (item, window, event) {
        if (!event.triggeredByAccelerator) {
          sendIPCToWindow(window, 'showBookmarks')
        }
      }
    },
    {
      label: l('appMenuHistory'),
      accelerator: getFormattedKeyMapEntry('showHistory'),
      click: function (item, window, event) {
        if (!event.triggeredByAccelerator) {
          sendIPCToWindow(window, 'showHistory')
        }
      }
    },
    // Downloads: the popover from the downloads button (as Safari's ⌥⌘L), then every download kept, on its page
    {
      label: l('appMenuDownloads'),
      accelerator: getFormattedKeyMapEntry('downloadsPopover'),
      click: function (item, window, event) {
        if (!event.triggeredByAccelerator) sendIPCToWindow(window, 'downloadsPopover')
      }
    },
    {
      label: l('appMenuAllDownloads'),
      accelerator: getFormattedKeyMapEntry('showDownloadsPage'),
      click: function (item, window, event) {
        if (!event.triggeredByAccelerator) {
          sendIPCToWindow(window, 'showDownloadsPage')
        }
      }
    }
  ]

  var quitAction = {
    label: l('appMenuQuit').replace('%n', app.name),
    accelerator: getFormattedKeyMapEntry('quitMin'),
    click: function (item, window, event) {
      if (!event.triggeredByAccelerator) {
        app.quit()
      }
    }
  }

  var preferencesAction = {
    label: l('appMenuPreferences'),
    accelerator: 'CmdOrCtrl+,',
    click: function (item, window) {
      sendIPCToWindow(window, 'addTab', {
        url: 'mini://app/pages/settings/index.html'
      })
    }
  }

  var template = [
    ...(options.secondary ? tabTaskActions : []),
    ...(options.secondary ? [{ type: 'separator' }] : []),
    ...(options.secondary ? personalDataItems : []),
    ...(options.secondary ? [{ type: 'separator' }] : []),
    ...(options.secondary ? [preferencesAction] : []),
    ...(options.secondary ? [{ type: 'separator' }] : []),
    ...(process.platform === 'darwin'
      ? [
        {
          label: app.name,
          submenu: [
            {
              label: l('appMenuAbout').replace('%n', app.name),
              role: 'about'
            },
            // as in any Mac app, under About; it follows the update as it goes (main/miniUpdater.js)
            ...(typeof miniUpdater !== 'undefined' && miniUpdater.supported() ? [updateMenuItem()] : []),
            {
              type: 'separator'
            },
            preferencesAction,
            // the mini command in Terminal (main/miniCommand.js); only for an installed Mini, not one being developed
            ...(app.isPackaged ? [{
              label: l('appMenuInstallCommand'),
              click: function (item, window) {
                miniCommand.ask(window)
              }
            }] : []),
            {
              label: 'Services',
              role: 'services',
              submenu: []
            },
            {
              type: 'separator'
            },
            {
              label: l('appMenuHide').replace('%n', app.name),
              accelerator: 'CmdOrCtrl+H',
              role: 'hide'
            },
            {
              label: l('appMenuHideOthers'),
              accelerator: 'CmdOrCtrl+Alt+H',
              role: 'hideothers'
            },
            {
              label: l('appMenuShowAll'),
              role: 'unhide'
            },
            {
              type: 'separator'
            },
            quitAction
          ]
        }
      ] : []),
    {
      label: l('appMenuFile'),
      submenu: [
        ...(!options.secondary ? tabTaskActions : []),
        ...(!options.secondary ? [{ type: 'separator' }] : []),
        {
          label: l('appMenuOpenAddress'),
          accelerator: getFormattedKeyMapEntry('enterEditMode'),
          click: function (item, window, event) {
            if (!event.triggeredByAccelerator) {
              sendIPCToWindow(window || windows.getCurrent(), 'openAddress')
            }
          }
        },
        {
          label: l('appMenuOpenFile'),
          accelerator: 'CmdOrCtrl+O',
          click: function (item, window) {
            openFiles(window || windows.getCurrent())
          }
        },
        {
          type: 'separator'
        },
        {
          label: l('appMenuExportTasks'),
          click: function (item, window) {
            sendIPCToWindow(window || windows.getCurrent(), 'exportTasks')
          }
        },
        {
          label: l('appMenuExportBookmarks'),
          click: function (item, window) {
            sendIPCToWindow(window || windows.getCurrent(), 'exportBookmarks')
          }
        },
        {
          label: l('appMenuExportHistory'),
          click: function (item, window) {
            sendIPCToWindow(window || windows.getCurrent(), 'exportHistory')
          }
        },
        {
          type: 'separator'
        },
        // macOS's share menu: there's none on Windows or Linux
        ...(process.platform === 'darwin' ? [{
          id: 'sharePage',
          label: l('appMenuShare'),
          click: function (item, window) {
            sendIPCToWindow(window || windows.getCurrent(), 'sharePage')
          }
        }] : []),
        {
          id: 'savePageAs',
          label: l('appMenuSavePageAs'),
          accelerator: 'CmdOrCtrl+Shift+s',
          click: function (item, window) {
            sendIPCToWindow(window, 'saveCurrentPage')
          }
        },
        {
          id: 'exportPDF',
          label: l('appMenuExportPDF'),
          click: function (item, window) {
            sendIPCToWindow(window || windows.getCurrent(), 'exportPDF')
          }
        },
        {
          id: 'print',
          label: l('appMenuPrint'),
          accelerator: 'CmdOrCtrl+p',
          click: function (item, window) {
            sendIPCToWindow(window, 'print')
          }
        },
        ...(!options.secondary && process.platform === 'linux' ? [{ type: 'separator' }] : []),
        ...(!options.secondary && process.platform === 'linux' ? [quitAction] : [])
      ]
    },
    {
      label: l('appMenuEdit'),
      submenu: [
        {
          label: l('appMenuUndo'),
          accelerator: 'CmdOrCtrl+Z',
          role: 'undo'
        },
        {
          label: l('appMenuRedo'),
          accelerator: 'Shift+CmdOrCtrl+Z',
          role: 'redo'
        },
        {
          type: 'separator'
        },
        {
          label: l('appMenuCut'),
          accelerator: 'CmdOrCtrl+X',
          role: 'cut'
        },
        {
          label: l('appMenuCopy'),
          accelerator: 'CmdOrCtrl+C',
          role: 'copy'
        },
        {
          label: l('appMenuPaste'),
          accelerator: 'CmdOrCtrl+V',
          role: 'paste'
        },
        {
          label: l('appMenuPasteAndMatchStyle'),
          accelerator: 'Shift+CmdOrCtrl+V',
          role: 'pasteAndMatchStyle'
        },
        {
          label: l('appMenuSelectAll'),
          accelerator: 'CmdOrCtrl+A',
          role: 'selectall'
        },
        {
          type: 'separator'
        },
        {
          label: l('appMenuFind'),
          accelerator: 'CmdOrCtrl+F',
          click: function (item, window) {
            sendIPCToWindow(window, 'findInPage')
          }
        },
        ...(!options.secondary && process.platform !== 'darwin' ? [{ type: 'separator' }] : []),
        ...(!options.secondary && process.platform !== 'darwin' ? [preferencesAction] : [])
      ]
    },
    {
      label: l('appMenuView'),
      submenu: [
        ...(!options.secondary ? personalDataItems : []),
        ...(!options.secondary ? [{ type: 'separator' }] : []),
        {
          label: l('appMenuZoomIn'),
          accelerator: 'CmdOrCtrl+Plus',
          click: function (item, window) {
            sendIPCToWindow(window, 'zoomIn')
          }
        },
        // Hidden item to enable shortcut on keyboards where = is on a different physical key than +
        {
          label: l('appMenuZoomIn'),
          accelerator: 'CmdOrCtrl+=',
          click: function (item, window) {
            sendIPCToWindow(window, 'zoomIn')
          },
          visible: false
        },
        {
          label: l('appMenuZoomOut'),
          accelerator: 'CmdOrCtrl+-',
          click: function (item, window) {
            sendIPCToWindow(window, 'zoomOut')
          }
        },
        // Hidden item to enable shortcut on numpad
        {
          label: l('appMenuZoomIn'),
          accelerator: 'CmdOrCtrl+numadd',
          click: function (item, window) {
            sendIPCToWindow(window, 'zoomIn')
          },
          visible: false
        },
        // Hidden item to enable shortcut on numpad
        {
          label: l('appMenuZoomOut'),
          accelerator: 'CmdOrCtrl+numsub',
          click: function (item, window) {
            sendIPCToWindow(window, 'zoomOut')
          },
          visible: false
        },
        {
          label: l('appMenuActualSize'),
          accelerator: 'CmdOrCtrl+0',
          click: function (item, window) {
            sendIPCToWindow(window, 'zoomReset')
          }
        },
        {
          type: 'separator'
        },
        // the bar's popovers and the task menu, from the keyboard too (their buttons may be hidden)
        {
          label: l('appMenuBookmarksPopover'),
          accelerator: getFormattedKeyMapEntry('bookmarksPopover'),
          click: function (item, window, event) {
            if (!event.triggeredByAccelerator) sendIPCToWindow(window, 'bookmarksPopover')
          }
        },
        {
          label: l('appMenuExtensionsPopover'),
          accelerator: getFormattedKeyMapEntry('extensionsPopover'),
          click: function (item, window, event) {
            if (!event.triggeredByAccelerator) sendIPCToWindow(window, 'extensionsPopover')
          }
        },
        {
          label: l('appMenuTaskMenu'),
          accelerator: getFormattedKeyMapEntry('toggleTasks'),
          click: function (item, window, event) {
            if (!event.triggeredByAccelerator) sendIPCToWindow(window, 'toggleTaskOverlay')
          }
        },
        {
          type: 'separator'
        },
        {
          label: l('appMenuToggleSidebar'),
          accelerator: getFormattedKeyMapEntry('toggleSidebar'),
          click: function (item, window, event) {
            // the shortcut itself is handled in the browser UI (js/sidebar.js)
            if (!event.triggeredByAccelerator) {
              sendIPCToWindow(window, 'toggleSidebar')
            }
          }
        },
        {
          label: l('appMenuFullScreen'),
          accelerator: (function () {
            if (process.platform == 'darwin') { return 'Ctrl+Command+F' } else { return 'F11' }
          })(),
          role: 'togglefullscreen'
        }
      ]
    },
    {
      label: l('appMenuDeveloper'),
      submenu: [
        {
          label: l('appMenuInspectPage'),
          accelerator: (function () {
            if (process.platform == 'darwin') { return 'Cmd+Alt+I' } else { return 'Ctrl+Shift+I' }
          })(),
          click: function (item, window) {
            sendIPCToWindow(window, 'inspectPage')
          }
        },
        // this is defined a second time (but hidden) in order to provide two keyboard shortcuts
        {
          label: l('appMenuInspectPage'),
          visible: false,
          accelerator: 'f12',
          click: function (item, window) {
            sendIPCToWindow(window, 'inspectPage')
          }
        },
        ...(isDevelopmentMode || isDebuggingEnabled ?
          [
            {
              type: 'separator'
            },
            {
              label: l('appMenuReloadBrowser'),
              accelerator: (isDevelopmentMode ? 'alt+CmdOrCtrl+R' : undefined),
              /*
              Every window closed and one opened afresh, its tasks read back from the session. As when quitting,
              each window's tasks are kept (main.js, window-tasks-closing): closed one at a time, the windows'
              own tasks went with them. The new window opens once they're gone, so it reads the whole session.
              */
              click: function (item, focusedWindow) {
                const closing = windows.getAll()
                windows.reloadingBrowser = true
                destroyAllViews()
                let left = closing.length
                const reopen = function () {
                  if (--left > 0) return
                  windows.reloadingBrowser = false
                  createWindow()
                }
                if (left === 0) {
                  left = 1
                  reopen()
                  return
                }
                closing.forEach(win => {
                  win.once('closed', reopen)
                  win.closeAnswered = true
                  win.close()
                })
              }
            },
            {
              label: l('appMenuInspectBrowser'),
              accelerator: (function () {
                if (process.platform === 'darwin') { return 'Shift+Cmd+Alt+I' } else { return 'Ctrl+Shift+Alt+I' }
              })(),
              click: function (item, focusedWindow) {
                if (focusedWindow) getWindowWebContents(focusedWindow)?.toggleDevTools()
              }
            },
            {
              label: 'Inspect Places Service',
              click: function (item, focusedWindow) {
                placesWindow.webContents.openDevTools({ mode: 'detach' })
              }
            }
          ] : [])
      ]
    },
    ...(process.platform === 'darwin' ? [
      {
        label: l('appMenuWindow'),
        role: 'window',
        submenu: [
          {
            label: l('appMenuMinimize'),
            accelerator: 'CmdOrCtrl+M',
            role: 'minimize'
          },
          {
            label: l('appMenuClose'),
            accelerator: 'CmdOrCtrl+W',
            click: function (item, window) {
              if (windows.getAll().length > 0 && !windows.getAll().some(win => win.isFocused())) {
                // a devtools window is focused, close it
                var contents = webContents.getAllWebContents()
                for (var i = 0; i < contents.length; i++) {
                  if (contents[i].isDevToolsFocused()) {
                    contents[i].closeDevTools()
                    return
                  }
                }
              }
            // otherwise, this event will be handled in the main window
            }
          },
          {
            label: l('appMenuAlwaysOnTop'),
            type: 'checkbox',
            checked: settings.get('windowAlwaysOnTop') || false,
            click: function (item, window) {
              windows.getAll().forEach(function(win) {
                win.setAlwaysOnTop(item.checked)
              })
              settings.set('windowAlwaysOnTop', item.checked)
            }
          },
          {
            type: 'separator'
          },
          // the tab in front to a window of its own (js/navbar/tabContextMenu.js moveToNewWindow)
          {
            label: l('appMenuMoveTabToNewWindow'),
            accelerator: getFormattedKeyMapEntry('moveTabToNewWindow'),
            click: function (item, window, event) {
              if (!event.triggeredByAccelerator) {
                sendIPCToWindow(window || windows.getCurrent(), 'moveTabToNewWindow')
              }
            }
          },
          {
            type: 'separator'
          },
          {
            label: l('appMenuBringToFront'),
            role: 'front'
          }
        ]
      }
    ] : []),
    {
      label: l('appMenuHelp'),
      role: 'help',
      submenu: [
        {
          label: l('appMenuReportBug'),
          click: function () {
            openTabInWindow('https://github.com/minie-labs/mini/issues/new')
          }
        },
        {
          label: l('appMenuViewGithub'),
          click: function () {
            openTabInWindow('https://github.com/minie-labs/mini')
          }
        },
        ...(process.platform !== 'darwin' ? [{ type: 'separator' }] : []),
        ...(process.platform !== 'darwin' ? [{
          label: l('appMenuAbout').replace('%n', app.name),
          click: function (item, window) {
            var info = [
              'Mini ' + miniVersionString(),
              'Chromium v' + process.versions.chrome
            ]
            miniDialog.show(windows.getCurrent(), {
              kind: 'info',
              title: l('appMenuAbout').replace('%n', app.name),
              detail: info.join('\n'),
              buttons: [l('closeDialog')]
            })
          }
        }] : [])
      ]
    },
    ...(options.secondary && process.platform !== 'darwin' ? [{ type: 'separator' }] : []),
    ...(options.secondary && process.platform !== 'darwin' ? [quitAction] : [])
  ]
  return Menu.buildFromTemplate(template)
}

function createDockMenu () {
  // create the menu. based on example from https://github.com/electron/electron/blob/master/docs/tutorial/desktop-environment-integration.md#custom-dock-menu-macos
  if (process.platform === 'darwin') {
    var Menu = electron.Menu

    var template = [
      {
        label: l('appMenuNewTab'),
        click: function (item, window) {
          sendIPCToWindow(window, 'addTab')
        }
      },
      {
        label: l('appMenuNewPrivateTab'),
        click: function (item, window) {
          sendIPCToWindow(window, 'addPrivateTab')
        }
      },
      {
        label: l('appMenuNewTask'),
        click: function (item, window) {
          sendIPCToWindow(window, 'addTask')
        }
      },
      {
        label: l('appMenuNewWindow'),
        click: function () {
          createWindow()
        }
      },
      {
        label: l('appMenuNewPrivateWindow'),
        click: function () {
          createWindow({ privateWindow: true })
        }
      }
    ]

    var dockMenu = Menu.buildFromTemplate(template)
    app.dock.setMenu(dockMenu)
  }
}

// Mini › Check for Updates…, as the update stands: Install Update while it waits for you, Downloading
// Update… while it comes in, Download Update… where Mini can't replace itself, Restart to Update once ready
function updateMenuItem () {
  const u = miniUpdater
  if (u.state === 'ready') {
    return { label: l('updateMenuRestart'), click: () => u.install() }
  }
  if (u.state === 'downloading') {
    return { label: l('updateMenuDownloading'), enabled: false }
  }
  if (u.state === 'available') {
    return u.canReplace()
      ? { label: l('updateMenuInstall'), click: () => u.check({ byHand: true, fetch: true }) }
      : { label: l('updateMenuDownload'), click: () => electron.shell.openExternal(u.pageURL) }
  }
  return {
    label: l('updateMenuCheck'),
    enabled: u.state !== 'checking',
    click: () => u.check({ byHand: true }).then(function (info) {
      // asked by hand: the answer, when there's nothing newer or it couldn't look
      if (info.state === 'latest' || info.state === 'error') {
        const win = windows.getCurrent()
        if (!win) return
        miniDialog.show(win, {
          kind: 'info',
          title: info.state === 'latest' ? l('updateUpToDate') : l('updateCheckFailed'),
          detail: info.state === 'latest' ? l('updateUpToDateDetail').replace('%s', info.current) : info.error,
          buttons: [l('closeDialog')],
          defaultId: 0,
          cancelId: 0
        }).catch(() => {})
      }
    })
  }
}

// File > New Task: greyed out while a private window is in front, whose tasks are all private (New Private Task)
function updateNewTaskItem (win = windows.getCurrent()) {
  const item = typeof mainMenu !== 'undefined' && mainMenu && mainMenu.getMenuItemById('newTask')
  if (!item) return
  const state = win && !win.isDestroyed() && windows.openWindows.some(w => w.win === win) ? windows.getState(win) : null
  item.enabled = !(state && state.privateWindow)
}

/*
The File menu's items that need something to act on, greyed out when the window in front hasn't it (each
window says, js/menuRenderer.js): Reopen Closed Tab, a closed tab or a task from before to return to; Share…,
Save Page As…, Export as PDF… and Print…, a page (not a new tab, or one of Mini's own pages)
*/
function updateFileMenuItems (win = windows.getCurrent(), menu = typeof mainMenu !== 'undefined' ? mainMenu : null) {
  if (!menu) return
  const known = win && !win.isDestroyed() && windows.openWindows.some(w => w.win === win)
  const state = (known && windows.getState(win).menuState) || {}
  const set = function (id, enabled) {
    const item = menu.getMenuItemById(id)
    if (item) item.enabled = !!enabled
  }
  set('reopenClosedTab', state.reopenClosedTab)
  ;['sharePage', 'savePageAs', 'print'].forEach(id => set(id, state.page))
  set('exportPDF', state.exportPDF)
}

// File > Open File…: files chosen, each in a tab, as a file opened from outside Mini is
/*
File › Open File…: only what Mini can show in a tab, as Search's has it, the rest greyed out: a page, a PDF (in
Mini's viewer), a picture or a text file. Search's list, without what Chromium can't show (web archives, HEIC,
TIFF), and with saved pages (.mht), which Mini opens.
*/
const openableFiles = ['html', 'htm', 'xhtml', 'mht', 'mhtml', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'txt']

async function openFiles (win) {
  const options = { properties: ['openFile', 'multiSelections'], filters: [{ name: l('appMenuOpenFileTypes'), extensions: openableFiles }] }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (result.canceled) return
  result.filePaths.forEach(function (file) {
    sendIPCToWindow(win, 'addTab', { url: pathToFileURL(file).href })
  })
}

// the menu bar again, with the item as it now stands
function refreshUpdateMenu () {
  if (typeof mainMenu === 'undefined' || !mainMenu || process.platform !== 'darwin') return
  mainMenu = buildAppMenu()
  Menu.setApplicationMenu(mainMenu)
  updateNewTaskItem()
  updateFileMenuItems()
}
