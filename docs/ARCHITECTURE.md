# Architecture

Mini is an [Electron](https://www.electronjs.org/) app (castLabs' build, for Widevine) and follows Electron's [process model](https://www.electronjs.org/docs/latest/tutorial/process-model). Each window has one renderer for the browser's own UI, and every tab's page runs in a renderer of its own.

![Mini's processes in layers: the application's main process at the top; under it a window holding the browser UI, the overlays above the page, and the tabs' pages, each with its preload; beside the window, the places window, one for the whole app, which each window's UI reaches over a MessagePort.](architecture.svg)

- **Main process.** Opens windows, builds the app menu and the touch bar, and owns every page's view. It routes messages between the other processes, filters network requests for content blocking, handles downloads and permission requests, writes the settings file, and checks for updates. It has Node.js but shows no UI of its own, except through the overlay views below. Its code is in `main/`.
- **UI process.** One renderer per window, loading `index.html` at the root. It draws the tab bar, the address bar, tasks, the search bar's suggestions, the download bar and the rest of the browser around the page. It has full Node.js access, so it must never show untrusted content. Its code is in `js/`.
- **Tab processes.** Each tab is a sandboxed `WebContentsView` without Node.js. A preload script (`dist/preload.js`, built from `js/preload/`) runs on each page load. It extracts the page's text for history search, checks whether reader view fits the page, fills passwords and passkeys, runs userscripts and translation, and connects Mini's own pages to the UI.
- **Places window.** A hidden window (`js/places/placesService.html`) that the main process starts. It keeps the history and bookmarks database (IndexedDB through Dexie) and answers searches and tag suggestions. Each UI process talks to it over a `MessagePort` (`js/places/places.js`).
- **Overlay views.** Mini's dialogs, tooltips, toasts, find bar, link status, Split View's controls and the swipe disc are each one of Mini's own pages (`pages/`), drawn in a see-through view laid over the window. That way they can sit above the page. `main/miniDialog.js` creates them.

All processes communicate over [IPC](https://www.electronjs.org/docs/latest/tutorial/ipc). The UI and the pages never talk directly; the main process passes messages between them. For example, an address typed in the UI goes through the main process to the tab, and the page's title comes back the same way.

## Process entry points

- **Main:** `main.build.js`, made by joining the files listed in `scripts/buildMain.js`, in order, into one script. They share one scope, so any of them can use another's top-level names (`app`, `settings`, `windows`…) without `require`. `main/main.js` starts the app.
- **Preload:** `dist/preload.js`, joined the same way from the list in `scripts/buildPreload.js`.
- **UI:** `index.html` loads `dist/bundle.js`, a browserify bundle of `js/default.js` and everything it requires (`scripts/buildBrowser.js`). Modules are required by path from `js/` (`require('navbar/tabBar.js')`). A few objects are globals, set up in `js/default.js`: `tasks`, `tabs`, `ipc`, `l`, `platformType`, `globalArgs`.
- **Styles:** `css/*.css` is joined into `dist/bundle.css` (`scripts/buildBrowserStyles.js`).
- **Mini's own pages:** `pages/<name>/index.html`, served at `mini://<name>` (for example `mini://settings`). The short form becomes `mini://app/pages/<name>/index.html` (`js/util/urlParser.js`), and `main/miniInternalProtocol.js` serves it. Old `min://` addresses still open.

`bun run build` (`scripts/build.js`) builds all of these, plus localization and What's New. It rebuilds only what changed.

## Useful modules

### Tabs and tasks (UI)

`js/tabState/tab.js` and `js/tabState/task.js` hold the session's state. A task is a group of tabs; `tasks` is the list, and `tabs` is the selected task's tabs. Both send events (`tab-updated`, `tab-selected`, `task-updated`…) that the rest of the UI listens to. `js/sessionRestore.js` saves them to `sessionRestore.json` and restores them at launch.

### Browser UI (UI)

`js/browserUI.js` handles the common actions: adding, closing and switching tabs and tasks, and opening a page in a new tab. It calls into `webviews`, `tabBar` and the tab state. Start here when you want to know what happens on a click.

### Webviews (UI ↔ main)

`js/webviews.js` in the UI and `main/viewManager.js` in the main process manage the pages' views, one `WebContentsView` per tab.

- `webviews.callAsync(tabId, method, args, callback)` calls a method on a page's `webContents`.
- `webviews.bindEvent(event, fn)` listens to its events.
- `webviews.bindIPC(name, fn)` hears messages from its preload.

Views are drawn above the UI. When the UI needs to cover the page (the address field's suggestions, a dialog), it calls `webviews.requestBackdrop(reason)`: the page stays live but blurred, and the UI is raised over it. `webviews.releaseBackdrop(reason)` brings the page back. `webviews.partitionForTab` decides where a tab's cookies live: shared, a signed-out task's own, or a private tab's in-memory store.

### Settings (main, UI, pages)

`settings.get(name)`, `settings.set(name, value)` and `settings.listen(name, fn)`. Prefer `listen`: it runs right away and again on every change, so the change takes effect without a restart. Only the main process writes `settings.json` (`js/util/settings/settingsMain.js`); the UI (`settings.js`) and Mini's pages (`settingsContent.js`) send their changes to it over IPC.

### Localization (main, UI, pages)

Strings are in `localization/languages/<language>.json`. A string missing from a language falls back to `en-US`. Code calls `l('stringName')`. In HTML, `data-string` sets an element's text, `data-label` its title and accessible name, and `data-value` its value. These are applied once, when the page loads. A string holding HTML is written `{ "unsafeHTML": "…" }` and needs `data-allowHTML` on its element. The build joins the languages into `dist/localization.build.js`, which every page loads.

### Search bar (UI)

`js/searchbar/` shows the suggestions under the address field. Each source of suggestions is a plugin (`placesPlugin.js`, `searchSuggestionsPlugin.js`, `openTabsPlugin.js`, bangs…) registered with `searchbarPlugins.js`.

### Places (UI ↔ places window)

`js/places/places.js` sends to the places window: the pages to remember (with the text the preload extracted), bookmarks, and searches. `placesService.js` keeps the database there, with `fullTextSearch.js` and `tagIndex.js`.

### Keyboard shortcuts (UI, main)

`js/util/keyMap.js` lists each action's default keys; a user's changes (Settings › Keyboard) override them. `js/defaultKeybindings.js` attaches the actions. `main/menu.js` shows the same keys in the app menu.

## Multi-window architecture

Each window has its own UI process. A task belongs to one window at a time, through its `selectedInWindow`. The pages' views live in the main process, not in a window, so a tab moved to another window keeps its page and doesn't reload. `js/tabState/windowSync.js` sends each change to tabs and tasks to the other windows, so `tasks` is the same in all of them, after a short delay.

## Building and packaging

- `bun run start` builds, watches for changes (`scripts/watch.js`), and runs Mini in development mode, with its own profile (`Mini-development`).
- `bun run buildMacArm`, `buildMacIntel`, `buildWindows`, `buildDebian`, `buildRedhat` and `buildAppImage` package with electron-builder (`scripts/createPackage.js`).
- The packaged app's scripts have comments and whitespace removed (`scripts/stripPackage.js`), and Mac builds are signed and notarized (`scripts/signMac.js`).
- `bun run release` makes a release from `CHANGELOG.md`. Pushing its tag builds and publishes it (`.github/workflows/release.yml`), and installed copies update from GitHub Releases (`main/miniUpdater.js`).

## Folders

| Folder | What's in it |
|---|---|
| `main/` | Main process |
| `js/` | Browser UI; `js/preload/` the pages' preload; `js/util/` shared helpers |
| `css/` | Browser UI styles |
| `pages/` | Mini's own pages (`mini://…`) and the overlay views' pages |
| `reader/` | Reader view |
| `localization/` | Strings, one file per language |
| `ext/` | Bundled third-party code and data: filter lists, Readability, the icon font, public suffixes… |
| `scripts/` | Build, package and release scripts |
| `resources/`, `icons/` | Packaging files and app icons |
| `dist/` | Build output (not in git) |
