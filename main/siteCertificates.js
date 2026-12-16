/*
Site Information › Connection is secure › Show Certificate… (js/navbar/siteMenu.js), as Search's: the
system's own certificate sheet for the site's certificate (on macOS, the one with Trust and Details).

The certificate is kept as each site's connection is checked: every session's verify step sees it, and
hands the decision straight back to Chromium's own check (-3), so nothing about what's trusted changes.
One per host, the most recent; a few hundred at most.
*/

const siteCertificates = {
  byHost: new Map(), // host -> { certificate, valid }
  limit: 400,
  keep: function (host, certificate, valid) {
    siteCertificates.byHost.delete(host)
    siteCertificates.byHost.set(host, { certificate, valid })
    if (siteCertificates.byHost.size > siteCertificates.limit) {
      siteCertificates.byHost.delete(siteCertificates.byHost.keys().next().value)
    }
  },
  watch: function (ses) {
    try {
      ses.setCertificateVerifyProc(function (request, callback) {
        if (!request.hostname || !request.certificate) {
          callback(-3)
          return
        }
        if (request.errorCode !== 0) {
          siteCertificates.keep(request.hostname, request.certificate, false)
          callback(-3)
          return
        }
        systemTrust.revoked(request.hostname, request.certificate).then(function (revoked) {
          siteCertificates.keep(request.hostname, request.certificate, !revoked)
          callback(revoked ? -206 : -3) // net::ERR_CERT_REVOKED
        })
      })
    } catch (e) {
      console.warn('certificates not watched', e)
    }
  }
}

/*
Revoked certificates, as Search finds them: Chromium only knows the few revocations in its own list, so
revoked.badssl.com loads. macOS keeps Apple's revocation list and asks the issuer when it must, so a
certificate Chromium passes is put to this Mac too (`security verify-cert`, the same check Search's
SecTrustEvaluateWithError makes). Only "revoked" is taken from it; anything else stays Chromium's call.
One answer per host and certificate chain, kept until Mini quits; a check that takes over 4s, or fails
to run, lets the connection through as before.
*/
const systemTrust = {
  answers: new Map(), // 'host chain-fingerprints' -> Promise<boolean>
  limit: 2000,
  chain: function (certificate) {
    const chain = []
    let cert = certificate
    while (cert && chain.length < 8) {
      chain.push(cert)
      if (!cert.issuerCert || cert.issuerCert.fingerprint === cert.fingerprint) break
      cert = cert.issuerCert
    }
    return chain
  },
  revoked: function (host, certificate) {
    if (process.platform !== 'darwin') return Promise.resolve(false)
    const chain = systemTrust.chain(certificate)
    const key = host + ' ' + chain.map(c => c.fingerprint).join(',')
    if (systemTrust.answers.has(key)) return systemTrust.answers.get(key)
    const answer = systemTrust.ask(host, chain).catch(() => false)
    systemTrust.answers.set(key, answer)
    if (systemTrust.answers.size > systemTrust.limit) {
      systemTrust.answers.delete(systemTrust.answers.keys().next().value)
    }
    return answer
  },
  ask: async function (host, chain) {
    const fs = require('fs')
    const os = require('os')
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mini-trust-'))
    try {
      const args = ['verify-cert', '-p', 'ssl', '-n', host]
      for (let i = 0; i < chain.length; i++) {
        if (!chain[i].data) return false
        const file = path.join(dir, i + '.pem')
        await fs.promises.writeFile(file, chain[i].data)
        args.push('-c', file)
      }
      const output = await new Promise(function (resolve) {
        require('child_process').execFile('/usr/bin/security', args, { timeout: 4000 }, function (err, stdout, stderr) {
          resolve(err && err.killed ? '' : String(stdout) + String(stderr))
        })
      })
      return /CERT_REVOKED/.test(output)
    } finally {
      fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  }
}

app.on('session-created', siteCertificates.watch)

/*
A certificate that doesn't check out, as Chrome has it: the page doesn't load, and Mini's error page says
why (pages/error), with Proceed to the site (unsafe) under Advanced. Going on is let through for that host
and that certificate, in that session (a private task's own), until Mini quits; a revoked certificate,
or one whose key isn't the one pinned for the site, can't be gone past. Site Information › Connection is
not secure › Turn On Warnings takes it back.
*/
const unsafeAllowed = new WeakMap() // session -> Set of 'host fingerprint'
const lastError = new WeakMap() // session -> Map host -> { fingerprint, error }, the certificate last refused
const cannotProceed = ['net::ERR_CERT_REVOKED', 'net::ERR_SSL_PINNED_KEY_NOT_IN_CERT_CHAIN', 'net::ERR_CERT_KNOWN_INTERCEPTION_BLOCKED']

function setFor (map, ses, make) {
  if (!map.has(ses)) map.set(ses, make())
  return map.get(ses)
}

app.on('certificate-error', function (event, contents, url, error, certificate, callback) {
  let host
  try { host = new URL(url).hostname } catch (e) { return callback(false) }
  const ses = contents.session
  if (!cannotProceed.includes(error) && setFor(unsafeAllowed, ses, () => new Set()).has(host + ' ' + certificate.fingerprint)) {
    event.preventDefault()
    callback(true)
    return
  }
  setFor(lastError, ses, () => new Map()).set(host, { fingerprint: certificate.fingerprint, error })
  callback(false)
})

function sessionOfTab (tabId) {
  const view = typeof getView === 'function' && getView(String(tabId))
  return view && view.webContents && !view.webContents.isDestroyed() ? view.webContents.session : null
}

// Proceed to the site (unsafe), from the error page: the certificate it was refused for
ipc.handle('proceedPastCertificate', function (e, { tabId, host }) {
  const ses = sessionOfTab(tabId)
  const refused = ses && lastError.get(ses) && lastError.get(ses).get(host)
  if (!refused || cannotProceed.includes(refused.error)) return false
  setFor(unsafeAllowed, ses, () => new Set()).add(host + ' ' + refused.fingerprint)
  return true
})

// Turn On Warnings: the site's certificate refused again, connections already open closed
ipc.handle('restoreCertificateWarnings', async function (e, { tabId, host }) {
  const ses = sessionOfTab(tabId)
  const allowed = ses && unsafeAllowed.get(ses)
  if (!allowed) return false
  for (const entry of Array.from(allowed)) {
    if (entry.startsWith(host + ' ')) allowed.delete(entry)
  }
  try { await ses.closeAllConnections() } catch (err) {}
  return true
})

function overridden (ses, host) {
  const allowed = ses && unsafeAllowed.get(ses)
  return !!allowed && Array.from(allowed).some(entry => entry.startsWith(host + ' '))
}

// whether there's a certificate to show for a host, and whether it checked out
ipc.handle('siteCertificateInfo', function (e, host, tabId) {
  const kept = siteCertificates.byHost.get(host)
  const warningsOff = tabId != null && overridden(sessionOfTab(tabId), host)
  return kept ? { has: true, valid: kept.valid, issuer: kept.certificate.issuerName, expires: kept.certificate.validExpiry, warningsOff } : { has: false, warningsOff }
})

ipc.on('showSiteCertificate', function (e, host) {
  const kept = siteCertificates.byHost.get(host)
  const win = windows.windowFromContents(e.sender)?.win
  if (!kept || !win || typeof electron.dialog.showCertificateTrustDialog !== 'function') {
    return
  }
  electron.dialog.showCertificateTrustDialog(win, {
    certificate: kept.certificate,
    message: l('siteCertificateMessage').replace('%s', host)
  }).catch(err => console.warn('certificate sheet', err))
})
