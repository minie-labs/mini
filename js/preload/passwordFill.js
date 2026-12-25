/**
Logins saved in Mini, offered on the pages they belong to, and new ones offered to be saved.

Offering. A login field is the page's visible password field, or, on the first step of a sign-in that asks
for the email first (Google, Microsoft, Apple, Amazon), its visible username field: one marked
autocomplete="username" or "email", or the text field just before the password, or one named like it
(identifier, login, email...). Hidden decoys (Google keeps a hidden password field on its email step) don't
count. Once the page has one, from its first parse on and whenever the page adds or changes fields, the site's
saved logins are looked up ('password-autofill', automatic); if there are any, focusing or clicking a login
field lists them under it, as Safari does. Choosing one fills what the step has: the username, the password,
or both. Mini's own logins come without their passwords: the one chosen is asked for then
('password-autofill-fill'), so a page loading never reads the keychain (main/keychainService.js).

The key button in a focused login field, and the fill-password shortcut, ask for them too (and may unlock a
password manager to do so): one saved login is filled straight away, several are listed.

Saving. What's typed into a password field is kept, with the username beside it (or, on a two-step sign-in,
the one sent on the step before: the browser remembers it for the tab, js/passwordManager/passwordCapture.js).
It's offered to be saved when the form is sent: a form's submit, Enter in a login field, a click on a submit
button, or (sites that sign in by script, with a <div> for a button) a click on anything button-like followed
by the password field going away, the address changing, or the page being left.

Everything here is drawn with DOM calls, never innerHTML: sites that require Trusted Types (Google's) refuse an
HTML string, and the list never appeared there. And it's all in a scope of its own, so nothing here failing can
stop the other preload scripts after it (scripts/buildPreload.js puts them in one file).
*/
;(function () {
  const SVG = 'http://www.w3.org/2000/svg'
  const KEY_PATHS = [
    'M15.5 14.5C18.81 14.5 21.5 11.81 21.5 8.5C21.5 5.19 18.81 2.5 15.5 2.5C12.19 2.5 9.5 5.19 9.5 8.5C9.5 9.38 9.69 10.22 10.03 10.97L2.5 18.5V21.5H5.5V19.5H7.5V17.5H9.5L13.03 13.97C13.78 14.31 14.62 14.5 15.5 14.5Z',
    'M17.5 6.5L16.5 7.5'
  ]

  // "carbon:password", as a key
  function keyIcon (size, strokeWidth) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('width', size)
    svg.setAttribute('height', size)
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', strokeWidth)
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('focusable', 'false')
    KEY_PATHS.forEach(function (d) {
      const path = document.createElementNS(SVG, 'path')
      path.setAttribute('d', d)
      svg.appendChild(path)
    })
    return svg
  }

  /* ---- the fields ---- */

  // every input, in the page and in its open shadow roots (sites built of web components)
  function allInputs () {
    const found = Array.from(document.querySelectorAll('input'))
    const walk = function (root) {
      root.querySelectorAll('*').forEach(function (el) {
        if (el.shadowRoot) {
          found.push(...el.shadowRoot.querySelectorAll('input'))
          walk(el.shadowRoot)
        }
      })
    }
    try { walk(document) } catch (e) {}
    return found
  }

  // shown, and something a person could type into
  function isVisible (field) {
    if (!field || !field.isConnected || field.type === 'hidden' || field.disabled) return false
    if (field.getAttribute('aria-hidden') === 'true') return false
    const rect = field.getBoundingClientRect()
    if (rect.width < 4 || rect.height < 4) return false
    const style = window.getComputedStyle(field)
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05
  }

  function attributesOf (field) {
    return ['name', 'id', 'formcontrolname', 'placeholder', 'aria-label', 'autocomplete', 'data-testid']
      .map(a => (field.getAttribute(a) || '').toLowerCase()).join(' ')
  }

  const USERNAME_WORDS = ['user', 'login', 'identifier', 'account', 'acct', 'signin', 'sign-in', 'email', 'e-mail', 'mail', 'phone', 'handle']
  const NOT_USERNAME_WORDS = ['search', 'confirm', 'filename', 'firstname', 'first-name', 'lastname', 'last-name', 'captcha', 'code', 'otp', 'coupon', 'promo', 'subscribe', 'newsletter']
  const TEXT_TYPES = ['text', 'email', 'tel', '']

  function passwordFields () {
    return allInputs().filter(f => f.type === 'password' && isVisible(f))
  }

  // the password field to fill: the one marked for the current password, else the first not marked as a new one
  function getBestPasswordField () {
    const fields = passwordFields()
    return fields.find(f => /current-password/.test(f.autocomplete)) ||
      fields.find(f => !/new-password/.test(f.autocomplete)) ||
      fields[0] || null
  }

  function getBestUsernameField () {
    const texts = allInputs().filter(f => TEXT_TYPES.includes(f.type) && isVisible(f) && !NOT_USERNAME_WORDS.some(w => attributesOf(f).includes(w)))
    const password = getBestPasswordField()
    const sameForm = f => !password || !password.form || f.form === password.form
    // marked as one
    const marked = texts.find(f => /\b(username|email)\b/.test(f.autocomplete) && sameForm(f))
    if (marked) return marked
    if (password) {
      // the last text field before the password, in the same form if it has one
      const before = texts.filter(f => sameForm(f) && (f.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING))
      if (before.length) return before[before.length - 1]
    }
    // named like one (and, without a password field, only so: the first step of a two-step sign-in)
    return texts.find(f => sameForm(f) && USERNAME_WORDS.some(w => attributesOf(f).includes(w))) || null
  }

  function isLoginField (field) {
    return !!field && (field === getBestPasswordField() || field === getBestUsernameField())
  }

  // a "confirm password" field, other than the given one
  function getPasswordConfirmationField (primaryField) {
    const fields = passwordFields().filter(f => f !== primaryField)
    return fields.find(f => /new-password/.test(f.autocomplete)) ||
      fields.find(f => /confirm|retype|repeat|again/.test(attributesOf(f))) ||
      fields[0] || null
  }

  // the value set as if typed, so the page's own script (React and the like) takes it
  function setValue (field, value) {
    field.focus()
    field.value = value
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: value }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }

  // filling now: the fields focused as they're filled offer no list (the password field, focused while still
  // empty, opened it again, as if the login chosen were to be chosen twice)
  let filling = false

  // what this step of the form has: the username, the password, or both, in one go
  function fillCredentials (credentials) {
    const usernameField = getBestUsernameField()
    const passwordField = getBestPasswordField()
    filling = true
    try {
      if (usernameField && credentials.username != null) {
        setValue(usernameField, credentials.username)
      }
      if (passwordField && credentials.password != null) {
        setValue(passwordField, credentials.password)
      }
      // the next thing to do: the password, or (a username alone) the step's own button
      if (passwordField) passwordField.focus()
      else if (usernameField) usernameField.focus()
    } finally {
      filling = false
    }
    removeList()
  }

  /* ---- the list of saved logins, under a field ---- */

  let savedLogins = null // this page's, once looked up: [{ username, domain, password? }]
  let loginsSource = null // where they're kept: 'keychain' (Mini's own) or the password manager's name
  let loginsSite = null // the site the page's host belongs to (spacefix.io for app.spacefix.io)
  let passkeyOffers = [] // this site's passkeys, while the site waits for one (js/preload/passkeys.js)
  let currentList = null

  function removeList () {
    if (currentList) {
      if (currentList._stop) currentList._stop()
      currentList.remove()
      currentList = null
    }
  }

  function addOption (parent, cred, dark) {
    const item = document.createElement('div')
    item.style.cssText = 'display: flex; align-items: center; gap: 9px; padding: 7px 9px; border-radius: 8px; cursor: default; transition: background-color 0.12s;'
    const icon = document.createElement('span')
    icon.style.cssText = 'flex: none; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; background: ' + (dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.055)') + '; color: ' + (dark ? '#bdbdbd' : '#555')
    icon.appendChild(keyIcon(14, 1.75))
    const text = document.createElement('span')
    text.style.cssText = 'display: flex; flex-direction: column; min-width: 0;'
    const name = document.createElement('span')
    name.textContent = cred.username || '—'
    name.style.cssText = 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500;'
    const where = document.createElement('span')
    where.textContent = cred.passkey ? 'Passkey' : (cred.domain && cred.domain.replace(/^www\./, '') !== thisHost() ? cred.domain + ' · ' : '') + '••••••••'
    where.style.cssText = 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 11.5px; color: ' + (dark ? '#949494' : '#737373')
    text.append(name, where)
    item.append(icon, text)

    item.addEventListener('mouseenter', function (e) {
      if (!e.isTrusted) return
      item.style.backgroundColor = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)'
    })
    item.addEventListener('mouseleave', function (e) {
      if (!e.isTrusted) return
      item.style.backgroundColor = 'transparent'
    })
    // on mousedown, so the field doesn't lose focus (and the list close) first
    item.addEventListener('mousedown', function (e) {
      if (!e.isTrusted) return
      e.preventDefault()
      e.stopPropagation()
      removeList()
      if (cred.passkey) {
        miniPasskeys.use(cred.passkey)
        return
      }
      // Mini's own logins come without their passwords: asked for now ('password-autofill-fill-result'),
      // and only when this step has a password field to take it
      if (cred.password === undefined && getBestPasswordField()) {
        ipc.send('password-autofill-fill', { domain: cred.domain, username: cred.username })
        return
      }
      fillCredentials(cred)
    })
    parent.appendChild(item)
  }

  // a passkey: its account, and "Passkey" under it; choosing it signs in (Touch ID first)
  function addPasskeyOption (parent, passkey, dark) {
    addOption(parent, { username: passkey.userName || passkey.displayName, domain: null, passkey: passkey.id }, dark)
  }

  const thisHost = () => window.location.hostname.replace(/^www\./, '')
  // a shield with a tick in its middle, drawn as the key is (beside where the logins are kept, at the list's foot)
  function shieldIcon (size, strokeWidth) {
    const svg = document.createElementNS(SVG, 'svg')
    ;[['width', size], ['height', size], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'],
      ['stroke-width', strokeWidth], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true'],
      ['focusable', 'false']].forEach(([k, v]) => svg.setAttribute(k, v))
    svg.style.flex = 'none'
    ;['M12 3l7 2.8v5.4c0 4.4-2.9 8.3-7 9.8-4.1-1.5-7-5.4-7-9.8V5.8L12 3z', 'M9 12.2l2.1 2.1 4-4.2'].forEach(function (d) {
      const path = document.createElementNS(SVG, 'path')
      path.setAttribute('d', d)
      svg.appendChild(path)
    })
    return svg
  }

  // a quiet line in the list: what follows is another part of the site
  function addHeading (parent, text, dark) {
    const heading = document.createElement('div')
    heading.textContent = text
    heading.style.cssText = 'margin-top: 3px; padding: 6px 9px 2px; border-top: 0.5px solid ' + (dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)') + '; font-size: 11px; color: ' + (dark ? '#7a7a7a' : '#8a8a8a') + '; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;'
    parent.appendChild(heading)
  }

  // the foot: Manage Passwords… (Mini's list of them: only for Mini's own, the list can't show another manager's),
  // and where these are kept
  function addFooter (parent, dark) {
    const own = loginsSource === 'keychain'
    if (!own && !loginsSource) return
    const foot = document.createElement('div')
    foot.style.cssText = 'flex: none; display: flex; align-items: center; gap: 8px; margin: 0 4px 4px; padding: 6px 9px; border-top: 0.5px solid ' + (dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)') + '; border-radius: 0 0 8px 8px; cursor: default; transition: background-color 0.12s;'
    if (own) {
      const icon = keyIcon(13, 1.75)
      icon.style.flex = 'none'
      icon.style.color = dark ? '#949494' : '#737373'
      const label = document.createElement('span')
      label.textContent = 'Manage Passwords…'
      label.style.cssText = 'flex: 1; font-size: 12.5px; white-space: nowrap; color: ' + (dark ? '#c8c8c8' : '#3a3a3a')
      foot.append(icon, label)
      foot.addEventListener('mouseenter', function (e) {
        if (e.isTrusted) foot.style.backgroundColor = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'
      })
      foot.addEventListener('mouseleave', function (e) {
        if (e.isTrusted) foot.style.backgroundColor = 'transparent'
      })
      foot.addEventListener('mousedown', function (e) {
        if (!e.isTrusted) return
        e.preventDefault()
        e.stopPropagation()
        removeList()
        ipc.send('showCredentialList')
      })
    } else {
      // nothing to press: the line only says where they're from, on its right as Mini's has it
      foot.style.justifyContent = 'flex-end'
      foot.addEventListener('mousedown', function (e) {
        e.preventDefault()
        e.stopPropagation()
      })
    }
    const from = document.createElement('span')
    from.style.cssText = 'flex: none; display: inline-flex; align-items: center; gap: 3px; font-size: 11px; white-space: nowrap; color: ' + (dark ? '#7a7a7a' : '#8a8a8a')
    from.append(shieldIcon(13, 1.9), own ? 'From your keychain' : 'From ' + loginsSource)
    foot.appendChild(from)
    parent.appendChild(foot)
  }

  function showList (field) {
    if (!isVisible(field)) return
    // filled in already, username and password: nothing to offer
    const password = getBestPasswordField()
    if (field.value && password && password.value) return
    // a username typed (or left there by the site from last time): the accounts that start with it
    const typed = field === getBestUsernameField() ? field.value.trim().toLowerCase() : ''
    const starts = name => !typed || (name || '').toLowerCase().startsWith(typed)
    const logins = (savedLogins || []).filter(c => starts(c.username))
    const passkeys = passkeyOffers.filter(p => starts(p.userName || p.displayName))
    if (logins.length === 0 && passkeys.length === 0) return
    removeList()

    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    const rect = field.getBoundingClientRect()
    const list = document.createElement('div')
    list.style.cssText = [
      'all: initial',
      'position: fixed',
      'z-index: 2147483647',
      'box-sizing: border-box',
      'min-width: ' + Math.max(220, Math.round(rect.width)) + 'px',
      'max-width: 360px',
      'display: flex',
      'flex-direction: column',
      'border-radius: 12px',
      'corner-shape: superellipse(1.4)',
      'background: ' + (dark ? '#262626' : '#ffffff'),
      'color: ' + (dark ? '#ededed' : '#171717'),
      'box-shadow: 0 0 0 0.5px ' + (dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)') + ', 0 12px 32px rgba(0,0,0,' + (dark ? '0.5' : '0.14') + '), 0 2px 6px rgba(0,0,0,0.06)',
      'font: 13px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
      'text-align: left',
      'opacity: 0',
      'transform: translateY(-4px)',
      'transition: opacity 0.14s, transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1)'
    ].join(';')
    list.id = 'password-autocomplete-list'
    // the logins scroll in a part of their own, the foot (Manage Passwords…) staying put under them
    const rows = document.createElement('div')
    rows.style.cssText = 'flex: 0 1 auto; min-height: 0; padding: 4px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: ' +
      (dark ? 'rgba(255,255,255,0.25) transparent' : 'rgba(0,0,0,0.25) transparent')
    list.appendChild(rows)
    // pressing the scroll bar mustn't take the focus from the field (which would close the list)
    list.addEventListener('mousedown', function (e) {
      if (e.isTrusted) e.preventDefault()
    })
    // under the field (above it, when there's more room there), as tall as the window lets it be, and kept
    // there as the page scrolls or moves
    const place = function () {
      const r = field.getBoundingClientRect()
      const gap = 6
      const margin = 8
      const below = window.innerHeight - r.bottom - gap - margin
      const above = r.top - gap - margin
      // all of it, scrolled or not: the rows, and the foot under them
      const natural = rows.scrollHeight + (list.lastChild !== rows ? list.lastChild.offsetHeight + 4 : 0)
      const up = natural > below && above > below
      const room = Math.max(120, up ? above : below)
      list.style.maxHeight = room + 'px'
      list.style.left = r.left + 'px'
      if (up) {
        list.style.top = 'auto'
        list.style.bottom = (window.innerHeight - r.top + gap) + 'px'
      } else {
        list.style.bottom = 'auto'
        list.style.top = (r.bottom + gap) + 'px'
      }
    }
    // a scroll of the list itself moves nothing
    const onScroll = e => { if (e.target !== rows) place() }
    window.addEventListener('scroll', onScroll, true)
    list._stop = () => window.removeEventListener('scroll', onScroll, true)

    // passkeys first, then this host's logins (the one sent on the step before at their top), then, under a
    // quiet line, the rest of the site's (as Search's list has them)
    passkeys.forEach(passkey => addPasskeyOption(rows, passkey, dark))
    const ordered = logins.slice().sort((a, b) => (b.username === lastUsername) - (a.username === lastUsername))
    const here = c => !c.domain || c.domain.replace(/^www\./, '') === thisHost()
    ordered.filter(here).forEach(cred => addOption(rows, cred, dark))
    const elsewhere = ordered.filter(c => !here(c))
    if (elsewhere.length) {
      if (rows.childNodes.length) addHeading(rows, 'Other accounts on ' + (loginsSite || thisHost()), dark)
      elsewhere.forEach(cred => addOption(rows, cred, dark))
    }
    addFooter(list, dark)
    document.documentElement.appendChild(list)
    currentList = list
    place()
    requestAnimationFrame(function () {
      list.style.opacity = '1'
      list.style.transform = 'none'
    })
  }

  /* ---- looking up the page's saved logins ---- */

  let enabled = false
  let lookedUpFields = new WeakSet()
  let lookupPending = false

  // a login field the page hasn't been looked up for: ask (the answer is 'password-autofill-match')
  function lookUp () {
    if (!enabled) return
    const fields = [getBestUsernameField(), getBestPasswordField()].filter(Boolean)
    if (fields.length === 0 || fields.every(f => lookedUpFields.has(f))) return
    fields.forEach(f => lookedUpFields.add(f))
    if (lookupPending) return
    lookupPending = true
    ipc.send('password-autofill', { automatic: true })
    // no answer (a password manager locked, say): the next field asks again
    setTimeout(function () { lookupPending = false }, 5000)
  }

  let lookupTimer = null
  function lookUpSoon () {
    if (lookupTimer) return
    lookupTimer = setTimeout(function () {
      lookupTimer = null
      lookUp()
    }, 300)
  }

  function watchForLoginFields () {
    lookUp()
    // fields added, or shown, or turned into password fields, by the page's own script
    new MutationObserver(function (changes) {
      if (changes.some(c => c.type === 'attributes' ? c.target.tagName === 'INPUT' || c.target.querySelector?.('input')
        : Array.from(c.addedNodes).some(n => n.nodeType === 1 && (n.tagName === 'INPUT' || n.querySelector?.('input'))))) {
        lookUpSoon()
      }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden', 'aria-hidden'] })
  }

  /* ---- the key button, in a focused login field ---- */

  let keyButton = null

  function removeKeyButton () {
    if (keyButton) {
      keyButton._stop()
      keyButton.remove()
      keyButton = null
    }
  }

  function addKeyButton (field) {
    removeKeyButton()
    const box = document.createElement('div')
    box.style.cssText = 'all: initial; position: fixed; width: 20px; height: 20px; z-index: 2147483646; cursor: default; opacity: 0.7; transition: opacity 0.1s;'
    box.style.color = window.getComputedStyle(field).color
    box.appendChild(keyIcon(20, 1.5))
    // at the field's end, and kept there as the page moves under it
    const place = function () {
      if (!field.isConnected) return removeKeyButton()
      const r = field.getBoundingClientRect()
      box.style.left = (r.right - 30) + 'px'
      box.style.top = (r.top + (r.height - 20) / 2) + 'px'
    }
    place()
    let frame = null
    const follow = function () {
      if (frame) return
      frame = requestAnimationFrame(function () { frame = null; place() })
    }
    window.addEventListener('resize', follow)
    window.addEventListener('scroll', follow, true)
    const watcher = new ResizeObserver(follow)
    watcher.observe(field)
    box._stop = function () {
      window.removeEventListener('resize', follow)
      window.removeEventListener('scroll', follow, true)
      watcher.disconnect()
    }
    box.addEventListener('mouseenter', e => { if (e.isTrusted) box.style.opacity = '1' })
    box.addEventListener('mouseleave', e => { if (e.isTrusted) box.style.opacity = '0.7' })
    box.addEventListener('mousedown', function (e) {
      if (!e.isTrusted) return
      e.preventDefault()
      requestAutofill()
    })
    document.documentElement.appendChild(box)
    keyButton = box
  }

  function requestAutofill () {
    if (getBestUsernameField() || getBestPasswordField()) {
      ipc.send('password-autofill')
    }
  }

  /* ---- focus ---- */

  // the field in focus, through any shadow roots
  function focusedField (e) {
    const path = e.composedPath ? e.composedPath() : [e.target]
    return path.find(el => el && el.tagName === 'INPUT') || null
  }

  function onFocus (e) {
    if (!e.isTrusted || filling) return
    const field = focusedField(e)
    if (!isLoginField(field)) return
    addKeyButton(field)
    // the site waiting for a passkey: this site's, listed with the logins
    if (typeof miniPasskeys !== 'undefined') {
      miniPasskeys.offers().then(function (offers) {
        const had = passkeyOffers.length
        passkeyOffers = offers || []
        if ((passkeyOffers.length || had) && document.activeElement === field) showList(field)
      })
    }
    if (savedLogins) {
      showList(field)
    } else {
      // a field the page made just now: looked up at once, and listed when the answer comes
      lookUp()
    }
  }

  function onBlur (e) {
    if (!e.isTrusted) return
    removeKeyButton()
    setTimeout(function () {
      const active = document.activeElement
      if (!isLoginField(active)) removeList()
    }, 150)
  }

  /* ---- from the browser ---- */

  // a page's saved logins (looked up by itself), or the answer to the key or the shortcut
  ipc.on('password-autofill-match', function (event, data) {
    if (!data || data.hostname !== window.location.hostname) return
    lookupPending = false

    if (data.source) loginsSource = data.source
    if (data.site) loginsSite = data.site
    if (data.automatic) {
      savedLogins = data.credentials || []
      // a field in focus already (pages that focus their first field as they load): its list now
      const active = document.activeElement
      if (isLoginField(active)) showList(active)
      // fields added while it was asked: asked about too
      lookUpSoon()
      return
    }

    if (!data.credentials || data.credentials.length === 0) {
      if (keyButton) keyButton.style.color = 'rgb(180, 0, 0)'
    } else if (data.credentials.length === 1) {
      fillCredentials(data.credentials[0])
    } else {
      savedLogins = data.credentials
      const field = getBestUsernameField() || getBestPasswordField()
      if (field) {
        field.focus()
        showList(field)
      }
    }
  })

  // the password for a login chosen from the list
  ipc.on('password-autofill-fill-result', function (event, data) {
    if (!data || data.hostname !== window.location.hostname) return
    fillCredentials({ username: data.username, password: data.password })
  })

  ipc.on('password-autofill-shortcut', function () {
    requestAutofill()
  })

  // a password manager is set up: start looking (with the username sent on this site's step before, if any)
  ipc.on('password-autofill-enabled', function (event, info) {
    if (info && typeof info.username === 'string') lastUsername = info.username
    if (enabled) return
    enabled = true
    window.addEventListener('focusin', onFocus, true)
    window.addEventListener('click', onFocus, true)
    window.addEventListener('focusout', onBlur, true)
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') removeList()
    }, true)
    window.addEventListener('resize', removeList)
    watchForLoginFields()
    // a field in focus already
    const active = document.activeElement
    if (isLoginField(active)) addKeyButton(active)
  })

  // as soon as the page is parsed, not once every image has loaded
  let checked = false
  function check () {
    if (checked) return
    checked = true
    ipc.send('password-autofill-check')
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', e => { if (e.isTrusted) check() })
  } else {
    check()
  }
  window.addEventListener('load', e => { if (e.isTrusted) check() })

  /* ---- saving ---- */

  // the username sent on the step before, for a two-step sign-in (the browser keeps it for the tab, and says
  // so with 'password-autofill-enabled')
  let lastUsername = null

  let typed = null // { username, password } as last typed
  let sentFor = new Set()

  function readForm () {
    const password = getBestPasswordField()
    const username = getBestUsernameField()
    return {
      username: username && username.value ? username.value : '',
      password: password && password.value ? password.value : ''
    }
  }

  // kept as it's typed (the field may be cleared or gone by the time the form is sent)
  window.addEventListener('input', function (e) {
    if (!e.isTrusted) return
    const field = focusedField(e)
    if (!field || !isLoginField(field)) return
    const now = readForm()
    if (now.password) {
      typed = now
    } else if (now.username && typed) {
      typed.username = now.username
    }
  }, true)

  // sent: the password offered to be saved, or (a username alone) the username kept for the next step
  function sent () {
    const now = readForm()
    const login = now.password ? now : typed
    if (!login || !login.password) {
      if (now.username) ipc.send('password-username-entered', now.username)
      return
    }
    const username = login.username || lastUsername || ''
    const key = username + '\n' + login.password
    if (sentFor.has(key)) return
    sentFor.add(key)
    ipc.send('password-form-filled', [window.location.toString(), username, login.password])
  }

  window.addEventListener('submit', function (e) {
    if (e.isTrusted) sent()
  }, true)

  window.addEventListener('keydown', function (e) {
    if (e.isTrusted && e.key === 'Enter' && isLoginField(focusedField(e))) sent()
  }, true)

  /*
  A click on something button-like. A submit button is the form sent; anything else (a <div role=button>, a
  link) counts once the sign-in plainly went ahead: the step's field gone or hidden, the address changed, or
  the page left (pagehide). A password field emptied but still there is a password refused: not offered.
  */
  let pending = null
  function watchAfterClick () {
    const startedAt = window.location.href
    const field = getBestPasswordField()
    clearInterval(pending)
    let checks = 0
    pending = setInterval(function () {
      checks++
      if (window.location.href !== startedAt || (field && !isVisible(field)) || (!field && !getBestUsernameField())) {
        clearInterval(pending)
        pending = null
        sent()
      } else if (checks > 20) {
        clearInterval(pending)
        pending = null
      }
    }, 250)
  }

  window.addEventListener('click', function (e) {
    if (!e.isTrusted) return
    const path = e.composedPath()
    const button = path.find(el => el && el.nodeType === 1 && (el.tagName === 'BUTTON' || (el.tagName === 'INPUT' && ['submit', 'button', 'image'].includes(el.type)) || el.getAttribute('role') === 'button' || el.tagName === 'A'))
    if (!button) return
    const form = readForm()
    if (!form.password && !(typed && typed.password) && !form.username) return
    const isSubmit = (button.tagName === 'BUTTON' && (button.type === 'submit') && button.form) || (button.tagName === 'INPUT' && button.type !== 'button' && button.form)
    if (isSubmit) {
      sent()
    } else {
      watchAfterClick()
    }
  }, true)

  // the page left while a sign-in was under way
  window.addEventListener('pagehide', function (e) {
    if (e.isTrusted && pending) {
      clearInterval(pending)
      pending = null
      sent()
    }
  })

  // form.submit() called by the page's own script
  electron.webFrame.executeJavaScript(`
  (function () {
    var origSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function () {
      window.postMessage({message: 'formSubmit'}, '*');
      return origSubmit.apply(this, arguments);
    };
  })();
  `)

  window.addEventListener('message', function (e) {
    if (!e.isTrusted || e.source !== window) return
    if (e.data && e.data.message === 'formSubmit') {
      sent()
    }
  })

  /* ---- a new password, made up ---- */

  const passwordGenerationCharset = 'bcdfghjklmnpqrstvwxyzBCDFGHJKLMNPQRSTVWXYZ0123456789-_!'

  /*
  Multiple generation requests use the same password for a 5-minute period so that it's easier to fill "confirm password" fields
  Since this script is part of the preload, it will only persist for a single page navigation
  */
  let priorGeneratedPassword = ''

  ipc.on('generate-password', function (e, location) {
    const input = (document.activeElement && document.activeElement.matches('input[type=password]')) ? document.activeElement : Array.from(document.elementsFromPoint(location.x, location.y)).find(el => el.matches('input[type=password]'))
    if (!input) return

    let generatedPassword = priorGeneratedPassword
    if (!generatedPassword) {
      const values = new Uint8Array(16)
      crypto.getRandomValues(values)
      values.forEach(function (value) {
        generatedPassword += passwordGenerationCharset[Math.floor((value / 256) * passwordGenerationCharset.length)]
      })
      priorGeneratedPassword = generatedPassword
      setTimeout(() => { priorGeneratedPassword = '' }, 5 * 60 * 1000)
    }

    setValue(input, generatedPassword)
    const confirmationInput = getPasswordConfirmationField(input)
    if (confirmationInput) {
      setValue(confirmationInput, generatedPassword)
    }

    setTimeout(function () {
      if (input.value === generatedPassword) {
        const username = getBestUsernameField()
        ipc.send('password-form-filled', [window.location.toString(), (username && username.value) || lastUsername || '', generatedPassword])
      }
    }, 0)
  })
})()
