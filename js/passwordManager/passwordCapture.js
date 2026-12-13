const webviews = require('webviews.js')
const settings = require('util/settings/settings.js')
const PasswordManagers = require('passwordManager/passwordManager.js')
const passwordUrlUtils = require('./passwordUrlUtils.js')
const icons = require('util/icons.js')
const motion = require('util/motion.js')

const passwordCapture = {
  bar: document.getElementById('password-capture-bar'),
  description: document.getElementById('password-capture-description'),
  usernameInput: document.getElementById('password-capture-username'),
  passwordInput: document.getElementById('password-capture-password'),
  revealButton: document.getElementById('password-capture-reveal-password'),
  saveButton: document.getElementById('password-capture-save'),
  neverSaveButton: document.getElementById('password-capture-never-save'),
  closeButton: document.getElementById('password-capture-ignore'),
  currentDomain: null,
  showCaptureBar: function (username, password) {
    // "Save password for <the site>?", the site in the ink and the rest quieter
    const [before, after] = l('passwordCaptureSavePassword').split('%s')
    const site = document.createElement('strong')
    site.textContent = passwordCapture.currentDomain
    passwordCapture.description.replaceChildren(before || '', site, after || '')
    passwordCapture.description.title = passwordCapture.description.textContent
    passwordCapture.bar.hidden = false

    passwordCapture.setRevealed(false)

    passwordCapture.usernameInput.value = username || ''
    passwordCapture.passwordInput.value = password || ''

    // the question takes the tabs' place, across the whole window, until it's answered: the tabs can't
    // come out over it (folded away with mod+S, they'd cover it), and it never hides under them
    const sidebar = require('sidebar.js')
    sidebar.endPeek({ immediately: true })
    document.body.classList.add('saving-password')
    sidebar.apply()
  },
  hideCaptureBar: async function (options) {
    // answered: it fades away first, then the tabs come back as they were, out or folded away (at once
    // when another question takes its place)
    const bar = passwordCapture.bar
    const immediately = options && options.immediately === true
    if (!immediately && !bar.hidden && bar.animate && !motion.reduced()) {
      await bar.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }], { duration: 140, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }).finished.catch(() => {})
      bar.getAnimations().forEach(a => a.cancel())
    }
    document.body.classList.remove('saving-password')
    require('sidebar.js').apply()

    passwordCapture.bar.hidden = true
    passwordCapture.usernameInput.value = ''
    passwordCapture.passwordInput.value = ''
    passwordCapture.currentDomain = null
  },
  // the password shown or hidden; the eye says which it would do
  setRevealed: function (revealed) {
    passwordCapture.passwordInput.type = revealed ? 'text' : 'password'
    passwordCapture.revealButton.innerHTML = icons.svg(revealed ? 'eyeOff' : 'eye')
    passwordCapture.revealButton.title = revealed ? l('passwordCaptureHide') : l('passwordCaptureShow')
  },
  togglePasswordVisibility: function () {
    passwordCapture.setRevealed(passwordCapture.passwordInput.type === 'password')
  },
  handleRecieveCredentials: function (tab, args, frameId, frameURL) {
    var receivedURL

    try {
      receivedURL = new URL(args[0][0])
    } catch (e) {
      console.warn(e)
      return
    }

    // the page's word for where it is, held to the frame's own: the same site (a sign-in sent as the page moves
    // on, or by script that changed the address, still reaches here with the address it was typed on)
    let frameURLObject
    try {
      frameURLObject = new URL(frameURL)
    } catch (e) {
      return
    }
    if (receivedURL.protocol !== frameURLObject.protocol || passwordUrlUtils.siteOf(receivedURL.hostname) !== passwordUrlUtils.siteOf(frameURLObject.hostname)) {
      console.warn(`Received URL ${args[0][0]} is not on the frame's site ${frameURL}`)
      return
    }

    if (!passwordUrlUtils.urlSupportedForPasswordManagement(receivedURL)) {
      console.warn(`URL ${receivedURL} is not supported for password management`)
      return
    }

    const domain = passwordUrlUtils.getSavedKeyForUrl(receivedURL)

    if (settings.get('passwordsNeverSaveDomains') && settings.get('passwordsNeverSaveDomains').includes(domain)) {
      return
    }

    // no username on this step (a two-step sign-in's password page): the one sent on the step before
    var username = args[0][1] || PasswordManagers.recentUsername(tab, receivedURL) || ''
    var password = args[0][2] || ''
    if (!password) {
      return
    }

    PasswordManagers.getConfiguredPasswordManager().then(function (manager) {
      if (!manager || !manager.saveCredential) {
        // the password can't be saved
        return
      }

      // check if this username/password combo is already saved
      // (Mini's own: the keychain only if this username is saved here already, main/keychainService.js)
      const check = manager.hasLogin
        ? manager.hasLogin(domain, username, password)
        : manager.getSuggestions(domain).then(credentials => credentials.some(cred => cred.username === username && cred.password === password))
      check.then(function (alreadyExists) {
        if (!alreadyExists) {
          if (!passwordCapture.bar.hidden) {
            passwordCapture.hideCaptureBar({ immediately: true })
          }

          passwordCapture.currentDomain = domain
          passwordCapture.showCaptureBar(username, password)
        }
      })
    })
  },
  initialize: function () {
    passwordCapture.usernameInput.placeholder = l('username')
    passwordCapture.passwordInput.placeholder = l('password')
    document.getElementById('password-capture-mark').innerHTML = icons.svg('key')
    passwordCapture.setRevealed(false)

    webviews.bindIPC('password-form-filled', passwordCapture.handleRecieveCredentials)

    passwordCapture.saveButton.addEventListener('click', function () {
      if (passwordCapture.usernameInput.checkValidity() && passwordCapture.passwordInput.checkValidity()) {
        PasswordManagers.getConfiguredPasswordManager().then(function (manager) {
          manager.saveCredential(passwordCapture.currentDomain, passwordCapture.usernameInput.value, passwordCapture.passwordInput.value)

          passwordCapture.hideCaptureBar()
        })
      }
    })

    passwordCapture.neverSaveButton.addEventListener('click', function () {
      settings.set('passwordsNeverSaveDomains', (settings.get('passwordsNeverSaveDomains') || []).concat([passwordCapture.currentDomain]))
      passwordCapture.hideCaptureBar()
    })

    passwordCapture.closeButton.addEventListener('click', passwordCapture.hideCaptureBar)
    passwordCapture.revealButton.addEventListener('click', passwordCapture.togglePasswordVisibility)
  }
}

module.exports = passwordCapture
