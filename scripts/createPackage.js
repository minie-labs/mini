const builder = require('electron-builder')
const Platform = builder.Platform
const Arch = builder.Arch

const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses')
const path = require('path')

function toPath (platform, arch) {
  if (platform == 'win32') {
    switch (arch) {
      case Arch.arm64:
        return 'dist/app/win-arm64-unpacked'
      case Arch.x64:
        return 'dist/app/win-unpacked'
      default:
        return null
    }
  } else if (platform == 'linux') {
    switch (arch) {
      case Arch.x64:
        return 'dist/app/linux-unpacked'
      case Arch.arm64:
        return 'dist/app/linux-arm64-unpacked'
      default:
        return null
    }
  } else if (platform == 'mac') {
    switch (arch) {
      case Arch.arm64:
        return 'dist/app/mac-arm64'
      case Arch.x64:
        return 'dist/app/mac'
      default:
        return null
    }
  }
}

module.exports = function (platform, extraOptions) {
  //https://github.com/electron-userland/electron-builder/issues/6365#issuecomment-1186038034
  const afterPack = async context => {
    const ext = {
      darwin: '.app',
      win32: '.exe',
      linux: ['']
    }[context.electronPlatformName]

    const IS_LINUX = context.electronPlatformName === 'linux'
    const executableName = IS_LINUX
      ? context.packager.appInfo.productFilename.toLowerCase().replace('-dev', '')
      : context.packager.appInfo.productFilename

    const electronBinaryPath = path.join(
      context.appOutDir,
      `${executableName}${ext}`
    )

    // the package's copies of the built scripts, without comments and whitespace (scripts/stripPackage.js): first,
    // before anything signs the package
    require('./stripPackage.js')(context.electronPlatformName === 'darwin'
      ? path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app', 'Contents', 'Resources', 'app')
      : path.join(context.appOutDir, 'resources', 'app'))

    /*
    Netflix plays only in a Mac or Windows app VMP-signed by castLabs' EVS (free: pip install castlabs-evs, then
    python3 -m castlabs_evs.account signup / reauth). EVS signs only Electron as castLabs built it: with this
    fuse flipped it refused ("Binary signature denied"; their FAQ's one accepted fuse set needs an asar, which
    Mini hasn't), so the fuse is flipped on Linux alone, which needs no signing. Before buildMac.js's codesign,
    as EVS requires on the Mac. Without an EVS account, skipped: Spotify still plays. With one named
    (EVS_ACCOUNT_NAME, as CI has), a failed signing fails the build.
    */
    if (IS_LINUX) {
      await flipFuses(electronBinaryPath, {
        version: FuseVersion.V1,
        [FuseV1Options.GrantFileProtocolExtraPrivileges]: false
      })
    } else {
      const python = process.platform === 'win32' ? 'python' : 'python3'
      try {
        require('child_process').execFileSync(python, ['-m', 'castlabs_evs.vmp', 'sign-pkg', context.appOutDir], { stdio: 'inherit' })
      } catch (e) {
        if (process.env.EVS_ACCOUNT_NAME) throw e
        console.warn('not VMP-signed (no castLabs EVS account): Netflix won\'t play in this build')
      }
    }
  }

  const options = {
    files: [
      '**/*',
      '!**/{.DS_Store,.git,.hg,.svn,CVS,RCS,SCCS,.gitignore,.gitattributes}',
      '!**/{appveyor.yml,.travis.yml,circle.yml}',
      '!**/node_modules/*.d.ts',
      '!**/*.map',
      '!**/*.md',
      '!**/._*',
      '!**/icons/source',
      '!dist/app',
      // the bundler's cache between builds (scripts/browserifyCache.js), and the README's pictures
      '!dist/.browserify-cache.json',
      '!screenshots',
      // this folder's own: settings for its tools, and notes git ignores, which a build made here would carry
      '!{.claude,.npmrc,.nvmrc,.prettierignore,scratch.txt}',
      // this is copied during the build
      '!**/icons/icon.icns',
      // localization files are compiled and copied to dist
      '!localization/',
      '!scripts/',
      // These are bundled in.
      '!**/main',
      // parts of modules that aren"t needed
      '!**/node_modules/@types/',
      '!**/node_modules/pdfjs-dist/legacy',
      '!**/node_modules/pdfjs-dist/lib',
      // a build of its own, for decoding pictures outside a PDF: pages/pdfViewer uses build and web
      '!**/node_modules/pdfjs-dist/image_decoders',
      /*
      Of pdf.js, pages/pdfViewer loads build/pdf.min.mjs, build/pdf.worker.mjs, web/pdf_viewer.mjs and the character
      maps (cmaps, cMapUrl), and nothing else: not the other builds of them, not the sandbox (a PDF's own scripts,
      which the viewer doesn't run), not the standard fonts (only fetched when standardFontDataUrl is given, and it
      isn't: the system's are used), not the viewer's stylesheet and its pictures (viewer.css is its own) or type
      declarations
      */
      '!**/node_modules/pdfjs-dist/build/pdf.mjs',
      '!**/node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      '!**/node_modules/pdfjs-dist/build/pdf.sandbox*.mjs',
      '!**/node_modules/pdfjs-dist/standard_fonts',
      '!**/node_modules/pdfjs-dist/web/{images,pdf_viewer.css,*.d.mts}',
      '!**/node_modules/pdfjs-dist/webpack.mjs',
      // read from this folder as the Windows build makes its installer and exe (scripts/buildWindows.js), not by Mini
      '!icons/windows-installer.gif',
      '!icons/icon256.ico',
      // unused: a helper nothing loads, Readability's quick check (reader/ uses Readability.js), the filter list
      // updater (bun run updateFilters)
      '!ext/textColor',
      '!ext/readability-master/Readability-readerable.js',
      '!ext/filterLists/updateEasylist.js',
      // of qrcode-generator, main/miniQRCode.js loads dist/qrcode.js (its UTF-8 encoding is in it) alone
      '!**/node_modules/qrcode-generator/{experiment,web-test-runner.config.mjs}',
      '!**/node_modules/qrcode-generator/dist/{*.mjs,*.d.ts,qrcode_SJIS.js,qrcode_UTF8.js}',
      '!**/node_modules/*/{test,__tests__,tests,powered-test,example,examples}'
    ],
    linux: {
      target: [
        {
          target: 'dir',
          arch: ['x64', 'arm64']
        }
      ]
    },
    win: {
      target: 'dir',
      icon: 'icons/icon256.ico'
    },
    mac: {
      icon: 'icons/icon.icns',
      // not signed here: buildMac.js signs the finished app itself (ad hoc). Left to itself,
      // electron-builder signs every file with any certificate in the keychain, which takes minutes
      // and is then replaced anyway
      identity: null,
      target: 'dir',
      // the Mac app's build number: the commit count (scripts/buildNumber.js), beside the version
      ...(require('./buildNumber.js')() ? { bundleVersion: String(require('./buildNumber.js')()) } : {}),
      darkModeSupport: true,
      extendInfo: {
        NSHumanReadableCopyright: null,
        CFBundleDocumentTypes: [
          {
            CFBundleTypeName: 'HTML document',
            CFBundleTypeRole: 'Viewer',
            LSItemContentTypes: ['public.html']
          },
          {
            CFBundleTypeName: 'XHTML document',
            CFBundleTypeRole: 'Viewer',
            LSItemContentTypes: ['public.xhtml']
          }
        ],
        NSUserActivityTypes: ['NSUserActivityTypeBrowsingWeb'], // macOS handoff support
        // what macOS says when a site you've allowed asks for these (Settings > a site's menu > Site Permissions)
        NSCameraUsageDescription: 'A website you allow in Mini would like to use your camera.',
        NSMicrophoneUsageDescription: 'A website you allow in Mini would like to use your microphone.',
        NSLocationUsageDescription: 'A website you allow in Mini would like to know your location.',
        NSLocationWhenInUseUsageDescription: 'A website you allow in Mini would like to know your location.',
        LSFileQuarantineEnabled: true // so macOS Gatekeeper quarantines files downloaded with Mini
        // need to revisit if implementing autoupdate, see https://github.com/brave/browser-laptop/issues/13817
      }
    },
    directories: {
      output: 'dist/app',
      buildResources: 'resources'
    },
    protocols: [
      {
        name: 'HTTP link',
        schemes: ['http', 'https']
      },
      {
        name: 'File',
        schemes: ['file']
      }
    ],
    asar: false,
    // Chromium's languages all stay (no electronLanguages): without the system's own, pages are told English
    // castLabs' Electron (Widevine; package.json) comes from their releases, not Electron's
    electronDownload: { mirror: 'https://github.com/castlabs/electron-releases/releases/download/' },
    afterPack: afterPack,
    publish: null,
    /*
    Rebuilding native modules that use nan is currently broken for Electron 32+: https://github.com/nodejs/nan/issues/973
    This breaks PDFJS -> canvas, which causes packaging to fail.
    Luckily for us, we don't actually use this functionality in PDFJS, and this is the only native module in the build,
    so we can just disable rebuilding entirely. However, we may need to find a better solution in the future.
    */
    npmRebuild: false
  }

  const target = (function () {
    if (platform == 'win32') {
      return Platform.WINDOWS.createTarget(['dir'], extraOptions.arch)
    } else if (platform == 'linux') {
      return Platform.LINUX.createTarget(['dir'], extraOptions.arch)
    } else if (platform == 'mac') {
      return Platform.MAC.createTarget(['dir'], extraOptions.arch)
    }
  }())

  return builder.build({
    targets: target,
    config: options
  }).then(() => {
    return Promise.resolve(toPath(platform, extraOptions.arch))
  })
}
