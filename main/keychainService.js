/* Uses Electron's safeStorage to encrypt a password file - encryption key gets stored in the system keychain */

/*
When Mini asks for the keychain, as Search does (Vault.swift): a password is read only when one is needed:
- you pick a saved login on a page (or press the key, or the fill shortcut),
- you reveal one in Saved Passwords,
- you save, delete, import or export.
Nothing is read because a page with a login form loaded. Reading the file means its key from the keychain
(macOS asks, once a launch, for a build it doesn't yet trust), so which sites have logins and for whom is
kept beside it in passwordIndex.json, no passwords in it, as Chrome keeps its sites and usernames: pages are
offered their logins from that, and the password follows only once one is chosen.

Showing a password, and exporting them, asks on a Mac every time, hidden and shown again included: Touch ID,
or the Mac's own password (where there's no Touch ID, or none set up, the password alone). Filling one with
Settings › Passwords › Ask before filling on asks for Touch ID (where the Mac has it): one yes holds a minute
for that site, and ends when the Mac sleeps or locks.
*/
const passwordIndexPath = path.join(userDataPath, 'passwordIndex.json')

// the sites and usernames, as the file now has them
function writePasswordIndex (credentials) {
  const index = (credentials || []).map(c => ({ domain: c.domain, username: c.username }))
  fsPromises.writeFile(passwordIndexPath, JSON.stringify(index)).catch(e => console.warn('password index', e))
}

// [{ domain, username }], or null when it can't be known without reading the file (it's never been listed)
async function readPasswordIndex () {
  try {
    return JSON.parse(await fsPromises.readFile(passwordIndexPath, 'utf8'))
  } catch (e) {}
  try {
    await fsPromises.access(passwordFilePath)
    return null
  } catch (e) {
    return []
  }
}

const passwordProof = {
  grace: 60 * 1000,
  provenAt: new Map(), // site -> when
  asking: null,
  watching: false,
  watch: function () {
    if (passwordProof.watching) return
    passwordProof.watching = true
    const spend = () => passwordProof.provenAt.clear()
    for (const event of ['lock-screen', 'suspend', 'user-did-resign-active']) {
      try { electron.powerMonitor.on(event, spend) } catch (e) {}
    }
  },
  /*
  true only once Touch ID or the Mac's password says so, now: no grace, and none given. Not behind
  canPromptTouchID, which is false without a fingerprint set up (or with the lid shut): promptTouchID asks
  for the Mac's password then. A second ask while one is up is a no, not a share of its answer. true off
  the Mac, where there's nothing to ask with.
  */
  askAlways: async function (reason) {
    const sp = electron.systemPreferences
    if (process.platform !== 'darwin') return true
    if (passwordProof.asking) return false
    passwordProof.asking = sp.promptTouchID(reason).then(() => true, () => false).finally(() => { passwordProof.asking = null })
    return passwordProof.asking
  },
  // true once Touch ID says so, or within a minute of the last yes for this site; true where there's no Touch ID
  ask: async function (site, reason) {
    const sp = electron.systemPreferences
    if (process.platform !== 'darwin' || !sp.canPromptTouchID || !sp.canPromptTouchID()) {
      return true
    }
    const at = passwordProof.provenAt.get(site)
    if (at && Date.now() - at < passwordProof.grace) {
      return true
    }
    // one question at a time: a second ask meanwhile gets the first's answer
    if (!passwordProof.asking) {
      passwordProof.watch()
      passwordProof.asking = sp.promptTouchID(reason).then(() => true, () => false).finally(() => { passwordProof.asking = null })
    }
    const ok = await passwordProof.asking
    if (ok) passwordProof.provenAt.set(site, Date.now())
    return ok
  }
}


const safeStorage = require('electron').safeStorage
const passwordFilePath = path.join(userDataPath, 'passwordStore')

/*
file format:
{
  version: 1,
  credentials: [
    {
      domain:,
      username:,
      password:
    }
  ]
}
*/

async function readSavedPasswordFile () {
  let file
  try {
    file = await fsPromises.readFile(passwordFilePath)
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.warn(e)
      throw new Error(e)
    }
  }

  if (file) {
    const decryptResult = await safeStorage.decryptStringAsync(file)

    if (decryptResult.shouldReEncrypt) {
      console.warn('shouldReEncrypt=true for saved password file, re-encrypting')
      await writeSavedPasswordFile(decryptResult.result)
    }

    const content = JSON.parse(decryptResult.result)
    writePasswordIndex(content.credentials)
    return content
  } else {
    return {
      version: 1,
      credentials: []
    }
  }
}

async function writeSavedPasswordFile (content) {
  const encrypted = await safeStorage.encryptStringAsync(
    typeof content === 'string' ? content : JSON.stringify(content)
  )
  await fsPromises.writeFile(passwordFilePath, encrypted)
  try {
    writePasswordIndex((typeof content === 'string' ? JSON.parse(content) : content).credentials)
  } catch (e) {}
}

async function credentialStoreSetPasswordBulk (accounts) {
  const fileContent = await readSavedPasswordFile()

  fileContent.credentials = accounts
  await writeSavedPasswordFile(fileContent)
}

async function credentialStoreSetPassword (account) {
  const fileContent = await readSavedPasswordFile()

  // delete duplicate credentials
  for (let i = 0; i < fileContent.credentials.length; i++) {
    if (fileContent.credentials[i].domain === account.domain &&
        fileContent.credentials[i].username === account.username) {
      fileContent.credentials.splice(i, 1)
      i--
    }
  }

  fileContent.credentials.push(account)
  await writeSavedPasswordFile(fileContent)
}

