/*
What's New (pages/whatsnew) from CHANGELOG.md, which isn't shipped with Mini (no .md file is): each
"## version" a release, the paragraph under it its summary, each "### group" a heading over its "- " lines.
Unreleased is shown as Mini's pre-release, its Added and Changed as Search names them, New and Better. Bold,
code and links are kept; everything else is plain text. Written to dist/whatsnew.json, with the version.

A version can also say what Settings › What's New and the card after an update show, as Search's do, in three
groups of its own (not among the notes):

  ### Highlights
  - `carbon:link` **Where a link goes**: its address at the page's lower left as the pointer rests on it.
  ### New Settings
  - `carbon:star` showWhatsNewAfterUpdate **What's New after an update**: Off: no card after Mini updates.
  ### Also New
  - A short line of its own.

An icon is the icon font's name (ext/icons/iconfont.css) or mini:sparkle; a setting is a switch, by its key.
*/

const fs = require('fs')
const path = require('path')
const { writeIfChanged } = require('./buildUtils.js')

const root = path.resolve(__dirname, '..')
const outFile = path.join(root, 'dist', 'whatsnew.json')

const groupNames = { Added: 'New', Changed: 'Better' }

function escape (text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// a line's Markdown as HTML: **bold**, `code`, [text](https://…)
function inline (text) {
  return escape(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
}

// `icon` [key] **Title**: line
function special (item, withKey) {
  const m = item.match(withKey
    ? /^`([\w:-]+)`\s+([A-Za-z]\w*)\s+\*\*([^*]+)\*\*:?\s*(.*)$/
    : /^`([\w:-]+)`\s+()\*\*([^*]+)\*\*:?\s*(.*)$/)
  if (!m) throw new Error('CHANGELOG.md: not as its group has them: ' + item)
  return Object.assign({ icon: m[1], title: escape(m[3]), line: inline(m[4]) }, withKey ? { key: m[2] } : {})
}
const specialGroups = { Highlights: 'highlights', 'New Settings': 'settings', 'Also New': 'also' }

function parse (markdown) {
  const releases = []
  let release = null
  let group = null
  let item = null
  let summary = null
  markdown.split('\n').forEach(function (line) {
    if (/^## /.test(line)) {
      const name = line.slice(3).trim()
      release = { title: name === 'Unreleased' ? 'Mini' : name, preRelease: name === 'Unreleased', summary: '', groups: [] }
      releases.push(release)
      group = item = null
      summary = []
    } else if (!release) {
      // the introduction, before the first release
    } else if (/^### /.test(line)) {
      const name = line.slice(4).trim()
      group = { title: groupNames[name] || name, items: [] }
      release.groups.push(group)
      item = summary = null
    } else if (/^- /.test(line) && group) {
      item = line.slice(2).trim()
      group.items.push(item)
    } else if (/^\s+\S/.test(line) && item !== null && group) {
      // a line carried on
      group.items[group.items.length - 1] += ' ' + line.trim()
      item = group.items[group.items.length - 1]
    } else if (line.trim() && summary) {
      summary.push(line.trim())
      release.summary = summary.join(' ')
    } else if (!line.trim()) {
      item = null
    }
  })
  return releases.map(r => ({
    title: r.title,
    preRelease: r.preRelease,
    summary: inline(r.summary),
    groups: r.groups.filter(g => g.items.length > 0 && !specialGroups[g.title]).map(g => ({ title: g.title, items: g.items.map(inline) })),
    highlights: [].concat(...r.groups.filter(g => g.title === 'Highlights').map(g => g.items.map(i => special(i, false)))),
    settings: [].concat(...r.groups.filter(g => g.title === 'New Settings').map(g => g.items.map(i => special(i, true)))),
    also: [].concat(...r.groups.filter(g => g.title === 'Also New').map(g => g.items.map(inline)))
  }))
}

function buildWhatsNew () {
  const markdown = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')
  const data = {
    version: require(path.join(root, 'package.json')).version,
    // the commit count it's built from (scripts/buildNumber.js): 0.1.0-rc.0 (3453)
    build: require('./buildNumber.js')(),
    releases: parse(markdown)
  }
  // without these groups, Settings › What's New shows only a line for the version
  const newest = data.releases.find(r => r.groups.length || r.highlights.length)
  if (newest && !newest.highlights.length && !newest.also.length) {
    console.warn('CHANGELOG.md: ' + newest.title + ' has no Highlights or Also New: Settings › What\'s New shows only its summary line')
  }
  return writeIfChanged(outFile, JSON.stringify(data, null, 1))
}

if (module.parent) {
  module.exports = buildWhatsNew
} else {
  buildWhatsNew()
}
