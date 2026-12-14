const { ipcRenderer } = require('electron')

const settings = require('util/settings/settings.js')
const webviews = require('webviews.js')
const keybindings = require('keybindings.js')
const passwordUrlUtils = require('./passwordUrlUtils.js')

const Bitwarden = require('js/passwordManager/bitwarden.js')
const OnePassword = require('js/passwordManager/onePassword.js')
const Keychain = require('js/passwordManager/keychain.js')

const PasswordManagers = {
  // List of supported password managers. Each password manager is expected to
  // have getSuggestions(domain) method that returns a Promise with credentials
  // suggestions matching given domain name.
  managers: [
    new Bitwarden(),
    new OnePassword(),
    new Keychain()
  ],
  // Returns an active password manager, which is the one that is selected in app's
  // settings.
  getActivePasswordManager: function () {
    if (PasswordManagers.managers.length === 0) {
      return null
    }

    const managerSetting = settings.get('passwordManager')
    if (managerSetting == null) {
      return PasswordManagers.managers.find(mgr => mgr.name === 'Built-in password manager')
    }

    return PasswordManagers.managers.find(mgr => mgr.name === managerSetting.name)
  },
  getConfiguredPasswordManager: async function () {
    const manager = PasswordManagers.getActivePasswordManager()
    if (!manager) {
      return null
    }

    const configured = await manager.checkIfConfigured()
    if (!configured) {
      return null
    }

    return manager
  },
  // Shows a prompt dialog for password store's master password.
  promptForMasterPassword: async function (manager) {
    return new Promise((resolve, reject) => {
      const { password } = ipcRenderer.sendSync('prompt', {
        text: l('passwordManagerUnlock').replace('%p', manager.name),
        values: [{ placeholder: l('password'), id: 'password', type: 'password' }],
        ok: l('dialogConfirmButton'),
        cancel: l('dialogSkipButton'),
        height: 175
      })
      if (password === null || password === '') {
        reject(new Error('No password provided'))
      } else {
        resolve(password)
      }
    })
  },
  unlock: async function (manager) {
    let success = false
    while (!success) {
      let password
      try {
        password = await PasswordManagers.promptForMasterPassword(manager)
      } catch (e) {
        // dialog was canceled
        break
      }
      try {
        success = await manager.unlockStore(password)
      } catch (e) {
        // incorrect password, prompt again
      }
    }
    return success
  },
  // Binds IPC events.
  /*
  A login with its password, for filling: Touch ID first if Settings › Passwords › Ask before filling is on
  (main/keychainService.js: a minute's grace per site). null if that's declined or it's gone.
  */
  withPassword: async function (manager, login, hostname) {
    if (settings.get('passwordsAskBeforeFilling') === true && manager.prove) {
      const ok = await manager.prove(passwordUrlUtils.siteOf(hostname.replace(/^www\./, '')), l('passwordsFillReason').replace('%s', hostname.replace(/^www\./, '')))
      if (!ok) return null
    }
    const password = await manager.getPassword(login.domain, login.username)
    return password == null ? null : { ...login, password }
  },
  /*
  The username sent on a two-step sign-in's first step (Google, Microsoft, Apple: the email, then the
  password on a page of its own), kept for the tab and the site for ten minutes: the password step is
  offered that login first, and a password saved there is saved under it.
  */
  recentUsernames: new Map(), // tab -> { site, username, at }
  rememberUsername: function (tab, url, username) {
    if (!username) return
    PasswordManagers.recentUsernames.set(tab, { site: passwordUrlUtils.siteOf(url.hostname), username, at: Date.now() })
  },
  recentUsername: function (tab, url) {
    const kept = PasswordManagers.recentUsernames.get(tab)
    if (!kept || kept.site !== passwordUrlUtils.siteOf(url.hostname) || Date.now() - kept.at > 10 * 60 * 1000) {
      return ''
    }
    return kept.username
  },
  initialize: function () {
    // Called when page preload script detects a form with username and password.
    webviews.bindIPC('password-autofill', function (tab, args, frameId, frameURL) {
      // it's important to use frameURL here and not the tab URL, because the domain of the
      // requesting iframe may not match the domain of the top-level page
      let frameURLObject = null

      try {
        frameURLObject = new URL(frameURL)
      } catch (e) {
        console.warn("Failed to parse url in password-autofill event", e)
        return
      }

      if (!passwordUrlUtils.urlSupportedForPasswordManagement(frameURLObject)) {
        console.warn(`URL ${frameURLObject} is not supported for password management, skipping`)
        return
      }

      // asked for by the page itself (a login form found), not by a click on the key or the shortcut:
      // it never asks to unlock a password manager, and says nothing when there's nothing saved
      const automatic = !!(args && args[0] && args[0].automatic)

      PasswordManagers.getConfiguredPasswordManager().then(async (manager) => {
        if (!manager) {
          return
        }

        if (!manager.isUnlocked()) {
          if (automatic) {
            return
          }
          const unlocked = await PasswordManagers.unlock(manager)
          if (!unlocked) {
            console.warn('Failed to unlock password manager')
            return
          }
        }

        const passwordDomain = passwordUrlUtils.getSavedKeyForUrl(frameURLObject)
        // where the logins are kept, named at the foot of the list (Mini's own: the keychain)
        const source = manager.getLogins ? 'keychain' : manager.name
        const sendMatch = credentials => webviews.callAsync(tab, 'sendToFrame', [frameId, 'password-autofill-match', {
          credentials,
          hostname: frameURLObject.hostname,
          automatic,
          source,
          site: passwordUrlUtils.siteOf(frameURLObject.hostname)
        }])

        // Mini's own: the logins without their passwords (no keychain), each password read once it's chosen
        if (manager.getLogins) {
          try {
            let logins = await manager.getLogins(passwordDomain)
            if (logins === null) {
              // which there are isn't known without reading the keychain, once (it's written down beside it
              // from then on, main/keychainService.js): read now, or a profile's first login pages are offered
              // nothing until a login is filled by hand
              logins = (await manager.getSuggestions(passwordDomain)).map(({ password, ...login }) => login)
            }
            // the key or the shortcut, and one login: filled straight away
            if (!automatic && logins.length === 1) {
              const login = await PasswordManagers.withPassword(manager, logins[0], frameURLObject.hostname)
              if (login) sendMatch([login])
              return
            }
            sendMatch(logins)
          } catch (e) {
            console.error('Failed to get password suggestions: ' + e.message)
          }
          return
        }

        manager.getSuggestions(passwordDomain).then(credentials => {
          if (credentials != null) {
            sendMatch(credentials)
          }
        }).catch(e => {
          console.error('Failed to get password suggestions: ' + e.message)
        })
      })
    })

    // a login chosen in the list under a field: its password, if it's one of this frame's site's
    webviews.bindIPC('password-autofill-fill', async function (tab, args, frameId, frameURL) {
      const wanted = args && args[0]
      let frameURLObject
      try {
        frameURLObject = new URL(frameURL)
      } catch (e) {
        return
      }
      if (!wanted || !passwordUrlUtils.urlSupportedForPasswordManagement(frameURLObject)) {
        return
      }
      const manager = await PasswordManagers.getConfiguredPasswordManager()
      if (!manager || !manager.getLogins) {
        return
      }
      const passwordDomain = passwordUrlUtils.getSavedKeyForUrl(frameURLObject)
      const logins = (await manager.getLogins(passwordDomain)) || []
      const login = logins.find(l => l.domain === wanted.domain && l.username === wanted.username)
      if (!login) {
        return
      }
      const filled = await PasswordManagers.withPassword(manager, login, frameURLObject.hostname)
      if (filled) {
        webviews.callAsync(tab, 'sendToFrame', [frameId, 'password-autofill-fill-result', {
          hostname: frameURLObject.hostname,
          username: filled.username,
          password: filled.password
        }])
      }
    })

    webviews.bindIPC('password-autofill-check', function (tab, args, frameId, frameURL) {
      if (PasswordManagers.getActivePasswordManager()) {
        let username = ''
        try {
          username = PasswordManagers.recentUsername(tab, new URL(frameURL))
        } catch (e) {}
        webviews.callAsync(tab, 'sendToFrame', [frameId, 'password-autofill-enabled', { username }])
      }
    })

    // a two-step sign-in's first step sent: its username kept for the next
    webviews.bindIPC('password-username-entered', function (tab, args, frameId, frameURL) {
      try {
        const url = new URL(frameURL)
        if (typeof args[0] === 'string' && passwordUrlUtils.urlSupportedForPasswordManagement(url)) {
          PasswordManagers.rememberUsername(tab, url, args[0].slice(0, 320))
        }
      } catch (e) {}
    })

    keybindings.defineShortcut('fillPassword', function () {
      webviews.callAsync(tabs.getSelected(), 'send', ['password-autofill-shortcut'])
    })

  }
}

module.exports = PasswordManagers
