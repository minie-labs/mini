/*
Notifications, as a site sees them before you've decided: "default" (not asked yet), as in Chrome. Electron's
permission check can only answer yes or no, and Mini's says no until you allow a site (main/permissionManager.js),
so Notification.permission read "denied", and sites said "Your browser does not allow web notifications" and
never asked, though asking shows Mini's prompt. Here, in the page's own world before its scripts run: denied
reads as default, and navigator.permissions' denied as prompt, unless you've turned the site down (Settings ›
Privacy › Site Permissions, or No to its question on this page).
*/
if (/^https?:/.test(window.location.href)) {
  let refused = false
  try {
    refused = ipc.sendSync('notificationsRefused') === true
  } catch (e) {}
  try {
    electron.contextBridge.executeInMainWorld({
      func: function (refusedAlready) {
        let refused = refusedAlready
        const N = window.Notification
        if (!N) return
        // each through the browser's own (a Proxy of it), so it reads as built in
        const own = Object.getOwnPropertyDescriptor(N, 'permission')
        if (own && own.get) {
          const getter = new Proxy(own.get, {
            apply: function (target, self, args) {
              const value = Reflect.apply(target, self, args)
              return value === 'denied' && !refused ? 'default' : value
            }
          })
          Object.defineProperty(N, 'permission', { configurable: true, enumerable: true, get: getter })
        }
        const request = N.requestPermission
        if (request) {
          N.requestPermission = new Proxy(request, {
            apply: function (target, self, args) {
              const callback = typeof args[0] === 'function' ? args[0] : null
              return Promise.resolve(Reflect.apply(target, self, [])).then(function (result) {
                if (result === 'denied') refused = true
                if (callback) callback(result)
                return result
              })
            }
          })
        }
        const perms = navigator.permissions
        if (perms && perms.query) {
          const query = perms.query
          Permissions.prototype.query = new Proxy(query, {
            apply: function (target, self, args) {
              const name = args[0] && args[0].name
              return Reflect.apply(target, self, args).then(function (status) {
                if ((name !== 'notifications' && name !== 'push') || status.state !== 'denied' || refused) return status
                // the same status, reading prompt until it changes
                return new Proxy(status, {
                  get: function (target, key) {
                    if (key === 'state') return target.state === 'denied' && !refused ? 'prompt' : target.state
                    const value = Reflect.get(target, key, target)
                    return typeof value === 'function' ? value.bind(target) : value
                  },
                  set: function (target, key, value) {
                    target[key] = value
                    return true
                  }
                })
              })
            }
          })
        }
      },
      args: [refused]
    })
  } catch (e) {}
}
