/*
The main process's last line of defence, first in main.build.js so it's in place before anything else runs.
With no handler, Electron shows any error the main process doesn't catch as a dialog ("A JavaScript error
occurred in the main process") and its stack, in a release build too. Whatever the error, the browser
should go on: it's written to the console and to errors.log in Mini's folder (kept small), and nothing is
shown. Each of the causes found is caught where it happens as well; this is for the one not found yet.
*/
;(function () {
  const { app } = require('electron')
  const guardFs = require('fs')
  const guardPath = require('path')
  const maxLogSize = 256 * 1024

  let writing = false
  function record (kind, error) {
    // an error while recording one isn't recorded again
    if (writing) return
    writing = true
    try {
      const text = (error && error.stack) || String(error)
      console.error(kind + ':', text)
      // the folder as Mini has it by now (development mode moves it, main/main.js)
      const file = guardPath.join(app.getPath('userData'), 'errors.log')
      try {
        if (guardFs.statSync(file).size > maxLogSize) guardFs.renameSync(file, file + '.old')
      } catch (e) {}
      guardFs.appendFileSync(file, '[' + new Date().toISOString() + '] ' + app.getVersion() + ' ' + kind + ': ' + text + '\n\n')
    } catch (e) {
    } finally {
      writing = false
    }
  }

  process.on('uncaughtException', function (error) {
    record('Uncaught exception', error)
  })

  /*
  A page closing or navigating while something was being done to it (a script run in it, CSS put in by an
  extension's tabs.insertCSS, which electron-chrome-extensions doesn't wait on) rejects with "Render frame
  was disposed": nothing is wrong, the page is just gone, so it isn't recorded.
  */
  process.on('unhandledRejection', function (reason) {
    if (reason && /Render frame was disposed/.test(reason.message || String(reason))) return
    record('Unhandled promise rejection', reason)
  })
})()
