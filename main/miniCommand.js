/*
The mini command, on a Mac (Mini › Install "mini" Command…): typed in Terminal as `mini <url>`, `mini -s words`,
`mini file.html`, it starts Mini (or hands the running one what's typed), as on Linux, where the package puts
`mini` on the PATH itself. A Mac app is dragged into place, with nothing run as it's installed, so it's put
there from here, as code editors put theirs: a small script in /usr/local/bin, which every Terminal has on its
PATH (/etc/paths), that runs this copy of Mini with what was typed. Mini leaves the terminal at once
(main/main.js).

/usr/local/bin may be the Mac's own, needing an administrator: then macOS asks for a password, in its own
window. A mini there that isn't Mini's is never written over. Asked again with it in place, it offers to take
it away.
*/
const miniCommand = {
  PATH: '/usr/local/bin/mini',
  MARK: '# Mini\'s command',

  script: function () {
    return '#!/bin/sh\n' +
      miniCommand.MARK + ' (Mini › Install "mini" Command): runs Mini with what\'s typed after it.\n' +
      'exec "' + app.getPath('exe').replace(/(["\\$`])/g, '\\$1') + '" "$@"\n'
  },

  // 'ours' (as this copy would write it), 'stale' (Mini's, for a copy since moved), 'other', or 'none'
  state: function () {
    let text
    try {
      text = fs.readFileSync(miniCommand.PATH, 'utf8')
    } catch (e) {
      try {
        fs.lstatSync(miniCommand.PATH)
        return 'other' // there, but not a file to read (a link to something gone, say)
      } catch (e2) {
        return 'none'
      }
    }
    if (text === miniCommand.script()) return 'ours'
    return text.includes(miniCommand.MARK) ? 'stale' : 'other'
  },

  // as the user, where that's allowed; otherwise as an administrator, macOS asking for the password
  run: function (shell) {
    try {
      require('child_process').execFileSync('/bin/sh', ['-c', shell], { stdio: 'ignore' })
      return true
    } catch (e) {}
    const quoted = shell.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    try {
      require('child_process').execFileSync('/usr/bin/osascript', ['-e',
        'do shell script "' + quoted + '" with prompt "' + l('commandInstallPrompt').replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '" with administrator privileges'
      ], { stdio: 'ignore' })
      return true
    } catch (e) {
      return false // the password asked for and cancelled, or refused
    }
  },

  install: function () {
    const temp = path.join(app.getPath('temp'), 'mini-command-' + process.pid)
    try {
      fs.writeFileSync(temp, miniCommand.script(), { mode: 0o755 })
    } catch (e) {
      return false
    }
    const q = s => "'" + s.replace(/'/g, "'\\''") + "'"
    const ok = miniCommand.run('mkdir -p /usr/local/bin && cp ' + q(temp) + ' ' + q(miniCommand.PATH) + ' && chmod 755 ' + q(miniCommand.PATH))
    try { fs.unlinkSync(temp) } catch (e) {}
    return ok && miniCommand.state() === 'ours'
  },

  remove: function () {
    return miniCommand.run("rm -f '" + miniCommand.PATH + "'") && miniCommand.state() === 'none'
  },

  // the menu item's: install it, or say it's there and offer to take it away
  ask: async function (win) {
    const state = miniCommand.state()
    if (state === 'other') {
      await miniDialog.show(win, {
        kind: 'warning',
        title: l('commandOtherTitle'),
        detail: l('commandOtherDetail').replace('%s', miniCommand.PATH),
        buttons: [l('closeDialog')],
        defaultId: 0,
        cancelId: 0
      })
      return
    }
    if (state === 'ours') {
      const { response } = await miniDialog.show(win, {
        kind: 'info',
        title: l('commandInstalledTitle'),
        detail: l('commandInstalledDetail'),
        buttons: [l('commandRemove'), l('closeDialog')],
        defaultId: 1,
        cancelId: 1
      })
      if (response === 0 && !miniCommand.remove()) {
        miniCommand.failed(win, l('commandRemoveFailed'))
      }
      return
    }
    // none, or Mini's for a copy that's moved: put in place for this one
    if (miniCommand.install()) {
      await miniDialog.show(win, {
        kind: 'info',
        title: l('commandInstalledTitle'),
        detail: l('commandInstalledDetail'),
        buttons: [l('closeDialog')],
        defaultId: 0,
        cancelId: 0
      })
    } else {
      miniCommand.failed(win, l('commandInstallFailed'))
    }
  },

  failed: function (win, detail) {
    miniDialog.show(win, {
      kind: 'warning',
      title: l('commandFailedTitle'),
      detail: detail,
      buttons: [l('closeDialog')],
      defaultId: 0,
      cancelId: 0
    }).catch(() => {})
  }
}
