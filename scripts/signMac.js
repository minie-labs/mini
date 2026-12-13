const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

/*
Signed from the inside out, as Apple asks: every Mach-O file first (the deepest first), then every bundle
(helper apps, frameworks), then Mini itself. codesign --deep signs only what's inside bundles' expected
places: it left Electron's libffmpeg.dylib and libvk_swiftshader.dylib (in the framework's Libraries) and
Squirrel's ShipIt (in its Resources) with Electron's own signatures, and Apple refused the app for them.
*/
const MACH_O = ['feedface', 'cefaedfe', 'feedfacf', 'cffaedfe', 'cafebabe', 'bebafeca']

function isMachO (file) {
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(4)
    return fs.readSync(fd, head, 0, 4, 0) === 4 && MACH_O.includes(head.toString('hex'))
  } finally {
    fs.closeSync(fd)
  }
}

function signInsideOut (appPath, identity, options = {}) {
  const entitlements = path.resolve('resources/entitlements.mac.plist')
  const files = []
  const bundles = []
  const walk = function (dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      // a framework's Versions/Current and its top-level links: the real files are reached once, by their own path
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        walk(full)
        if (/\.(app|framework|xpc|bundle)$/.test(entry.name)) bundles.push(full)
      } else if (entry.isFile() && isMachO(full)) {
        files.push(full)
      }
    }
  }
  walk(appPath)
  const depth = p => p.split(path.sep).length
  const sign = function (target, withEntitlements) {
    // (no timestamp for an ad hoc signature, which is only for trying this out)
    const args = ['-s', identity, '-f', '--options', 'runtime'].concat(options.timestamp === false ? [] : ['--timestamp'])
    if (withEntitlements) args.push('--entitlements', entitlements)
    execFileSync('codesign', [...args, target], { stdio: ['ignore', 'ignore', 'inherit'] })
  }
  files.sort((a, b) => depth(b) - depth(a)).forEach(f => sign(f, !/\.(dylib|so)$/.test(f)))
  bundles.sort((a, b) => depth(b) - depth(a)).forEach(b => sign(b, b.endsWith('.app')))
  sign(appPath, true)
  console.log('signed ' + files.length + ' binaries and ' + (bundles.length + 1) + ' bundles')
}

module.exports = signInsideOut
