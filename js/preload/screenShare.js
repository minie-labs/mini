/*
Screen sharing's bar (main/screenShare.js): "meet.google.com is sharing your screen", with Stop, while the page
has something shared. The page's getDisplayMedia is watched, in its own world, for what it gets and for that
ending (its tracks stopped or ended); the bar is told as it starts and as the last of it ends. Stop, from the
bar, stops those tracks, which ends the sharing as the page's own Stop would.
*/
;(function () {
  const ipc = require('electron').ipcRenderer
  // the two worlds meet on the page's own document: these events pass between them
  const said = 'mini-screen-share-' + Math.random().toString(36).slice(2)
  try {
    require('electron').contextBridge.executeInMainWorld({
      func: function (said) {
        const devices = navigator.mediaDevices
        if (!devices || !devices.getDisplayMedia) return
        const ask = devices.getDisplayMedia.bind(devices)
        const live = new Set()
        const tell = () => document.dispatchEvent(new CustomEvent(said, { detail: live.size > 0 }))
        const gone = function (track) {
          if (live.delete(track)) tell()
        }
        // a copy of a shared track (a call sending it on, say) is shared too
        const clone = MediaStreamTrack.prototype.clone
        MediaStreamTrack.prototype.clone = function () {
          const copy = clone.call(this)
          if (live.has(this)) {
            live.add(copy)
            copy.addEventListener('ended', () => gone(copy))
          }
          return copy
        }
        const stop = MediaStreamTrack.prototype.stop
        MediaStreamTrack.prototype.stop = function () {
          stop.call(this)
          gone(this)
        }
        devices.getDisplayMedia = function getDisplayMedia () {
          return ask.apply(null, arguments).then(function (stream) {
            stream.getTracks().forEach(function (track) {
              live.add(track)
              track.addEventListener('ended', () => gone(track))
            })
            tell()
            return stream
          })
        }
        document.addEventListener(said + '-stop', function () {
          Array.from(live).forEach(track => stop.call(track))
          live.clear()
          tell()
        })
      },
      args: [said]
    })
  } catch (e) {
    return
  }
  let sharing = false
  document.addEventListener(said, function (e) {
    if (e.detail === sharing) return
    sharing = e.detail
    ipc.send('screenShareLive', sharing)
  })
  ipc.on('screenShareStop', function () {
    document.dispatchEvent(new CustomEvent(said + '-stop'))
  })
})()
