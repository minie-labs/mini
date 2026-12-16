// the swipe disc's page: drawn from where the fingers have got to (main/miniSwipe.js), as Search's Disc
const { ipcRenderer } = require('electron')
const disc = document.getElementById('disc')
const ring = document.querySelector('.ring')
const arrow = document.querySelector('.arrow')
let back = null
ipcRenderer.on('swipePull', function (e, pull) {
  if (!pull) {
    disc.classList.remove('shown', 'going')
    back = null
    return
  }
  document.documentElement.classList.toggle('dark', !!pull.dark)
  if (pull.back !== back) {
    // a disc for each edge, never one that changes edges: it starts again from nothing
    back = pull.back
    document.documentElement.classList.toggle('forward', !pull.back)
    disc.classList.remove('shown', 'going')
    void disc.offsetWidth
  }
  // the fingers can travel as far as they like; the disc stops short
  const reach = 150 * (1 - Math.exp(-pull.travel / 110))
  const grown = Math.min(1, pull.travel / 110)
  const scale = pull.going ? 1.08 : 0.86 + 0.14 * grown
  // the ring closes exactly where letting go would go (70 points, js/preload/swipe.js's ARM), and opens
  // a little when drawn back from there: Search's Mac tap says so; here the ring has to
  const wound = pull.armed || pull.going ? 1 : Math.min(0.92, pull.travel / 70)
  const offset = (pull.back ? 1 : -1) * (10 + reach * 0.2 + (pull.going ? 12 : 0))
  disc.style.translate = offset + 'px 0'
  disc.style.transform = 'scale(' + scale + ')'
  ring.style.strokeDasharray = (wound * 100) + ' 100'
  arrow.style.opacity = 0.4 + 0.6 * wound
  disc.classList.add('shown')
  disc.classList.toggle('going', !!pull.going)
})
