/*
Passkeys kept by Mini itself: a site asks to make one (navigator.credentials.create) or to sign in with one
(navigator.credentials.get), the page's own call handed here by js/preload/passkeys.js, as a platform
authenticator would answer it. Each passkey is a P-256 key pair (ES256, which every site that takes passkeys
accepts), made here, its private half kept encrypted on this Mac as the saved passwords are (safeStorage: its
key in the keychain), never shown to a page. They don't sync anywhere: they're on this Mac, in Mini.

Making one asks first, in a Mini dialog naming the site and the account, then Touch ID (or the Mac's password);
signing in asks Touch ID, after a choice of account when there's more than one. Which passkeys there are, for
which sites and accounts, is kept beside them in passkeyIndex.json, no keys in it, so a page's sign-in field can
list them (conditional mediation: the site's own autofill) without the keychain being read.

What a page asks is held to where it is: the frame's own address, from the browser, never the page's word. A
passkey's site (rpId) must be the page's host or a registrable part of it (login.example.com may use example.com,
never com or another site), and only on https (or http on the Mac itself, for development).
*/
const passkeyFilePath = path.join(userDataPath, 'passkeyStore')
const passkeyIndexPath = path.join(userDataPath, 'passkeyIndex.json')

const miniPasskeys = {
  // the dialogs and Touch ID asked for one request at a time
  busy: null,

  /* ---- bytes ---- */

  b64url: function (buf) {
    return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  },
  fromB64url: function (text) {
    if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('bad base64url')
    return Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  },

  // CBOR, as much as a passkey's attestation needs: unsigned and negative integers, bytes, text, arrays, maps
  cbor: function (value) {
    const head = function (major, n) {
      if (n < 24) return Buffer.from([(major << 5) | n])
      if (n < 0x100) return Buffer.from([(major << 5) | 24, n])
      if (n < 0x10000) return Buffer.from([(major << 5) | 25, n >> 8, n & 0xff])
      const b = Buffer.alloc(5)
      b[0] = (major << 5) | 26
      b.writeUInt32BE(n, 1)
      return b
    }
    if (typeof value === 'number') {
      return value >= 0 ? head(0, value) : head(1, -1 - value)
    }
    if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value])
    if (typeof value === 'string') {
      const b = Buffer.from(value, 'utf8')
      return Buffer.concat([head(3, b.length), b])
    }
    if (Array.isArray(value)) return Buffer.concat([head(4, value.length), ...value.map(miniPasskeys.cbor)])
    // a Map keeps its keys' order (COSE's integer keys, written in canonical order by the caller)
    const entries = value instanceof Map ? Array.from(value.entries()) : Object.entries(value)
    return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, v]) => [miniPasskeys.cbor(k), miniPasskeys.cbor(v)])])
  },

  /* ---- where a request comes from ---- */

  siteOf: function (host) {
    host = (host || '').toLowerCase()
    if (!host.includes('.')) return host
    const labels = host.split('.')
    const last = labels[labels.length - 1]
    const second = labels[labels.length - 2]
    const keep = (last.length === 2 && labels.length > 2 && (second.length <= 3 || ['gov', 'org', 'net', 'com', 'edu', 'ac', 'co'].includes(second))) ? 3 : 2
    return labels.slice(-keep).join('.')
  },

  // the frame's own origin, and the passkey site it may use; throws a DOMException name and message if not allowed
  check: function (e, rpId) {
    const frame = e.senderFrame
    if (!frame || !frame.url) throw { name: 'NotAllowedError', message: 'No frame' }
    const url = new URL(frame.url)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
    if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
      throw { name: 'SecurityError', message: 'Passkeys need a secure page' }
    }
    const host = url.hostname.toLowerCase()
    const id = (rpId || host).toLowerCase()
    const own = id === host || (host.endsWith('.' + id) && id.includes('.') && id.endsWith(miniPasskeys.siteOf(host)))
    if (!own) throw { name: 'SecurityError', message: 'The passkey site is not this page\'s' }
    const top = e.sender.mainFrame
    const crossOrigin = !!top && top !== frame && new URL(top.url).origin !== url.origin
    return { origin: url.origin, rpId: id, crossOrigin, topOrigin: crossOrigin ? new URL(top.url).origin : null }
  },

  clientData: function (type, challenge, where) {
    const data = { type, challenge, origin: where.origin, crossOrigin: where.crossOrigin }
    if (where.topOrigin) data.topOrigin = where.topOrigin
    return Buffer.from(JSON.stringify(data), 'utf8')
  },

  /* ---- the store ---- */

  queue: Promise.resolve(),
  serially: function (work) {
    const result = miniPasskeys.queue.then(work)
    miniPasskeys.queue = result.catch(() => {})
    return result
  },
  read: async function () {
    let file
    try {
      file = await fsPromises.readFile(passkeyFilePath)
    } catch (e) {
      if (e.code === 'ENOENT') return { version: 1, passkeys: [] }
      throw e
    }
    const decrypted = await safeStorage.decryptStringAsync(file)
    return JSON.parse(decrypted.result)
  },
  write: async function (content) {
    await fsPromises.writeFile(passkeyFilePath, await safeStorage.encryptStringAsync(JSON.stringify(content)))
    const index = content.passkeys.map(p => ({ id: p.id, rpId: p.rpId, userName: p.userName, displayName: p.displayName, created: p.created }))
    await fsPromises.writeFile(passkeyIndexPath, JSON.stringify(index))
  },
  // [{ id, rpId, userName, displayName }], without reading the keychain
  index: async function () {
    try {
      return JSON.parse(await fsPromises.readFile(passkeyIndexPath, 'utf8'))
    } catch (e) {
      try {
        await fsPromises.access(passkeyFilePath)
      } catch (e2) {
        return []
      }
      return (await miniPasskeys.serially(miniPasskeys.read)).passkeys.map(p => ({ id: p.id, rpId: p.rpId, userName: p.userName, displayName: p.displayName, created: p.created }))
    }
  },

  /* ---- asking you ---- */

  windowOf: function (contents) {
    try {
      return getWindowFromViewContents(contents) || windows.getCurrent()
    } catch (e) {
      return windows.getCurrent()
    }
  },
  // that it's you: Touch ID, or the Mac's password
  verify: function (reason) {
    return passwordProof.askAlways(reason)
  },

  /* ---- making one ---- */

  create: async function (e, options) {
    const where = miniPasskeys.check(e, options.rp && options.rp.id)
    const params = Array.isArray(options.pubKeyCredParams) ? options.pubKeyCredParams : []
    if (params.length && !params.some(p => p && p.type === 'public-key' && p.alg === -7)) {
      throw { name: 'NotSupportedError', message: 'Only ES256 passkeys can be made' }
    }
    const user = options.user || {}
    const userId = miniPasskeys.fromB64url(user.id || '')
    if (userId.length < 1 || userId.length > 64) throw { name: 'TypeError', message: 'Bad user id' }
    const userName = String(user.name || user.displayName || '').slice(0, 200)
    const displayName = String(user.displayName || user.name || '').slice(0, 200)
    const challenge = options.challenge
    miniPasskeys.fromB64url(challenge)

    // one already here for this account and site (the site lists those it has): nothing new made
    const excluded = (options.excludeCredentials || []).map(c => c && c.id).filter(Boolean)
    const index = await miniPasskeys.index()
    if (index.some(p => p.rpId === where.rpId && excluded.includes(p.id))) {
      await miniDialog.show(miniPasskeys.windowOf(e.sender), {
        kind: 'info',
        title: l('passkeyAlreadySaved').replace('%s', where.rpId),
        detail: userName,
        buttons: [l('dialogConfirmButton')]
      })
      throw { name: 'InvalidStateError', message: 'A passkey for this account is already saved' }
    }

    const answer = await miniDialog.show(miniPasskeys.windowOf(e.sender), {
      kind: 'question',
      title: l('passkeyCreateTitle').replace('%s', where.rpId),
      detail: (userName ? userName + '\n' : '') + l('passkeyCreateDetail'),
      buttons: [l('passkeyCreateButton'), l('dialogSkipButton')],
      defaultId: 0,
      cancelId: 1
    })
    if (answer.response !== 0) throw { name: 'NotAllowedError', message: 'Cancelled' }
    if (!(await miniPasskeys.verify(l('passkeyCreateReason').replace('%s', where.rpId)))) {
      throw { name: 'NotAllowedError', message: 'Not verified' }
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const jwk = publicKey.export({ format: 'jwk' })
    const credentialId = crypto.randomBytes(16)
    const cose = miniPasskeys.cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]))
    const rpIdHash = crypto.createHash('sha256').update(where.rpId).digest()
    const idLength = Buffer.alloc(2)
    idLength.writeUInt16BE(credentialId.length)
    // user present, user verified, attested credential data; signature count 0; an all-zero AAGUID
    const authData = Buffer.concat([rpIdHash, Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), idLength, credentialId, cose])
    const attestationObject = miniPasskeys.cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
    const clientDataJSON = miniPasskeys.clientData('webauthn.create', challenge, where)

    const id = miniPasskeys.b64url(credentialId)
    await miniPasskeys.serially(async function () {
      const content = await miniPasskeys.read()
      content.passkeys.push({
        id,
        rpId: where.rpId,
        userHandle: miniPasskeys.b64url(userId),
        userName,
        displayName,
        privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
        created: Date.now()
      })
      await miniPasskeys.write(content)
    })

    return {
      id,
      rawId: id,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: {
        clientDataJSON: miniPasskeys.b64url(clientDataJSON),
        attestationObject: miniPasskeys.b64url(attestationObject),
        authenticatorData: miniPasskeys.b64url(authData),
        publicKey: miniPasskeys.b64url(publicKey.export({ format: 'der', type: 'spki' })),
        publicKeyAlgorithm: -7,
        transports: ['internal']
      },
      clientExtensionResults: options.extensions && options.extensions.credProps ? { credProps: { rk: true } } : {}
    }
  },

  /* ---- signing in with one ---- */

  get: async function (e, options) {
    const where = miniPasskeys.check(e, options.rpId)
    const challenge = options.challenge
    miniPasskeys.fromB64url(challenge)
    const allowed = (options.allowCredentials || []).map(c => c && c.id).filter(Boolean)
    const index = (await miniPasskeys.index()).filter(p => p.rpId === where.rpId && (!allowed.length || allowed.includes(p.id)))
    const win = miniPasskeys.windowOf(e.sender)

    let chosen = null
    if (options.chosenId) {
      // picked already, in the sign-in field's list
      chosen = index.find(p => p.id === options.chosenId)
      if (!chosen) throw { name: 'NotAllowedError', message: 'No such passkey' }
    } else if (index.length === 0) {
      await miniDialog.show(win, {
        kind: 'info',
        title: l('passkeyNoneTitle').replace('%s', where.rpId),
        detail: l('passkeyNoneDetail'),
        buttons: [l('dialogConfirmButton')]
      })
      throw { name: 'NotAllowedError', message: 'No passkey for this site in Mini' }
    } else if (index.length === 1) {
      chosen = index[0]
    } else {
      // which account: up to five, then Cancel
      const shown = index.slice(0, 5)
      const answer = await miniDialog.show(win, {
        kind: 'question',
        title: l('passkeyChooseTitle').replace('%s', where.rpId),
        buttons: shown.map(p => p.userName || p.displayName || l('passkeyNoName')).concat([l('dialogSkipButton')]),
        defaultId: 0,
        cancelId: shown.length
      })
      chosen = shown[answer.response] || null
      if (!chosen) throw { name: 'NotAllowedError', message: 'Cancelled' }
    }

    if (!(await miniPasskeys.verify(l('passkeySignInReason').replace('%s', where.rpId).replace('%u', chosen.userName || '')))) {
      throw { name: 'NotAllowedError', message: 'Not verified' }
    }

    const stored = (await miniPasskeys.serially(miniPasskeys.read)).passkeys.find(p => p.id === chosen.id && p.rpId === where.rpId)
    if (!stored) throw { name: 'NotAllowedError', message: 'No such passkey' }
    const rpIdHash = crypto.createHash('sha256').update(where.rpId).digest()
    // user present and verified; signature count 0
    const authData = Buffer.concat([rpIdHash, Buffer.from([0x05]), Buffer.alloc(4)])
    const clientDataJSON = miniPasskeys.clientData('webauthn.get', challenge, where)
    const key = crypto.createPrivateKey({ key: Buffer.from(stored.privateKey, 'base64'), format: 'der', type: 'pkcs8' })
    const signature = crypto.sign('sha256', Buffer.concat([authData, crypto.createHash('sha256').update(clientDataJSON).digest()]), { key, dsaEncoding: 'der' })

    return {
      id: stored.id,
      rawId: stored.id,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: {
        clientDataJSON: miniPasskeys.b64url(clientDataJSON),
        authenticatorData: miniPasskeys.b64url(authData),
        signature: miniPasskeys.b64url(signature),
        userHandle: stored.userHandle
      },
      clientExtensionResults: {}
    }
  },

  // one request at a time: a second while the first is asking is turned away, as a browser does
  answer: async function (work) {
    if (miniPasskeys.busy) return { error: 'NotAllowedError', message: 'Another passkey request is open' }
    miniPasskeys.busy = work()
    try {
      return { result: await miniPasskeys.busy }
    } catch (err) {
      if (err && err.name && !(err instanceof Error)) return { error: err.name, message: err.message }
      console.warn('passkey:', err)
      return { error: 'NotAllowedError', message: 'The passkey request failed' }
    } finally {
      miniPasskeys.busy = null
    }
  }
}

