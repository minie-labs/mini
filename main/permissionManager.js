var pendingPermissions = []
var grantedPermissions = []
var nextPermissionId = 1

/*
All permission requests are given to the renderer on each change,
it will figure out what updates to make
*/
function sendPermissionsToRenderers () {
  //send all requests to all windows - the tab bar in each will figure out what to display
  windows.getAll().forEach(function(win) {
    sendIPCToWindow(win, 'updatePermissions', pendingPermissions.concat(grantedPermissions).map(p => {
      // remove properties that can't be serialized over IPC
      return {
        permissionId: p.permissionId,
        tabId: p.tabId,
        origin: p.origin,
        permission: p.permission,
        details: p.details,
        granted: p.granted
      }
    }))
  })
}

function removePermissionsForContents (contents) {
  pendingPermissions = pendingPermissions.filter(perm => perm.contents !== contents)
  grantedPermissions = grantedPermissions.filter(perm => perm.contents !== contents)

  sendPermissionsToRenderers()
}

/*
Was permission already granted for this origin?
*/
function isPermissionGrantedForOrigin (requestOrigin, requestPermission, requestDetails) {
  for (var i = 0; i < grantedPermissions.length; i++) {
    if (requestOrigin === grantedPermissions[i].origin) {
      if (requestPermission === 'notifications' && grantedPermissions[i].permission === 'notifications') {
        return true
      }

      if (requestPermission === 'pointerLock' && grantedPermissions[i].permission === 'pointerLock') {
        return true
      }

      if (requestPermission === 'media' && grantedPermissions[i].permission === 'media') {
        // type 1: from permissionCheckHandler
        // request has a single media type
        if (requestDetails.mediaType && grantedPermissions[i].details.mediaTypes.includes(requestDetails.mediaType)) {
          return true
        }
        // type 2: from a permissionRequestHandler
        // request has multiple media types
        // TODO existing granted permissions should be merged together (i.e. if there is an existing permission for audio, and another for video, a new request for audio+video should be approved, but it currently won't be)
        if (requestDetails.mediaTypes && requestDetails.mediaTypes.every(type => grantedPermissions[i].details.mediaTypes.includes(type))) {
          return true
        }

        //type 3: a general media permission with no specific type
        //occurs immediately after granting a more specific permission type
        if (!requestDetails.mediaType && !requestDetails.mediaTypes && grantedPermissions[i].permission === 'media') {
          return true
        }
      }
    }
  }
  return false
}

/*
The same page asking for the same thing while its first ask is still waiting: its answer is given to this
ask too, when it comes. True if there was one to join.
*/
function joinPendingRequest (webContents, permission, details, callback) {
  const kinds = function (d) {
    return ((d && (d.mediaTypes || (d.mediaType ? [d.mediaType] : []))) || []).slice().sort().join(',')
  }
  const waiting = pendingPermissions.find(p => p.contents === webContents && p.permission === permission && kinds(p.details) === kinds(details))
  if (!waiting) {
    return false
  }
  const first = waiting.callback
  waiting.callback = function (allowed) {
    first(allowed)
    callback(allowed)
  }
  return true
}

/*
Is there already a pending request of the given type for this origin?
 */
function hasPendingRequestForOrigin (requestOrigin, permission, details) {
  for (var i = 0; i < pendingPermissions.length; i++) {
    if (requestOrigin === pendingPermissions[i].origin && permission === pendingPermissions[i].permission) {
      return true
    }
  }
  return false
}

/*
Site permissions, as Search has them: for each site, Camera, Microphone, Location and Notifications are
Ask (the default), Allow or Deny, kept in settings (sitePermissions: { host: { camera: 'allow', ... } }),
set from a site's menu (js/navbar/siteMenu.js) or by answering its request (js/navbar/permissionPrompt.js).
What decides is the site in the address bar, so a call embedded in a page (an iframe) is asked about as
that page.
*/
function permissionKinds (permission, details) {
  if (permission === 'media') {
    const types = details.mediaTypes || (details.mediaType ? [details.mediaType] : [])
    return types.map(t => (t === 'video' ? 'camera' : t === 'audio' ? 'microphone' : null)).filter(Boolean)
  }
  if (permission === 'geolocation') {
    return ['location']
  }
  if (permission === 'notifications') {
    return ['notifications']
  }
  return []
}

function siteDecision (host, kind) {
  const all = settings.get('sitePermissions') || {}
  return (all[host] && all[host][kind]) || 'ask'
}

function rememberSiteDecision (host, kinds, value) {
  const all = Object.assign({}, settings.get('sitePermissions') || {})
  all[host] = Object.assign({}, all[host] || {})
  kinds.forEach(kind => { all[host][kind] = value })
  settings.set('sitePermissions', all)
}