// Serialize all password store operations to prevent concurrent
// reads and writes from overwriting each other's changes.
let passwordStoreQueue = Promise.resolve()

function queuePasswordStoreOperation (operation) {
  const result = passwordStoreQueue.then(operation)

  // Keep the queue usable even if an operation fails.
  passwordStoreQueue = result.catch(() => {})

  return result
}

ipc.handle('credentialStoreSetPasswordBulk', function (event, accounts) {
  return queuePasswordStoreOperation(() =>
    credentialStoreSetPasswordBulk(accounts)
  )
})

ipc.handle('credentialStoreSetPassword', function (event, account) {
  return queuePasswordStoreOperation(() =>
    credentialStoreSetPassword(account)
  )
})

ipc.handle('credentialStoreDeletePassword', function (event, account) {
  return queuePasswordStoreOperation(async () => {
    const fileContent = await readSavedPasswordFile()

    // delete matching credentials
    for (let i = 0; i < fileContent.credentials.length; i++) {
      if (fileContent.credentials[i].domain === account.domain &&
          fileContent.credentials[i].username === account.username) {
        fileContent.credentials.splice(i, 1)
        i--
      }
    }

    return writeSavedPasswordFile(fileContent)
  })
})

ipc.handle('credentialStoreGetCredentials', function () {
  return queuePasswordStoreOperation(async () => {
    return (await readSavedPasswordFile()).credentials
  })
})

// the sites and usernames, without reading the file (null: not known until it's read once)
ipc.handle('credentialStoreGetLogins', function () {
  return readPasswordIndex()
})

// one password, for a login chosen
ipc.handle('credentialStoreGetPassword', function (event, account) {
  return queuePasswordStoreOperation(async () => {
    const found = (await readSavedPasswordFile()).credentials.find(c => c.domain === account.domain && c.username === account.username)
    return found ? found.password : null
  })
})

// whether this exact login is saved already (a form sent): the file is read only if the username is saved there
ipc.handle('credentialStoreHasLogin', function (event, account) {
  return queuePasswordStoreOperation(async () => {
    const index = await readPasswordIndex()
    if (index && !index.some(c => c.domain === account.domain && c.username === account.username)) {
      return false
    }
    return (await readSavedPasswordFile()).credentials.some(c => c.domain === account.domain && c.username === account.username && c.password === account.password)
  })
})

/*
Settings › Passwords › Delete All Saved Passwords: every password Mini keeps, gone, after a yes in Mini's dialog
and Touch ID (or the Mac's password). Only Settings asks (a page can't), and a file that can't be read (its key
lost) is set aside as passwordStore.unreadable, not deleted, so an empty store can start over.
*/
ipc.on('deleteAllPasswords', async function (e) {
  let url = ''
  try { url = e.sender.getURL() } catch (err) {}
  if (!url.startsWith('mini://app/pages/settings/')) return
  const win = miniPasskeys.windowOf(e.sender)
  const index = await readPasswordIndex()
  const count = index ? index.length : null
  // this Mac's passkeys too, if ticked (a store that can't be listed: offered all the same)
  const passkeys = await miniPasskeys.index().catch(() => null)
  const passkeyCount = passkeys ? passkeys.length : null
  if (count === 0 && passkeyCount === 0) {
    await miniDialog.show(win, { kind: 'info', title: l('passwordsDeleteAllNone'), buttons: [l('dialogConfirmButton')] })
    return
  }
  const answer = await miniDialog.show(win, {
    kind: 'warning',
    title: l('passwordsDeleteAllTitle'),
    detail: !count ? l('passwordsDeleteAllDetail')
      : count === 1 ? l('passwordsDeleteAllDetailOne') : l('passwordsDeleteAllDetailCount').replace('%n', count),
    buttons: [l('passwordsDeleteAllButton'), l('dialogSkipButton')],
    defaultId: 0,
    cancelId: 1,
    danger: true,
    checkbox: passkeyCount === 0 ? null : {
      label: passkeyCount ? l('passwordsDeleteAllPasskeysCount').replace('%n', passkeyCount) : l('passwordsDeleteAllPasskeys'),
      checked: false
    }
  })
  if (answer.response !== 0) return
  const andPasskeys = !!answer.checked && passkeyCount !== 0
  if (!(await passwordProof.askAlways(l(andPasskeys ? 'passwordsDeleteAllReasonPasskeys' : 'passwordsDeleteAllReason')))) return
  if (andPasskeys) {
    await miniPasskeys.serially(async function () {
      await miniPasskeys.read().catch(() => fsPromises.rename(passkeyFilePath, passkeyFilePath + '.unreadable').catch(() => {}))
      await miniPasskeys.write({ version: 1, passkeys: [] })
    })
  }
  await queuePasswordStoreOperation(async () => {
    try {
      await readSavedPasswordFile()
    } catch (err) {
      // can't be read: kept aside, and the store begins again empty
      await fsPromises.rename(passwordFilePath, passwordFilePath + '.unreadable').catch(() => {})
    }
    await writeSavedPasswordFile({ version: 1, credentials: [] })
    writePasswordIndex([])
  })
})

// that it's you, before a password is shown or exported (always: asked every time) or filled (for a site)
ipc.handle('credentialStoreProve', function (event, data) {
  if (data && data.always) return passwordProof.askAlways(String(data.reason || ''))
  return passwordProof.ask(String(data && data.site || ''), String(data && data.reason || ''))
})
