/*
A release's notes on GitHub, from the changelog: bun scripts/releaseNotes.js 0.1.0-rc.11 [notes.md]

The version's own section of CHANGELOG.md ("## Mini 0.1.0-rc.11 (…)"), or Unreleased until it's been given a
number, without the groups that are Settings › What's New's own (### Highlights, ### New Settings, ### Also New:
scripts/buildWhatsNew.js), which carry its icons and setting keys. Written to the file given, or printed.

A script of its own rather than a few lines inside the release workflow: there it was an awk program in single
quotes, and an apostrophe in a comment ended it early, so 0.1.0-rc.11's release failed after every package was
built. The workflow runs this first thing (the guard job), so the notes can't stop a release that late again.
*/
const fs = require('fs')
const path = require('path')

const whatsNewGroups = ['Highlights', 'New Settings', 'Also New']

function notesFor (changelog, version) {
  const lines = changelog.replace(/\r/g, '').split('\n')
  const out = []
  let found = false
  let skip = false
  for (const line of lines) {
    const release = /^## (.*)$/.exec(line)
    if (release) {
      if (found) break
      const title = release[1].trim()
      // this version exactly (0.1.0-rc.1 isn't 0.1.0-rc.11), or Unreleased
      const named = /^Mini (\S+)/.exec(title)
      if ((named && named[1] === version) || /^Unreleased\b/.test(title)) {
        found = true
        skip = false
      }
      continue
    }
    if (!found) continue
    const group = /^### (.*)$/.exec(line)
    if (group) skip = whatsNewGroups.includes(group[1].trim())
    if (!skip) out.push(line)
  }
  return out.join('\n').trim()
}

if (require.main === module) {
  const version = (process.argv[2] || '').replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+(-rc\.\d+)?$/.test(version)) {
    console.error('releaseNotes: give the version, as 0.1.0-rc.11')
    process.exit(1)
  }
  const changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8')
  const notes = notesFor(changelog, version) || 'Mini v' + version
  if (process.argv[3]) {
    fs.writeFileSync(process.argv[3], notes + '\n')
    console.log('release notes for ' + version + ': ' + notes.split('\n').length + ' lines')
  } else {
    console.log(notes)
  }
}

module.exports = notesFor