ipc.handle('passkeyCreate', function (e, options) {
  return miniPasskeys.answer(() => miniPasskeys.create(e, options || {}))
})

ipc.handle('passkeyGet', function (e, options) {
  return miniPasskeys.answer(() => miniPasskeys.get(e, options || {}))
})

// this page's site's passkeys, for its sign-in field's list: accounts only, no keys, nothing read from the keychain
ipc.handle('passkeyList', async function (e, rpId) {
  try {
    const where = miniPasskeys.check(e, rpId)
    return (await miniPasskeys.index()).filter(p => p.rpId === where.rpId).map(p => ({ id: p.id, userName: p.userName, displayName: p.displayName }))
  } catch (err) {
    return []
  }
})

// Saved Passwords (js/passwordManager/passwordViewer.js): every passkey, and deleting one. Mini's own window only,
// never a page
ipc.handle('passkeyAll', function (e) {
  if (!windows.windowFromContents(e.sender)) throw new Error('not allowed')
  return miniPasskeys.index()
})

ipc.handle('passkeyDelete', function (e, id) {
  if (!windows.windowFromContents(e.sender)) throw new Error('not allowed')
  return miniPasskeys.serially(async function () {
    const content = await miniPasskeys.read()
    content.passkeys = content.passkeys.filter(p => p.id !== id)
    await miniPasskeys.write(content)
  })
})