// the site a request belongs to: the page's own address (the frame asking may be embedded in it)
function siteHost (webContents, fallbackURL) {
  try {
    return new URL(webContents.getURL() || fallbackURL).hostname
  } catch (e) {
    try {
      return new URL(fallbackURL).hostname
    } catch (e2) {
      return null
    }
  }
}

function pagePermissionRequestHandler (webContents, permission, callback, details) {
  if (permission === 'fullscreen') {
    callback(true)
    return
  }
  /*
  Sharing the screen: let through here, from the page or a frame in it (a call is usually embedded:
  talk.brave.com runs its meeting in a frame from 8x8.vc); main/screenShare.js asks, and decides.
  */
  if (permission === 'display-capture') {
    callback(true)
    return
  }

  const kinds = permissionKinds(permission, details)

  // camera, microphone, location, notifications: the site's own choices first
  if (kinds.length > 0) {
    const host = siteHost(webContents, details.requestingUrl)
    if (!host) {
      callback(false)
      return
    }
    const decisions = kinds.map(kind => siteDecision(host, kind))
    if (decisions.includes('deny')) {
      callback(false)
      return
    }
    if (decisions.every(d => d === 'allow')) {
      callback(true)
      noteGranted(webContents, host, permission, details, kinds)
      return
    }
    // asking: the request is shown (permissionPrompt.js), as the page's own
    details = Object.assign({}, details, { kinds: kinds })
    details.requestingUrl = webContents.getURL() || details.requestingUrl
  } else if (!details.isMainFrame) {
    // not supported for now to simplify the UI
    callback(false)
    return
  }

  if (!details.requestingUrl) {
    callback(false)
    return
  }

  if (permission === 'clipboard-sanitized-write') {
    callback(true)
    return
  }


  let requestOrigin
  try {
    requestOrigin = new URL(details.requestingUrl).hostname
  } catch (e) {
    // invalid URL
    console.warn(e, details.requestingUrl)
    callback(false)
    return
  }

  /*
  Geolocation requires a Google API key (https://www.electronjs.org/docs/api/environment-variables#google_api_key), so it is disabled.
  Other permissions aren't supported for now to simplify the UI
  */
  if (['media', 'notifications', 'pointerLock', 'geolocation'].includes(permission)) {
    /*
    If permission was previously granted for this origin in a different tab, new requests should be allowed
    */
    if (isPermissionGrantedForOrigin(requestOrigin, permission, details)) {
      callback(true)

      if (!grantedPermissions.some(grant => grant.contents === webContents && grant.permission === permission)) {
        grantedPermissions.push({
          permissionId: nextPermissionId,
          tabId: getTabIDFromWebContents(webContents),
          contents: webContents,
          origin: requestOrigin,
          permission: permission,
          details: details,
          granted: true
        })

        sendPermissionsToRenderers()
        nextPermissionId++
      }
    } else if (permission === 'notifications' && hasPendingRequestForOrigin(requestOrigin, permission, details)) {
      /*
      Sites sometimes make a new request for each notification, which can generate multiple requests if the first one wasn't approved.
      TODO this isn't entirely correct (some requests will be rejected when they should be pending) - correct solution is to show a single button to approve all requests in the UI.
      */
      callback(false)
    } else if (miniSmallWindow.of(webContents)) {
      // a page in a small window, which has no tab to show the question on: asked in its window
      miniSmallWindow.askPermission(miniSmallWindow.of(webContents), requestOrigin, details.kinds || []).then(function (allowed) {
        if (allowed && details.kinds && details.kinds.length) rememberSiteDecision(requestOrigin, details.kinds, 'allow')
        callback(allowed)
      })
    } else if (joinPendingRequest(webContents, permission, details, callback)) {
      // the same page asking again while its first ask is waiting (Google asks for the location each time
      // its page is shown): one request, answered once for all of them, and one icon on the tab
    } else {
      pendingPermissions.push({
        permissionId: nextPermissionId,
        tabId: getTabIDFromWebContents(webContents),
        contents: webContents,
        origin: requestOrigin,
        permission: permission,
        details: details,
        callback: callback
      })

      sendPermissionsToRenderers()
      nextPermissionId++
    }

    /*
    Once this view is closed or navigated to a new page, these permissions should be revoked (watched once
    per page: a page asking again and again added a listener each time)
    */
    if (!webContents.__airPermissionsWatched) {
      webContents.__airPermissionsWatched = true
      webContents.on('did-start-navigation', function (e, url, isInPlace, isMainFrame, frameProcessId, frameRoutingId) {
        if (isMainFrame && !isInPlace) {
          removePermissionsForContents(webContents)
        }
      })
      webContents.once('destroyed', function () {
        // check whether the app is shutting down to avoid an electron crash (TODO remove this)
        if (windows.getAll().length > 0) {
          removePermissionsForContents(webContents)
        }
      })
    }
  } else {
    callback(false)
  }
}

