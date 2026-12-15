const webviews = require('webviews.js')
const settings = require('util/settings/settings.js')
const PasswordManagers = require('passwordManager/passwordManager.js')
const modalMode = require('modalMode.js')
const { ipcRenderer } = require('electron')
const papaparse = require('papaparse')

const passwordViewer = {
  container: document.getElementById('password-viewer'),
  listContainer: document.getElementById('password-viewer-list'),
  emptyHeading: document.getElementById('password-viewer-empty'),
  closeButton: document.querySelector('#password-viewer .modal-close-button'),
  exportButton: document.getElementById('password-viewer-export'),
  importButton: document.getElementById('password-viewer-import'),
  addButton: document.getElementById('password-viewer-add'),
  createCredentialListElement: function (credential) {
    var container = document.createElement('div')

    var domainEl = document.createElement('span')
    domainEl.className = 'domain-name'
    domainEl.textContent = credential.domain
    container.appendChild(domainEl)

    var usernameEl = document.createElement('input')
    usernameEl.value = credential.username
    usernameEl.disabled = true
    container.appendChild(usernameEl)

    var passwordEl = document.createElement('input')
    passwordEl.type = 'password'
    // dots until it's shown, and again once it's hidden: the password is here only while it's on screen
    const dots = '••••••••'
    passwordEl.value = dots
    passwordEl.disabled = true
    container.appendChild(passwordEl)

    var revealButton = document.createElement('button')
    revealButton.className = 'i carbon:view'
    revealButton.addEventListener('click', async function () {
      if (passwordEl.type === 'password') {
        // read now, and only for you, each time it's shown (Touch ID or the Mac's password)
        const manager = await PasswordManagers.getConfiguredPasswordManager()
        if (manager.proveNow && !(await manager.proveNow(l('passwordsShowReason')))) {
          return
        }
        const password = await manager.getPassword(credential.domain, credential.username)
        // gone, or the list closed while it was asking
        if (password == null || !container.isConnected) {
          return
        }
        passwordEl.value = password
        passwordEl.type = 'text'
        revealButton.classList.remove('carbon:view')
        revealButton.classList.add('carbon:view-off')
      } else {
        passwordEl.type = 'password'
        passwordEl.value = dots
        revealButton.classList.add('carbon:view')
        revealButton.classList.remove('carbon:view-off')
      }
    })
    container.appendChild(revealButton)

    var deleteButton = document.createElement('button')
    deleteButton.className = 'i carbon:trash-can'
    container.appendChild(deleteButton)

    deleteButton.addEventListener('click', function () {
      if (confirm(l('deletePassword').replace('%s', credential.domain))) {
        PasswordManagers.getConfiguredPasswordManager().then(function (manager) {
          manager.deleteCredential(credential.domain, credential.username)
          container.remove()
          passwordViewer._updatePasswordListFooter()
        })
      }
    })

    return container
  },
  // a passkey Mini keeps (main/miniPasskeys.js): its site, its account, and that it's a passkey; deleted here
  createPasskeyElement: function (passkey) {
    var container = document.createElement('div')

    var domainEl = document.createElement('span')
    domainEl.className = 'domain-name'
    domainEl.textContent = passkey.rpId
    container.appendChild(domainEl)

    var usernameEl = document.createElement('input')
    usernameEl.value = passkey.userName || passkey.displayName || ''
    usernameEl.disabled = true
    container.appendChild(usernameEl)

    var descriptionEl = document.createElement('span')
    descriptionEl.className = 'description'
    descriptionEl.textContent = l('passkeyListLabel')
    container.appendChild(descriptionEl)

    var deleteButton = document.createElement('button')
    deleteButton.className = 'i carbon:trash-can'
    container.appendChild(deleteButton)

    deleteButton.addEventListener('click', async function () {
      if (confirm(l('passkeyDeleteConfirm').replace('%s', passkey.rpId))) {
        await ipcRenderer.invoke('passkeyDelete', passkey.id)
        container.remove()
        passwordViewer._updatePasswordListFooter()
      }
    })

    return container
  },
  createNeverSaveDomainElement: function (domain) {
    var container = document.createElement('div')

    var domainEl = document.createElement('span')
    domainEl.className = 'domain-name'
    domainEl.textContent = domain
    container.appendChild(domainEl)

    var descriptionEl = document.createElement('span')
    descriptionEl.className = 'description'
    descriptionEl.textContent = l('savedPasswordsNeverSavedLabel')
    container.appendChild(descriptionEl)

    var deleteButton = document.createElement('button')
    deleteButton.className = 'i carbon:trash-can'
    container.appendChild(deleteButton)

    deleteButton.addEventListener('click', function () {
      settings.set('passwordsNeverSaveDomains', settings.get('passwordsNeverSaveDomains').filter(d => d !== domain))
      container.remove()
      passwordViewer._updatePasswordListFooter()
    })

    return container
  },
  /*
  The list's order: A to Z by site (www. left off), then by account; sites reached by their number (127.0.0.1,
  192.168.1.1, [::1]) and localhost at the bottom, after every named one.
  */
  byNumber: function (domain) {
    const host = (domain || '').toLowerCase().replace(/^\[(.*)\](:\d+)?$/, '$1').replace(/^([^:]*):\d+$/, '$1')
    return host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || (host.includes(':') && /^[0-9a-f:.]+$/.test(host))
  },
  sortLogins: function (list, domainOf, nameOf) {
    const site = d => (d || '').toLowerCase().replace(/^www\./, '')
    const compare = (a, b) => (a || '').localeCompare(b || '', undefined, { sensitivity: 'base', numeric: true })
    return list.slice().sort((a, b) =>
      passwordViewer.byNumber(domainOf(a)) - passwordViewer.byNumber(domainOf(b)) ||
      compare(site(domainOf(a)), site(domainOf(b))) ||
      compare(nameOf(a), nameOf(b)))
  },
  _renderPasswordList: function (credentials) {
    empty(passwordViewer.listContainer)

    passwordViewer.sortLogins(credentials, c => c.domain, c => c.username).forEach(function (cred) {
      passwordViewer.listContainer.appendChild(passwordViewer.createCredentialListElement(cred))
    })

    // the passkeys after the passwords, once they're read (from beside their file: no keychain)
    const passwordsEnd = document.createComment('passkeys')
    passwordViewer.listContainer.appendChild(passwordsEnd)
    ipcRenderer.invoke('passkeyAll').then(function (passkeys) {
      if (!passwordsEnd.isConnected) return
      passwordViewer.sortLogins(passkeys || [], p => p.rpId, p => p.userName || p.displayName).forEach(function (passkey) {
        passwordViewer.listContainer.insertBefore(passwordViewer.createPasskeyElement(passkey), passwordsEnd)
      })
      passwordViewer._updatePasswordListFooter()
    }).catch(() => {})

    const neverSaveDomains = settings.get('passwordsNeverSaveDomains') || []

    passwordViewer.sortLogins(neverSaveDomains, d => d, () => '').forEach(function (domain) {
      passwordViewer.listContainer.appendChild(passwordViewer.createNeverSaveDomainElement(domain))
    })

    passwordViewer._updatePasswordListFooter()
  },
  _updatePasswordListFooter: function () {
    const hasCredentials = (passwordViewer.listContainer.children.length !== 0)
    passwordViewer.emptyHeading.hidden = hasCredentials
    // passwords only: passkeys can't be exported
    passwordViewer.exportButton.hidden = !passwordViewer.listContainer.querySelector('input[type=password]')
  },
  /*
  The logins to list: Mini's own without their passwords, from beside the file, so opening the list reads
  nothing from the keychain (only the first time, before there's anything beside it).
  */
  listCredentials: async function (manager) {
    if (manager.getLogins) {
      const logins = await ipcRenderer.invoke('credentialStoreGetLogins')
      if (logins) {
        return logins
      }
      return (await manager.getAllCredentials()).map(({ password, ...login }) => login)
    }
    return manager.getAllCredentials()
  },
  show: function () {
    PasswordManagers.getConfiguredPasswordManager().then(function (manager) {
      if (!manager.getAllCredentials) {
        throw new Error('unsupported password manager')
      }

      passwordViewer.listCredentials(manager).then(function (credentials) {
        webviews.requestBackdrop('passwordViewer')
        modalMode.toggle(true, {
          onDismiss: passwordViewer.hide
        })
        passwordViewer.container.hidden = false

        passwordViewer._renderPasswordList(credentials)
      })
    })
  },
  /*
  A password added by hand, for a site you name: a row at the top of the list with the site, the username
  and the password to fill in, then Save (or Return) and Cancel (or Esc). The site is kept as a login
  saved on it would be (passwordUrlUtils.getSavedKeyForUrl): "https://www.example.com/login" and
  "example.com" are both example.com.
  */
  addCredential: function () {
    const existing = passwordViewer.listContainer.querySelector('.password-viewer-new')
    if (existing) {
      existing.querySelector('input').focus()
      return
    }
    const row = document.createElement('div')
    row.className = 'password-viewer-new'

    const field = function (type, placeholder) {
      const input = document.createElement('input')
      input.type = type
      input.placeholder = placeholder
      input.spellcheck = false
      input.autocomplete = 'off'
      row.appendChild(input)
      return input
    }
    const site = field('text', l('savedPasswordsSitePlaceholder'))
    site.className = 'domain-name'
    const username = field('text', l('savedPasswordsUsernamePlaceholder'))
    const password = field('password', l('savedPasswordsPasswordPlaceholder'))

    const save = document.createElement('button')
    save.className = 'i carbon:checkmark'
    save.title = l('savedPasswordsSave')
    const cancel = document.createElement('button')
    cancel.className = 'i carbon:close'
    cancel.title = l('newTaskDialogCancel')
    row.append(save, cancel)

    const domainOf = function (text) {
      text = text.trim()
      if (!text) return null
      try {
        const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'https://' + text)
        return url.hostname ? require('passwordManager/passwordUrlUtils.js').getSavedKeyForUrl(url) : null
      } catch (e) {
        return null
      }
    }
    const check = function () {
      const ok = !!domainOf(site.value) && !!password.value
      save.disabled = !ok
      site.classList.toggle('invalid', !!site.value.trim() && !domainOf(site.value))
      return ok
    }
    const done = function () {
      row.remove()
      passwordViewer._updatePasswordListFooter()
    }
    const commit = function () {
      if (!check()) {
        ;(domainOf(site.value) ? password : site).focus()
        return
      }
      const domain = domainOf(site.value)
      PasswordManagers.getConfiguredPasswordManager().then(async function (manager) {
        if (!manager || !manager.saveCredential) {
          return
        }
        await manager.saveCredential(domain, username.value, password.value)
        // the list again, with it in its place among the others
        passwordViewer._renderPasswordList(await passwordViewer.listCredentials(manager))
      })
    }
    ;[site, password].forEach(input => input.addEventListener('input', check))
    row.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault()
        commit()
      } else if (e.key === 'Escape') {
        // the row, not the whole window
        e.preventDefault()
        e.stopPropagation()
        done()
      }
    })
    save.addEventListener('click', commit)
    cancel.addEventListener('click', done)
    check()

    passwordViewer.listContainer.prepend(row)
    passwordViewer.emptyHeading.hidden = true
    passwordViewer.listContainer.scrollTop = 0
    site.focus()
  },
  importCredentials: async function () {
    PasswordManagers.getConfiguredPasswordManager().then(async function (manager) {
      if (!manager.importCredentials || !manager.getAllCredentials) {
        throw new Error('unsupported password manager')
      }

      const credentials = await passwordViewer.listCredentials(manager)
      const shouldShowConsent = credentials.length > 0

      if (shouldShowConsent) {
        const securityConsent = ipcRenderer.sendSync('prompt', {
          text: l('importCredentialsConfirmation'),
          ok: l('dialogConfirmButton'),
          cancel: l('dialogSkipButton'),
          width: 400,
          height: 200
        })
        if (!securityConsent) return
      }

      const filePaths = await ipcRenderer.invoke('showOpenDialog', {
        filters: [
          { name: 'CSV', extensions: ['csv'] },
          { name: 'All Files', extensions: ['*'] }
        ]
      })

      if (!filePaths || !filePaths[0]) return

      const fileContents = fs.readFileSync(filePaths[0], 'utf8')

      manager.importCredentials(fileContents).then(function (credentials) {
        if (credentials.length === 0) return
        passwordViewer._renderPasswordList(credentials.map(({ password, ...login }) => login))
      })
    })
  },
  exportCredentials: function () {
    PasswordManagers.getConfiguredPasswordManager().then(function (manager) {
      if (!manager.getAllCredentials) {
        throw new Error('unsupported password manager')
      }

      const securityConsent = ipcRenderer.sendSync('prompt', {
        text: l('exportCredentialsConfirmation'),
        ok: l('dialogConfirmButton'),
        cancel: l('dialogSkipButton'),
        width: 400,
        height: 200
      })
      if (!securityConsent) return

      // every password, in a file: only for you (Touch ID or the Mac's password, every time)
      const proven = manager.proveNow ? manager.proveNow(l('passwordsExportReason')) : Promise.resolve(true)
      proven.then(ok => ok ? manager.getAllCredentials() : []).then(function (credentials) {
        if (credentials.length === 0) return

        const csvData = papaparse.unparse({
          fields: ['url', 'username', 'password'],
          data: credentials.map(credential => [
            `https://${credential.domain}`,
            credential.username,
            credential.password
          ])
        })
        const blob = new Blob([csvData], { type: 'text/csv' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = 'credentials.csv'
        anchor.click()
        URL.revokeObjectURL(url)
      })
    })
  },
  hide: function () {
    webviews.releaseBackdrop('passwordViewer')
    modalMode.toggle(false)
    passwordViewer.container.hidden = true
    // and any password shown with it: listed afresh, in dots, the next time
    empty(passwordViewer.listContainer)
  },
  initialize: function () {
    passwordViewer.exportButton.addEventListener('click', passwordViewer.exportCredentials)
    passwordViewer.importButton.addEventListener('click', passwordViewer.importCredentials)
    passwordViewer.addButton.addEventListener('click', passwordViewer.addCredential)
    passwordViewer.closeButton.addEventListener('click', passwordViewer.hide)
    webviews.bindIPC('showCredentialList', function () {
      passwordViewer.show()
    })
  }
}

module.exports = passwordViewer