/*
Settings › Passwords › Advanced › Delete all passkeys: this Mac's passkeys gone, passwords kept, after a yes in
Mini's dialog and Touch ID. Only Settings asks; a store that can't be read is set aside as .unreadable.
*/
ipc.on('deleteAllPasskeys', async function (e) {
  let url = ''
  try { url = e.sender.getURL() } catch (err) {}
  if (!url.startsWith('mini://app/pages/settings/')) return
  const win = miniPasskeys.windowOf(e.sender)
  const passkeys = await miniPasskeys.index().catch(() => null)
  const count = passkeys ? passkeys.length : null
  if (count === 0) {
    await miniDialog.show(win, { kind: 'info', title: l('passkeysDeleteAllNone'), buttons: [l('dialogConfirmButton')] })
    return
  }
  const answer = await miniDialog.show(win, {
    kind: 'warning',
    title: l('passkeysDeleteAllTitle'),
    detail: count === null ? l('passkeysDeleteAllDetail')
      : count === 1 ? l('passkeysDeleteAllDetailOne') : l('passkeysDeleteAllDetailCount').replace('%n', count),
    buttons: [l('passwordsDeleteAllButton'), l('dialogSkipButton')],
    defaultId: 0,
    cancelId: 1,
    danger: true
  })
  if (answer.response !== 0) return
  if (!(await passwordProof.askAlways(l('passkeysDeleteAllReason')))) return
  await miniPasskeys.serially(async function () {
    await miniPasskeys.read().catch(() => fsPromises.rename(passkeyFilePath, passkeyFilePath + '.unreadable').catch(() => {}))
    await miniPasskeys.write({ version: 1, passkeys: [] })
  })
})