function pagePermissionCheckHandler (webContents, permission, requestingOrigin, details) {
  // sharing the screen, from a frame too: main/screenShare.js asks
  if (permission === 'display-capture') {
    return true
  }

  /*
  Camera, microphone and location: available unless the site is denied them. A site checks before it asks,
  and Electron can only answer yes or no (there's no "not decided yet"); a no made call sites say their
  camera was blocked without ever asking. The request itself still goes through the prompt.
  */
  const kinds = permissionKinds(permission, details || {})
  if (kinds.length > 0 && permission !== 'notifications') {
    const host = webContents ? siteHost(webContents, requestingOrigin) : null
    return !!host && !kinds.some(kind => siteDecision(host, kind) === 'deny')
  }
  if (permission === 'notifications' && webContents) {
    const host = siteHost(webContents, requestingOrigin)
    if (host && siteDecision(host, 'notifications') !== 'ask') {
      return siteDecision(host, 'notifications') === 'allow'
    }
  }

  if (!details.isMainFrame && requestingOrigin !== details.embeddingOrigin) {
    return false
  }

  // TODO sometimes the origin field is blank, figure out why
  if (!requestingOrigin) {
    return false
  }

  if (permission === 'clipboard-sanitized-write') {
    return true
  }

  let requestHostname
  try {
    requestHostname = new URL(requestingOrigin).hostname
  } catch (e) {
    // invalid URL
    console.warn(e, requestingOrigin)
    return false
  }

  return isPermissionGrantedForOrigin(requestHostname, permission, details)
}

app.whenReady().then(function () {
  session.defaultSession.setPermissionRequestHandler(pagePermissionRequestHandler)
  session.defaultSession.setPermissionCheckHandler(pagePermissionCheckHandler)
})

app.on('session-created', function (session) {
  session.setPermissionRequestHandler(pagePermissionRequestHandler)
  session.setPermissionCheckHandler(pagePermissionCheckHandler)
})

// a permission granted without asking (the site allowed): noted, so the tab shows it in use
function noteGranted (webContents, host, permission, details, kinds) {
  // already noted for this page: what's newly in use joins it (a call asks for the microphone, then the
  // camera, separately; both show in the tab)
  const existing = grantedPermissions.find(grant => grant.contents === webContents && grant.permission === permission)
  if (existing) {
    const before = JSON.stringify([existing.details.kinds, existing.details.mediaTypes])
    const union = (a, b) => Array.from(new Set((a || []).concat(b || [])))
    existing.details = Object.assign({}, existing.details, {
      kinds: union(existing.details.kinds, kinds),
      mediaTypes: union(existing.details.mediaTypes, details.mediaTypes)
    })
    if (JSON.stringify([existing.details.kinds, existing.details.mediaTypes]) !== before) {
      sendPermissionsToRenderers()
    }
    return
  }
  grantedPermissions.push({
    permissionId: nextPermissionId++,
    tabId: getTabIDFromWebContents(webContents),
    contents: webContents,
    origin: host,
    permission: permission,
    details: Object.assign({}, details, { kinds: kinds }),
    granted: true
  })
  sendPermissionsToRenderers()
  webContents.once('destroyed', function () {
    if (windows.getAll().length > 0) {
      removePermissionsForContents(webContents)
    }
  })
}

/*
An answer to a request (js/navbar/permissionPrompt.js). Allow is remembered for the site; Don't Allow only
for this page: the request is refused, and asked again on the next visit.
*/
ipc.on('permissionDecision', function (e, { permissionId, allow }) {
  for (var i = 0; i < pendingPermissions.length; i++) {
    const request = pendingPermissions[i]
    if (permissionId && request.permissionId === permissionId) {
      pendingPermissions.splice(i, 1)
      if (allow) {
        request.granted = true
        request.callback(true)
        grantedPermissions.push(request)
        if (request.details.kinds) {
          rememberSiteDecision(request.origin, request.details.kinds, 'allow')
        }
      } else {
        request.callback(false)
      }
      sendPermissionsToRenderers()
      break
    }
  }
})

ipc.on('permissionGranted', function (e, permissionId) {
  for (var i = 0; i < pendingPermissions.length; i++) {
    if (permissionId && pendingPermissions[i].permissionId === permissionId) {
      pendingPermissions[i].granted = true
      pendingPermissions[i].callback(true)
      grantedPermissions.push(pendingPermissions[i])
      pendingPermissions.splice(i, 1)

      sendPermissionsToRenderers()
      break
    }
  }
})

// whether you've turned this page's site down for notifications (js/preload/notifications.js: until you have,
// the site reads them as not asked yet, as in Chrome, rather than refused)
ipc.on('notificationsRefused', function (e) {
  let refused = false
  try {
    const host = siteHost(e.sender, e.senderFrame && e.senderFrame.url)
    refused = !!host && siteDecision(host, 'notifications') === 'deny'
  } catch (err) {}
  e.returnValue = refused
})
