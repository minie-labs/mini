/*
Passkeys, answered by Mini (main/miniPasskeys.js) rather than by Electron, which has no authenticator on the
Mac and no window to choose one in: a site's passkey request waited forever, with nothing on screen.

In the page's own world, navigator.credentials.create and .get are wrapped: a request with publicKey options
comes here (anything else, a stored password say, goes on to the browser as before), its bytes as base64url,
and the answer goes back as a PublicKeyCredential the site can use as it would any other (instanceof included).
PublicKeyCredential says there's a platform authenticator, and that a sign-in field can offer passkeys
(conditional mediation): such a request waits, as the standard has it, until a passkey is chosen in the field's
list of saved logins (js/preload/passwordFill.js, through miniPasskeys below), or the site gives up on it.
*/
var miniPasskeys = (function () {
  // the sign-in field's waiting request (conditional mediation), if the page has one
  let waiting = null

  function failure (name, message) {
    return { error: name || 'NotAllowedError', message: message || '' }
  }

  // a request for the main process; never throws across the bridge, says what went wrong instead
  async function ask (channel, options) {
    try {
      const answer = await ipc.invoke(channel, options)
      return answer && answer.result ? { result: answer.result } : failure(answer && answer.error, answer && answer.message)
    } catch (e) {
      return failure('NotAllowedError', 'The passkey request failed')
    }
  }

  function create (options) {
    return ask('passkeyCreate', options)
  }

  function get (options) {
    if (options && options.mediation === 'conditional') {
      // waits for a passkey chosen in the sign-in field's list
      if (waiting) waiting.resolve(failure('AbortError', 'Replaced by another request'))
      return new Promise(function (resolve) {
        waiting = { options, resolve }
      })
    }
    return ask('passkeyGet', options)
  }

  // the site gave up on its waiting request
  function cancel () {
    if (waiting) {
      waiting.resolve(failure('AbortError', 'Aborted'))
      waiting = null
    }
  }

  // the page's world: the wrapped calls, given these three across the bridge
  function install (bridgeCreate, bridgeGet, bridgeCancel) {
    const credentials = navigator.credentials
    if (!credentials || typeof PublicKeyCredential === 'undefined') return

    const toB64url = function (source) {
      const bytes = source instanceof ArrayBuffer ? new Uint8Array(source) : new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
      let text = ''
      for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i])
      return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    }
    const fromB64url = function (text) {
      const plain = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4))
      const bytes = new Uint8Array(plain.length)
      for (let i = 0; i < plain.length; i++) bytes[i] = plain.charCodeAt(i)
      return bytes.buffer
    }
    const ids = list => Array.isArray(list) ? list.filter(c => c && c.id).map(c => ({ type: c.type || 'public-key', id: toB64url(c.id) })) : []

    const value = v => ({ value: v, enumerable: true })
    const credentialFrom = function (json, kind) {
      const r = json.response
      let response
      if (kind === 'create') {
        const authData = fromB64url(r.authenticatorData)
        const publicKey = fromB64url(r.publicKey)
        response = Object.create(AuthenticatorAttestationResponse.prototype, {
          clientDataJSON: value(fromB64url(r.clientDataJSON)),
          attestationObject: value(fromB64url(r.attestationObject)),
          getTransports: { value: () => r.transports.slice() },
          getAuthenticatorData: { value: () => authData },
          getPublicKey: { value: () => publicKey },
          getPublicKeyAlgorithm: { value: () => r.publicKeyAlgorithm }
        })
      } else {
        response = Object.create(AuthenticatorAssertionResponse.prototype, {
          clientDataJSON: value(fromB64url(r.clientDataJSON)),
          authenticatorData: value(fromB64url(r.authenticatorData)),
          signature: value(fromB64url(r.signature)),
          userHandle: value(r.userHandle ? fromB64url(r.userHandle) : null)
        })
      }
      const extensions = json.clientExtensionResults || {}
      return Object.create(PublicKeyCredential.prototype, {
        id: value(json.id),
        rawId: value(fromB64url(json.rawId)),
        type: value('public-key'),
        authenticatorAttachment: value(json.authenticatorAttachment),
        response: value(response),
        getClientExtensionResults: { value: () => extensions },
        // as PublicKeyCredential.toJSON gives it: the bytes as base64url
        toJSON: { value: () => ({ id: json.id, rawId: json.rawId, type: 'public-key', authenticatorAttachment: json.authenticatorAttachment, response: Object.assign({}, r), clientExtensionResults: extensions }) }
      })
    }

    // the site's AbortSignal, honoured: the promise rejected at once (Mini's own dialog finishes by itself)
    const run = function (options, send, kind) {
      const signal = options.signal
      return new Promise(function (resolve, reject) {
        if (signal && signal.aborted) {
          reject(signal.reason !== undefined ? signal.reason : new DOMException('The operation was aborted.', 'AbortError'))
          return
        }
        let done = false
        const onAbort = function () {
          if (done) return
          done = true
          if (kind === 'conditional') bridgeCancel()
          reject(signal.reason !== undefined ? signal.reason : new DOMException('The operation was aborted.', 'AbortError'))
        }
        if (signal) signal.addEventListener('abort', onAbort, { once: true })
        Promise.resolve(send()).then(function (answer) {
          if (done) return
          done = true
          if (signal) signal.removeEventListener('abort', onAbort)
          if (answer && answer.result) resolve(credentialFrom(answer.result, kind === 'create' ? 'create' : 'get'))
          else reject(new DOMException((answer && answer.message) || 'The operation either timed out or was not allowed.', (answer && answer.error) || 'NotAllowedError'))
        })
      })
    }

    const originalCreate = credentials.create.bind(credentials)
    const originalGet = credentials.get.bind(credentials)

    credentials.create = function create (options) {
      if (!options || !options.publicKey) return originalCreate(options)
      const p = options.publicKey
      return run(options, () => bridgeCreate({
        rp: p.rp ? { id: p.rp.id, name: p.rp.name } : {},
        user: p.user ? { id: toB64url(p.user.id), name: p.user.name, displayName: p.user.displayName } : {},
        challenge: toB64url(p.challenge),
        pubKeyCredParams: Array.isArray(p.pubKeyCredParams) ? p.pubKeyCredParams.map(x => ({ type: x.type, alg: x.alg })) : [],
        excludeCredentials: ids(p.excludeCredentials),
        authenticatorSelection: p.authenticatorSelection ? Object.assign({}, p.authenticatorSelection) : {},
        extensions: p.extensions && p.extensions.credProps ? { credProps: true } : {}
      }), 'create')
    }

    credentials.get = function get (options) {
      if (!options || !options.publicKey) return originalGet(options)
      const p = options.publicKey
      const conditional = options.mediation === 'conditional'
      return run(options, () => bridgeGet({
        rpId: p.rpId,
        challenge: toB64url(p.challenge),
        allowCredentials: ids(p.allowCredentials),
        userVerification: p.userVerification,
        mediation: conditional ? 'conditional' : undefined
      }), conditional ? 'conditional' : 'get')
    }

    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = function isUserVerifyingPlatformAuthenticatorAvailable () {
      return Promise.resolve(true)
    }
    PublicKeyCredential.isConditionalMediationAvailable = function isConditionalMediationAvailable () {
      return Promise.resolve(true)
    }
    if (PublicKeyCredential.getClientCapabilities) {
      const originalCapabilities = PublicKeyCredential.getClientCapabilities.bind(PublicKeyCredential)
      PublicKeyCredential.getClientCapabilities = function getClientCapabilities () {
        return originalCapabilities().then(c => Object.assign({}, c, {
          userVerifyingPlatformAuthenticator: true,
          passkeyPlatformAuthenticator: true,
          conditionalGet: true,
          conditionalCreate: false,
          hybridTransport: false
        }))
      }
    }
  }

  // only where passkeys can be: a secure page
  if (window.isSecureContext) {
    try {
      electron.contextBridge.executeInMainWorld({ func: install, args: [create, get, cancel] })
    } catch (e) {
      console.warn('passkeys:', e)
    }
  }

  return {
    // the sign-in field's list (js/preload/passwordFill.js): this site's passkeys, while the site waits for one
    offers: async function () {
      if (!waiting) return []
      try {
        return await ipc.invoke('passkeyList', waiting.options.rpId)
      } catch (e) {
        return []
      }
    },
    // one chosen in that list: Touch ID, then the site's waiting request answered with it
    use: async function (id) {
      if (!waiting) return
      const request = waiting
      const answer = await ask('passkeyGet', Object.assign({}, request.options, { mediation: undefined, chosenId: id }))
      // still the same request (the site may have aborted it meanwhile)
      if (waiting === request && answer.result) {
        waiting = null
        request.resolve(answer)
      }
    }
  }
})()
