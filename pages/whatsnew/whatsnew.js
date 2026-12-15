/*
What's New: the releases in dist/whatsnew.json (made from CHANGELOG.md by scripts/buildWhatsNew.js), newest
first: each a heading with its date (or "pre-release"), its summary, and its groups of lines. The lines are
the build's own HTML from the changelog, escaped there, with only bold, code and links kept. A few releases are
drawn at first, and more as the end of the page comes near.
*/

const releases = document.getElementById('releases')

const batch = 4 // releases drawn at a time
let pending = [] // the releases not drawn yet

// the end of what's drawn: near it, the next few releases. The body is what scrolls (whatsnew.css), so it's
// measured against the body, the margin reaching below what's shown.
const end = document.createElement('div')
const watcher = new IntersectionObserver(function (entries) {
  if (entries.some(e => e.isIntersecting)) drawMore()
}, { root: document.body, rootMargin: '0px 0px 1200px 0px' })

function draw (data) {
  releases.textContent = ''
  pending = (data.releases || []).slice()
  drawMore()
  releases.after(end)
  watcher.observe(end)
}

function drawMore () {
  pending.splice(0, batch).forEach(function (release) {
    const section = document.createElement('section')
    section.className = 'release'

    const heading = document.createElement('h2')
    const name = document.createElement('span')
    name.textContent = release.title
    heading.appendChild(name)
    if (release.preRelease || release.date) {
      const when = document.createElement('span')
      when.className = 'when'
      when.textContent = release.date || l('whatsNewPreRelease')
      heading.appendChild(when)
    }
    section.appendChild(heading)

    if (release.summary) {
      const summary = document.createElement('p')
      summary.className = 'summary'
      summary.innerHTML = release.summary
      section.appendChild(summary)
    }

    release.groups.forEach(function (group) {
      const title = document.createElement('h3')
      title.textContent = group.title
      section.appendChild(title)
      const list = document.createElement('ul')
      group.items.forEach(function (item) {
        const line = document.createElement('li')
        line.innerHTML = item
        list.appendChild(line)
      })
      section.appendChild(list)
    })

    releases.appendChild(section)
  })
  if (!pending.length) {
    watcher.disconnect()
  } else if (end.isConnected) {
    // still near the end after these (a tall window): watched afresh, so it's told again
    watcher.unobserve(end)
    watcher.observe(end)
  }
}

document.title = l('whatsNewTitle')
document.querySelectorAll('[data-string]').forEach(el => { el.textContent = l(el.getAttribute('data-string')) })

fetch('../../dist/whatsnew.json')
  .then(response => response.json())
  .then(draw)
  .catch(function () {
    releases.innerHTML = '<p class="empty"></p>'
    releases.firstChild.textContent = l('whatsNewMissing')
  })
