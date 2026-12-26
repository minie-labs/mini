# Changelog

What changes in Mini from one version to the next, newest first.

**Unreleased** gathers what is done since the last version, as it lands: every fix and every addition
gets its line when it's merged. When a version ships, the section takes its number and date.

Mini is built on [Min](https://github.com/minbrowser/min); much of its design and behaviour follows
Search's. What Mini had at its first version is listed by area under **Mini 1.0** below.

## Unreleased

### Added

- Extensions get the rest of Chrome's APIs: side panel, tab groups, debugger, bookmarks, history, downloads, webRequest, omnibox, user scripts, text-to-speech, proxy and more.

### Fixed

- Claude in Chrome works: its toolbar button opens its side panel, and it can read and drive your tabs.
- Native messaging no longer breaks on long or non-English messages.
- A tab an extension opens is always a new tab, and two opening at once both open.
- Sites can ask to send notifications: they no longer think Mini blocks them before you've been asked.

## Mini 0.1.0-rc.18 (26 December 2026)

### Highlights

- `carbon:trash-can` **Site Data**: See what each site keeps on your Mac and delete it, in Settings › Privacy or the site menu.
- `carbon:manage-protection` **Site Permissions**: Every site's camera, microphone and location choices in one place, to forget one or all.
- `carbon:play` **A speaker on small tabs**: Tabs shrunk to their icon show which one plays sound; click to mute it.

### Added

- Settings › Privacy › Site Data: the 5 sites used most recently with their size and cookies, Show all to unfold the rest, a filter, and each site's or address's data to delete.
- The site menu's Site Data: what the site keeps, each of its addresses' to delete.
- Settings › Privacy: each site's permission choices, to forget one by one or all at once; Sign out of everything, and Clear the cache.
- A small speaker on a tab shown as its icon alone (many tabs across the top, or icons only) while its page plays sound; a click mutes it.

### Fixed

- Focus rings show only while you move with Tab, as in Search: none on what you click or what a page focuses, in Mini and on pages.
- Picking a saved login fills the username and password in one go; the list no longer opens again under the password.
- Phantom and Solflare work: Mini now has what their background scripts reach for as they start (Chrome's sign-in redirect, and the full set of APIs under `browser`); a tab an extension's pop-up opens (Solflare's onboarding) now opens.

## Mini 0.1.0-rc.17 (24 December 2026)

### Highlights

- `carbon:new-tab` **Share a Tab**: Share one tab of your task in a call, or the whole screen or a window through macOS's own picker, which asks every time.
- `carbon:view` **A sharing bar**: While a site shares your screen, a bar says so, with Stop, and you can drag it anywhere.
- `carbon:open-panel-top` **Meet floats**: Google Meet's picture-in-picture puts the call in a small window above every other.

### Added

- Pause a download, from the downloads popover or the Downloads page; point at it paused to resume.
- Keep downloads in the cache, in Settings › General › Downloads; off, as it is unless turned on, a finished download isn't kept a second time in Mini's cache.
- Share a Tab: hover Share Screen in a call's sharing toast to share one tab of the task you're in.
- While a site shares your screen, a bar says so, with Stop; drag it anywhere on the screen.
- Google Meet's picture-in-picture: the call in a small window that floats over every other.

### Changed
- Share Screen opens macOS's Share Entire Screen picker, and Share a Window its window picker, as in Search; both ask every time.
- The Touch Bar has Reload, after Back and Forward.
- Settings › General › Downloads: Save to picks the folder downloads go to; turn off Ask where to save each file and they go straight there.
- Tabs can sleep after 12 or 24 hours, and 12 hours is now the default; 15 minutes is gone (30 minutes is the shortest).

### Fixed
- Closing a tab no longer closes the tabs it opened.
- A link opened from another app, like Slack's sign-in, brings Mini to the front.
- Copy Address on a download, and Copy Link on the History page, copy again; a download's link is the one you clicked, not where it was redirected to (often a link that expires in minutes).

## Mini 0.1.0-rc.16 (18 December 2026)

### Highlights

- `carbon:image` **A shorter picture menu**: Right-click a picture for Brave's list, with Copy Text from Image and Create QR Code for This Image.
- `carbon:view-off` **Block Element**: Hide anything on a page from its menu, and it stays hidden on that site.
- `carbon:checkmark-outline` **Codeberg loads**: Sites that check the platform, like Codeberg, no longer take Mini for a scraper.

### Added
- A picture's menu is Brave's, shorter: Copy Image Address, Copy Text from Image (on a Mac) and Create QR Code for This Image are new; View Image stays on a page, not on the picture's own tab.
- Block Element, in the page's menu: hides what you pressed on, and keeps it hidden on that site through your custom filters.

### Fixed
- Codeberg no longer takes Mini for an AI scraper: a page Mini loads itself sends the platform, as Chrome does.

## Mini 0.1.0-rc.15 (16 December 2026)

### Highlights

- `carbon:security` **Certificate warnings**: A site whose certificate doesn't check out, or has been revoked, shows "Your connection is not private" instead of loading.
- `carbon:warning-alt` **No more error dialogs**: A page that closes itself takes its tab with it, and nothing stops Mini with "A JavaScript error occurred".
- `carbon:arrows-horizontal` **A steadier swipe**: Back and forward go where your fingers let go, and the ring closes exactly when they will.

### New Settings

- `carbon:unlocked` localAddressesSecure **Treat local addresses as secure**: On: localhost, 127.0.0.1 and ::1 over http:// show no not-secure mark.

### Also New

- The star removes a bookmark when it's filled, and its tags with it.
- Tabs on top leave room after "+" to move the window.
- At night turns dark from 20:00.

### Added
- A certificate that doesn't check out shows "Your connection is not private", with View Certificate and Proceed under Advanced.
- Settings › Privacy › Advanced › Treat local addresses as secure.

### Changed
- The star (⌘D) removes the bookmark when it's filled.
- Removing a bookmark takes its tags off too.
- Error pages take Mini's look.
- Mini's own pages show no secure or not-secure mark.
- The "Update available" pill gets a × on hover.
- Tabs on top leave a stretch after "+" to move the window by, however many are open.
- Appearance › At night turns dark from 20:00, not 22:00.
- Settings › Tabs › Tasks has When Mini starts, moved from General, in place of "In new windows", which did nothing.

### Fixed
- A tab can be dragged by its not-secure or private mark.
- The DNS error page shows its explanation.
- The tabs-not-restored page says where the backup is.
- A page or sign-in pop-up that closes itself takes its tab with it, instead of leaving a blank tab.
- "A JavaScript error occurred in the main process" no longer appears: such errors go to errors.log and Mini carries on.
- A revoked certificate is caught, as macOS sees it: revoked.badssl.com no longer loads.
- Settings › What's New › Every version's notes opens the notes, not a blank tab.
- A swipe back or forward is judged where the fingers lifted, not after the glide; the ring closes exactly when letting go will go.

## Mini 0.1.0-rc.14 (15 December 2026)

### Highlights

- `carbon:restart` **Reopen Closed Tab**: File › Reopen Closed Tab (⇧⌘T) brings back the tab you last closed.
- `carbon:export` **Export your browsing**: Export your tasks, bookmarks and history from the File menu, or from the History and Bookmarks pages.
- `carbon:new-tab` **Tabs between windows**: Drag a tab out to give it a window of its own, or onto another window to move it there.

### Also New

- File › Open Address…, Open File…, Share…, Save Page As…, Export as PDF… and Print….
- Move Tab to New Window (⌃⌘N).
- What's New is narrower, as Search's.

### Added
- File › Reopen Closed Tab (⇧⌘T), greyed out when there's nothing to reopen.
- File › Open Address…, Open File…, Share…, Save Page As…, Export as PDF… and Print….
- File › Export Tasks…, Export Bookmarks… and Export History…, in Search's formats.
- Export… on the History and Bookmarks pages.
- Move Tab to New Window (⌃⌘N), and tabs dragged out of a window or onto another one.
- The New Tab button's tooltip shows its shortcut (⌘T).

### Changed
- What's New is narrower, as Search's.
- History and What's New load as you scroll.

### Fixed
- History lists only pages you've visited, and scrolls to the end.
- View › Full Screen appears once.

## Mini 0.1.0-rc.13 (15 December 2026)

### Highlights

- `carbon:play` **Picture in Picture works**: Right-click a video, YouTube's previews too, and choose Picture in Picture to float it over your other windows.
- `carbon:new-tab` **⌘-click opens behind**: A link you ⌘-click or middle-click opens behind the tab you're on, next to it, and Gmail's links no longer warn about a pop-up blocker.
- `carbon:restart` **Sites remember you between runs**: What a site keeps for the visit stays when Mini reopens your tabs, so YouTube's larger player stays larger.
- `carbon:password` **Long login lists scroll**: The saved logins under a field fit in the window and scroll, with Manage Passwords… kept at the foot.

### New Settings

- `carbon:new-tab` newTabsAtEnd **New tabs at the end**: A new tab goes at the end of the line, not next to the current tab. A link you ⌘-click still opens next to the current tab.

### Also New

- Saved passwords are listed A to Z by site, with addresses by number, like 127.0.0.1, at the bottom.
- On a video inside a link, Open in New Tab comes first, then Picture in Picture.
- The pointer no longer goes missing over a video after its right-click menu closes.

### Added
- Settings › Tabs › Advanced › New tabs: next to the current tab (as before) or at the end of the line. A link you ⌘-click (or middle-click) always opens next to the current tab, and a duplicated tab or the other side of a split stays beside its own.

### Changed
- Saved passwords (Settings › Passwords › Saved Passwords) are listed A to Z by site, then account; sites reached by their number (127.0.0.1, a router's) and localhost at the bottom. Passkeys, after them, the same.
- A video's menu on a link (YouTube's previews) has Open in New Tab at its top, and Picture in Picture under the link's items.

### Fixed
- A link ⌘-clicked or middle-clicked opens behind the tab you're on, as asked: every tab a page opened came to the front.
- A link a site opens itself in a new tab (Gmail's, in a mail) gives the site its window, as Chrome does: Gmail said a pop-up blocker was in the way.
- The pointer no longer goes missing over a video after its right-click menu closes (YouTube's previews hide it when it's still, and the page didn't hear it move again): the page is told where it is.
- A long list of saved logins under a field scrolls, and fits in the window (above the field when there's more room there), with Manage Passwords… kept at its foot; it ran off the bottom of the page.
- Picture in Picture, from a video's menu, works: on a site's player and on YouTube's previews alike, and on a video in a frame inside the page. Choosing it again brings the video back.
- Sites keep what they save for the visit (session cookies) from one run of Mini to the next, as Chrome does when it reopens your tabs: YouTube's larger player stays larger. Not when Mini starts with a new task and leaves the old tabs (Settings › Startup).

## Mini 0.1.0-rc.12 (14 December 2026)

### Highlights

- `carbon:notebook` **Look Up**: Select a word, right-click, and Look Up shows macOS's dictionary for it, right over the page.
- `carbon:play` **Move a tab without a reload**: Move to New Window or New Task takes the page as it is, so a video keeps playing.
- `carbon:password` **A clearer list of saved logins**: This page's logins come first, then the rest of the site's under their own line, with Manage Passwords… at the foot.
- `carbon:view-off` **Name a private task first**: New Private Task asks for a name, as New Task does, then opens it.
- `carbon:trash-can` **Delete all passwords or passkeys**: In Settings › Passwords › Advanced, after a yes and Touch ID.

### New Settings

- `carbon:arrow-left` navButtonsLeft **Back, forward and reload on the left**: With the tabs across the top, the three buttons at the bar's left end, before the task icon.

### Also New

- A page without a title of its own shows its address in its tab, not the last page's name.
- The "…" at the end of the address field is three solid dots, as heavy as the icons beside it.
- The page as a card sits under Line under the tab bar in Settings › Appearance.
- The list of saved logins says where they're kept: your keychain, 1Password or Bitwarden.

### Added

- Settings › Tabs › Advanced › Back, forward and reload on the left: with the tabs across the top, those three at
  the bar's left end, after the window's buttons and before the task icon (and the address, when it's always
  shown), rather than at its right end. Off unless turned on.
- Look Up on the page's right-click menu (macOS): with text selected, the first item opens the system's dictionary panel for it, as in Safari. Tiny Window's menu has it too.
- Settings › Passwords › Advanced: Delete all saved passwords (with a box to take the passkeys too) and Delete all passkeys. Each asks in Mini's dialog, then Touch ID; a store that can't be read is set aside as `.unreadable`, not deleted.

### Changed

- New Private Task asks for the task's name first, in the tabs' place, as New Task does: with the private icon,
  and no Signed in / Signed out (a private task's cookies and sign-ins are its own, kept only while it's open).
  It used to be made at once, unnamed. The same in a private window, where every new task is private.
- The "…" at the end of the address field, beside History and Bookmarks, is three solid dots, as heavy as the
  icons beside it, rather than outlined rings that looked faint next to them.
- The saved-login list under a sign-in field: this page's logins first, then, under a quiet "Other accounts on spacefix.io" line, the ones saved on other parts of the site. At its foot, Manage Passwords… (Mini's list of them) and where they're kept ("From your keychain", or the password manager's name).

### Fixed

- A page without a title of its own no longer keeps the last page's name in its tab and the window (Settings,
  say, after going from Settings to such a page): its address shows instead.
- A tab moved to a new window, or to a new task, takes its page with it as it is, a video playing on, rather than
  loading it again there. (Not between an ordinary task and a private or signed-out one, which keep their
  cookies apart: there it loads again.)

## Mini 0.1.0-rc.11 (14 December 2026)

### Highlights

- `carbon:password` **Passkeys**: Sign up and sign in with a passkey. Mini keeps it on this Mac and asks for Touch ID, where sites used to wait with nothing on screen.
- `carbon:user-identification` **Passwords that fill and save**: Your saved logins show up on Google's sign-in and on two-step sign-ins, and Mini offers to save passwords on sites that sign in by script.
- `mini:qr` **Create QR Code**: Any page's or link's address as a QR code your phone's camera opens. Edit the address, then copy the picture or save it as a PNG.
- `carbon:security` **Opens without a warning**: Mini for Mac is signed with a Developer ID and notarized by Apple, so a download opens straight away.
- `mini:puzzle` **A tidy extensions bar**: Up to 2 pinned extensions across the top and 3 down the side; the rest wait first in the puzzle-piece menu, still pinned.
- `carbon:cursor-1` **Move the window from anywhere**: Drag the column's empty space, or the window's top edge while the tabs are folded away.

### New Settings

- `mini:puzzle` extensionsPinCap **Keep the bar to a few pinned extensions**: Off, every pinned extension stays in the bar, in a strip that shows four and scrolls.
- `carbon:download` showDownloadsButton **Downloads button, always**: The downloads button stays in the bar, even with nothing downloaded.
- `carbon:open-panel-left` columnPageColor **Column in the page's colour**: The tabs down the side on the same colour as an empty page, and the frame round a card too.

### Also New

- Passkeys are listed in Saved Passwords, where you can delete them, and in a sign-in field's list of saved logins.
- A saved login is offered on both steps of a sign-in that asks for the email first, with that account first.
- The bookmarks button is filled while the page you're on is bookmarked.
- In dark mode an empty new tab is the tab bar's own grey, and the address field a step lighter.
- The Update available pill across the top is smaller, and brightens under the pointer.
- A click on the column's empty space closes the extensions, downloads and bookmarks popovers.
- QR codes stay black on white in dark mode, and download named after their site.
- Deleting a bookmark from the address field's star removes it.

### Added

- Settings › Appearance › Advanced › Column in the page's colour: the tabs down the side on the same colour as an empty page
  (white, or the dark grey of dark mode) rather than the window's darker frame. With the page as a card, the
  frame round the card takes it too, the card kept apart by its edge. Off unless turned on.
- Settings › Appearance › Buttons in the bar › Downloads keeps the downloads button in the bar all the time, its
  popover saying "No downloads" when there are none. Off unless ticked: as before, the button shows only while
  there are downloads.
- Passkeys, kept by Mini: a site that offers one asks first, in a Mini dialog naming the site and the account, then
  Touch ID (or the Mac's password). Signing in asks Touch ID, after a choice of account when there are several.
  A sign-in field that offers passkeys lists Mini's with the saved passwords. They're kept on this Mac, encrypted
  as the passwords are, and listed in Saved Passwords, where they can be deleted. They don't sync to other
  devices.
- Create QR Code: a page's address as a QR code your phone's camera opens, in a card under the tab. It's in a tab's
  menu and the site's menu (Create QR Code…), and in the page's own menu: Create QR Code for This Page, or, on a
  link, Create QR Code for This Link. Only for web addresses: a phone can't open Mini's own pages or a file on this
  computer.
- A QR code is drawn in round dots with rounded corner squares and the fox in the middle, black on white in light
  mode and dark. It's made at the highest error correction, so the fox over its middle doesn't stop a camera
  reading it.
- The address under a QR code can be edited, and the code follows as you type. Addresses in any language are
  encoded as a phone expects (UTF-8); one too long for a QR code (over about 1,270 characters) says so.
- A QR code's Copy puts its picture on the clipboard; Download saves it as a PNG (qrcode_github.com.png), in
  Downloads unless another folder is chosen. Esc, the × or a click outside the card closes it.

### Changed

- Mini for Mac is signed with a Developer ID and notarized by Apple, the app and its disk image, so a download
  opens without macOS's warning about an unidentified developer.
- The line between the tab column and the page, and between Settings' list and its pages, is half as thick (0.5pt).
- In dark mode an empty new tab is the tab bar's own grey, the two one surface: the veil that fades a page back
  behind the address field darkened the empty tab to near black. It's still there over a page and a dialog.
- In dark mode the address field is a step lighter than the bar and the page behind it (#262626), so it stands
  up from them.
- The bar shows at most 2 pinned extensions beside tabs across the top, and 3 at the foot of the tabs down the
  side, where more pushed the bookmarks and settings buttons out of the column. The rest are first in the
  puzzle-piece menu, still pinned. Any number can be pinned. Settings › Extensions › Keep the bar to a few
  pinned extensions, off: every pinned extension is in the bar, in a strip of its own that shows four at a time
  and scrolls sideways (a trackpad, or the mouse wheel) for the rest, the bar's other buttons staying where
  they are.
- The bookmarks button is filled while the page you're on is bookmarked, as the popover's Remove This Page shows
  it: following the tab you're on, where it goes, and bookmarks added or removed anywhere.
- With the tabs across the top, the "Update available" pill is Search's: 20pt tall, its words at 11pt medium,
  in grey that turns white (black in light mode) under the pointer. It was 28pt, and its words never took
  their own size (the bar's 13px won over them).

### Fixed

- A click on the tab column's empty space puts away the extensions, downloads and bookmarks popovers again. Since
  that space moves the window, the click went to the window and the popover stayed open; while one is open, the
  column doesn't move the window.
- Deleting a bookmark from the editor under the address field's star removes it. The star emptied, but the page
  stayed bookmarked.
- With the tabs folded away, the window can be moved again: a thin, invisible strip along its top edge drags
  it (and a double-click zooms it), as a title bar would. It's there only while the tabs are away.
- The tab column's empty space, below the tabs and between the buttons at its foot, moves the window too,
  in place and while it peeks out over the page; before, only its top row did.
- Saved logins are offered on Google's sign-in, and on every other site that requires Trusted Types: the list
  under the field was refused there and never appeared.
- Saved logins are offered on two-step sign-ins (the email on one page, the password on the next): on the
  email step, and on the password step with that email's login first.
- Mini offers to save a password on sign-ins sent by script, without a form (a "Continue" that isn't a real
  button, a page that signs in without moving), and on two-step ones, under the email from the step before. A
  password refused (its field emptied, the form still there) isn't offered.
- Saved logins are found from the visible fields marked as username and password, not hidden decoys, as soon as
  the page is parsed rather than once all of it has loaded, and on a new profile before any login is filled by hand.

## Mini 0.1.0-rc.10 (12 December 2026)

### Highlights

- `carbon:document` **PDFs from your computer**: Open one from Finder or a file:// address and it's in Mini's PDF viewer, where it used to make Mini quit.
- `carbon:security` **Private windows stay private**: Every new task in a private window is private, and New Task is greyed out there.
- `carbon:information` **Easier to read dialogs**: Wider, with what they say a little softer than their heading, in two or three lines.

### New Settings

- `carbon:image` privateFavicons **Show site icons in private tabs**: The site's icon instead of its letter, fetched through the private tab and kept only in memory.

### Also New

- Chinese, Japanese and Korean text shows in PDFs whose fonts don't come with it.
- A PDF from this computer is named in its tab as its file is.
- Closing a private task says its cookies and sign-ins are erased, not that your history stays.
- A new empty tab or window always has the cursor in the address field.
- In dark mode, Esc in a new private tab no longer turns the page grey.

### Added

- Settings > Privacy > Show site icons in private tabs. Off, as before, a private tab shows the site's letter. On,
  its icon is fetched through the private tab itself and kept only in memory, never with your ordinary sign-ins.

### Changed

- Mini's dialogs, and a site's alerts and questions, set what they say a little softer than their heading, in light
  mode and dark, and the dialogs are wider, so what they say takes two lines, or three, instead of four or five.
- In a private window every new task is private. New Task is greyed out there, in the File menu and the task menu;
  ⌘N, and moving a tab to a new task, make a private one.

### Fixed

- Opening a PDF from this computer (from Finder, or a file:// address) no longer makes Mini quit. It opens in Mini's
  PDF viewer, which couldn't read files on this computer before. Only PDFs Mini itself opened are handed to the
  viewer; a site can't ask for one.
- Chinese, Japanese and Korean text shows in PDFs whose fonts don't come with it, where it was missing.
- A PDF from this computer is named in its tab as its file is ("Report 2026.pdf", not "Report%202026.pdf").
- A private window opened first (on the Mac, every window closed and New Private Window chosen) no longer shows
  your ordinary tasks. Your session is still kept, and comes back in the next ordinary window.
- Closing a private task no longer says your history stays, since a private task never kept any. It says its
  cookies and sign-ins are erased and your downloads and bookmarks stay. A private task holding only an empty tab
  closes without asking, as an empty task does.
- In dark mode, pressing Esc in a new private tab no longer turns the page grey. The page a private tab opens on
  was always white, and showed through as grey once the address field stepped back.
- A new empty tab or window always has the cursor in the address field. In a new private window or tab, Mini's new
  tab page took the keyboard as it loaded, so the field was open but what you typed went nowhere.

## Mini 0.1.0-rc.9 (12 December 2026)

### Highlights

- `carbon:view-off` **Private windows and tasks**: New Private Window (⌥⇧⌘N) and New Private Task: no history, and their sign-ins erased when they close.
- `carbon:application` **Open in Tiny Window**: A page alone in a window of its own, from a tab's menu, and back to its tab with ⌘O.
- `carbon:download` **Downloads say so**: At the foot of the page: downloading, then saved with Show in Finder, or failed.

### Also New

- Mini has a new icon: a fox's head, light and dark.
- The Mac disk image is about a quarter smaller to download.
- Showing or exporting saved passwords asks for Touch ID or the Mac's password every time.
- Tabs take less memory.
- An image shown on its own has a close button, and Esc goes back.
- JPEG 2000 pictures in scanned PDFs are drawn, where they were blank.

### Added

- A download says so at the foot of the page, as Search's does: "Downloading report.pdf", then "Saved report.pdf"
  with Show in Finder (click it to see the file), or "Download failed". It comes into focus and leaves on its own.
- New Private Window (File menu, the Dock's menu, ⌥⇧⌘N): a window on a private task of its own, whose tabs are all
  private and share one sign-in, kept only in memory. No history, nothing of it saved, and its cookies and sign-ins
  are erased when it closes.
- New Private Task (File menu, the task menu): a private task in the window you're in. A private task has its own
  icon, a hat and glasses, on an inverted tile, so it's told apart at a glance.
- In a private tab or task your history isn't shown: not in the address field (bookmarks still are), not with
  !history, and the History page doesn't open. Nor are other tasks' open tabs offered there.
- Mini's own pages (Settings, History, Bookmarks, Downloads, What's New, a new tab) are never put to sleep, and their
  tab menu's Put to Sleep is off. (The first version of this still let them sleep.)
- Open in Tiny Window, in a tab's menu, as Search's Open in Small Window: the page alone in a window of Mini's
  default size, a thin bar with the site and Open in Mini (⌘O), which puts it back in its tab, where it was. It moves live both ways, nothing
  loaded again. Closing the window closes the tab (Reopen Closed Tab brings it back); quitting puts it back in
  its row.

### Changed

- Mini has a new icon, light and dark: a fox's head, in place of the horned mark, in the Dock, the
  installers and About.
- The Mac disk image is about a quarter smaller to download (LZMA), and every package leaves out files Mini
  never used: the bundler's cache, the README's pictures and a second copy of PDF.js's image decoders.
- Saved Passwords: on a Mac, showing a password asks for Touch ID or the Mac's password every time, also one
  hidden and shown again, and so does exporting them. A yes used to last a minute, and a Mac with no
  fingerprint set up wasn't asked at all.
- Tabs take less memory: the rules that hide ads' empty boxes are grouped, the same ones as before. A page's
  text, for history search, is read once the page is idle rather than while it's drawing.
- A new window's task has the house icon, rather than the briefcase.
- Tasks keep to themselves: Settings, Bookmarks, History, Downloads or What's New asked for in a task opens there,
  not in another task that has it open, and an extension can't bring up another task's tab.
- An image shown on its own (View Image, Open Image in New Tab) has a round close button at its top right, and
  Escape: back to the page it came from, or the tab closes when there's nothing to go back to.

### Fixed

- A dialog with a long button (Reset and Restart) widens to show its words in full, rather than cutting them short.
- On an empty tab, a click outside the address field or Esc no longer makes the whole window blink: the field stays,
  muted, and comes back when it's clicked or typed in. In a private tab or task it no longer goes away for good.
- The glass tab down the side has one sharp edge, as Search's, not what looked like a double line.
- The address field and its suggestions have 14pt corners, as Search's. A private task's tile is a soft grey with a
  fine edge and its icon in full ink, the size of the buttons beside it; its task menu's Icon is greyed out.
- Show in Finder for a download (the downloads list's magnifier and menu, the Downloads page, the download toast)
  always does something: a file moved or deleted since opens its folder, or the Downloads folder, rather than
  nothing at all.
- Folded tabs down the side come out after the pointer rests at the edge for a quarter of a second, as across the
  top, and not for a pointer only passing over it.
- JPEG 2000 pictures in PDFs, which some scanned documents are made of, are drawn: they were left blank.
- A private window holds its private task alone: it also had an ordinary empty task, where you could browse
  without being private.
- A download from a Tiny Window says so in that window, not on Mini's main window behind it.
- A page closed or gone elsewhere while Mini was still at work on it no longer leaves a "Render frame was
  disposed" warning in the console.

## Mini 0.1.0-rc.8 (10 December 2026)

### Highlights

- `carbon:link` **Where a link goes**: Rest the pointer on a link and its address shows at the page's lower left.
- `mini:sparkle` **What's New in Settings**: What a version brings, its new settings to turn on, and every version's notes.
- `carbon:renew` **A card after updates**: The first time a new Mini opens, it says what changed, in a line or two.

### New Settings

- `carbon:star` showWhatsNewAfterUpdate **What's New after an update**: The card that says what changed, the first time a new Mini opens.
- `carbon:link` linkStatus **Show link addresses**: The card at the lower left with where a hovered link goes.

### Also New

- A link's address shows at the page's lower left while the pointer is on it.
- Settings › What's New shows the version's highlights and every version's notes.
- After an update, a card says what changed; it can be turned off.
- User scripts made for Tampermonkey or Violentmonkey can run before the page's own scripts.

### Added

- A link's address, as the pointer rests on it: a small card at the page's lower left (at the lower right
  while the pointer is there), in Split View over the page the pointer is on. It can be turned off in
  Settings › Browsing › Pages.
- Settings › What's New, laid out as Search's: the version's highlights, its new and changed settings with
  their switches, also new, and every version's notes.
- After an update, the first time the new Mini opens, a card says it's up to date and what changed, with See
  What Changed (Settings › What's New) and "Don't show this after updates" (also in Settings › About).
- User scripts: `@run-at document-start` runs before the page's own scripts when the header also has
  `@inject-into` or `@grant`, as scripts made for a script manager do (uBlock Origin's YouTube script, for
  one). Without either, scripts still run once the page is there, as Min's always did.
- User scripts: `@run-at document-idle` runs once the page has finished loading, `@exclude-match` is read as
  `@exclude`, and `@grant` gives `GM_info`, `GM_addStyle` and `unsafeWindow`.

### Changed

- In dark mode, the tab you're on across the top stands out as Search's does, a raised grey with a lighter
  edge, a little softer than Search's.
- Settings › Tabs: Put tabs to sleep, and after how long, are under Advanced.

### Fixed

- YouTube Shorts said "Video unavailable" when opened from YouTube or moved on to: their requests are now left
  as they are, and regular videos still ask for theirs without ads.
- The icons of Mini's own pages (Settings, History, Downloads...) in their tabs are drawn in the tab's own
  colour, as the title is: no longer a dim grey in dark mode, even on the tab you're on.

## Mini 0.1.0-rc.7 (10 December 2026)

### Added

- Command line: `mini --help` (or `-h`) prints the full usage, every argument and option with examples.
- YouTube's ad-free playback can be fixed without a new Mini: the values it depends on, which YouTube changes
  every so often, are read from minibrowser.app/config/youtube.json (checked within six hours of a change, and
  kept for the next start), and can turn the ad-free requests off altogether. Only data, each value checked; a
  file that's wrong or out of reach leaves Mini on what it had.
- The Mac disk image opens as a designed install window: Mini and Applications side by side with an arrow
  between them and "Drag Mini to Applications" beneath, no toolbar or sidebar, and Mini's icon on the disk.

### Fixed

- Command line: `mini <url>` and `mini -s words` take you to what they open: Mini comes to the front (shown if
  hidden, its window back from the Dock) on the new tab, rather than opening it behind the app you're in.
- Translate Page (right-click › Translate Page) translates again: it couldn't read the translation models
  from their server, or run the translator, so the page stayed as it was.
- YouTube plays again, without ads, where it refused videos ("Something went wrong. Please try again
  later.", 282054944) or stopped them ("Ad blockers are not allowed"). YouTube now puts its ads in the
  video's stream on its own servers and checks they were played, so taking them out of the player's answer
  gave Mini away. Each video is now asked for where YouTube serves it with no ads at all: the player's
  requests carry the parameters YouTube uses for playback without ads, the first page's video is loaded
  again that way before it plays, and so is a video refused all the same. Taking ads out stays behind it,
  for when YouTube sends them anyway.
- YouTube: the next video of a playlist plays without ads and isn't refused: it's asked for ad-free too
  (the player's request for it, and the answer YouTube sends ahead for it, which is now left for the player
  to ask for), the playlist's own parameters kept.
- YouTube no longer starts videos muted, nor keeps them muted: the ad-free answers said to start muted
  (they're the hover previews'), and that's now taken out of them; an ad that gets through is muted by the
  player and unmuted by it after, where muting the video itself had YouTube keep it muted as your setting.

## Mini 0.1.0-rc.6 (9 December 2026)

### Added

- Tabs put to sleep: a tab you haven't looked at in a while lets its page go, saving energy, memory and
  CPU, and comes back where it was when you choose it. Settings > Tabs > Put tabs to sleep (on by
  default), after 15 minutes, 30 minutes, an hour (the default) or 4 hours. Never the tab in front, the
  pages beside it in a Split View, a tab playing sound, or a private tab.
- Custom bangs (Settings > Browsing): your own ! commands, a phrase that opens an address with the words
  typed after it filled in (%s).
- Custom filters (Settings > Privacy > Content blocking): your own filters in customFilters.txt, made,
  opened and shown from Settings; saved changes apply at once, and its hiding rules hide parts of pages.
- The mini command on a Mac: Mini > Install "mini" Command… puts it in /usr/local/bin (macOS asks for a
  password where it needs to), so mini https://example.com, mini -s words and mini file.html work in
  Terminal. Chosen again, it offers to remove it; another program's mini is left alone.
- Command line: -s searches with your search engine; the command returns at once, leaving Mini running;
  a second launch hands its arguments to the running Mini, and relative files open from the folder it
  was run in.
- Saved passwords: Add password, by hand.
- Site Information: Connection is secure explains itself, with Show Certificate….
- Settings > Appearance > Line under the tab bar (off by default).
- Signed Mac builds (buildMacArmSigned, buildMacIntelSigned), so the keychain and privacy permissions
  hold from one build to the next.

### Changed

- Find in Page (⌘F) floats: a pill over the page's top right that drops in from the top and goes back up,
  so the page keeps its whole height. It says Not found when nothing matches (and shakes on Return), and
  ⌘G and ⇧⌘G step through the matches.
- The tab menu, as Search's: Move to Task, Open in Split View, Move to New Window, Duplicate, Site
  Information…, Copy Address, Share…, Reader View, Reload, Mute, Put to Sleep, and the Close items. It
  opens just below the pointer.
- The site menu is laid out as Search's site card.
- Tasks belong to the window that made them: each window lists, switches and moves tabs between only its
  own, and closing a window closes its tasks.
- Closing a task's only empty tab closes the task (or the window, if it was its only task).
- New Task… sits just above Rename Task in the task menu.
- Passwords are read only when needed: a page with a login form learns only which accounts you have for
  it, and a password is read once you choose, show, export or save one. Showing or exporting asks for
  Touch ID, and so does filling with Settings > Passwords > Ask for Touch ID before filling.
- The tab you're on across the top, and the strip under the tabs, as Search's: its grey, its corners and
  the strip's hairline.
- Folded tabs at the top come out after the pointer rests at the edge a moment, not as it passes over.
- Split View's controls: round highlights, fitting the capsule.
- View > Toggle Sidebar is now Toggle Tabs.
- The guide has moved to Mini's website: minibrowser.app/guide.

### Fixed

- Google Cloud console pages (an instance's details, among others) showed only their menu.
- Closing the last tab, the highlight no longer slides over from the tab that's closing.
- Folded tabs come out at the edge over a tab with no page (a download).
- The new task's Signed in / Signed out switch has its look back.

## Mini 0.1.0-rc.5 (8 December 2026)

### Added

- Settings > Browsing > PDF viewer: Mini's own viewer (the default), or the browser's built-in one, with
  its Print and other tools. PDFs on this computer (file://) open in Mini's viewer too, as web ones do;
  before, they showed the built-in one.
  Changing it switches the PDFs already open, at once.

### Changed

- The PDF viewer is redesigned to match Reader View: the page counter and the look sit in quiet pills at
  the top corners, solid, their contents coming forward when the pointer is near. The look is three dots
  (light, sepia, dark), with a toggle beside them to invert the page in dark, and Download beside that; the
  settings menu and the round Download button, whose icon didn't show, are gone. The page number is a soft
  field you can click and type in, and it shows from the start rather than only when pointed at. Colours
  are Mini's own greys, with a warm sepia.
- Settings > Browsing > PDF viewer controls: the pills beside a PDF are dimmed (the default), or hidden
  entirely until the pointer is near them (or Tab reaches them).

### Fixed

- Every page of Mini's own has its icon in the tab: Settings, Bookmarks and What's New (new), and the
  error pages, the PDF viewer, Reader View and the new tab page, beside History and Downloads, which had
  theirs. All are Hugeicons' Stroke Rounded drawings, as the rest of Mini's icons. Before, they showed
  their first letter.

## Mini 0.1.0-rc.4 (7 December 2026)

### Changed

- Mini's own pages (Settings, Bookmarks, History, Downloads, What's New) are kept to one tab each: however
  one is asked for again (its button or key, its address typed in, a link, a closed tab reopened), the open
  tab is gone to. Duplicate Tab is greyed out on them, and a second one saved from before isn't restored.

### Fixed

- The History and Downloads pages scroll: a long list ran off the bottom of the window with no way down
  to it. The foot (how many pages, Clear…) stays at the bottom as they scroll.
- `mini://settings#privacy` (any section) opens Settings at that section: typed, or from a link, the section
  was dropped and Settings opened where it was last left.

## Mini 0.1.0-rc.3 (7 December 2026)

### Changed

- A release made on GitHub's Releases page is built once: its tag's push, which GitHub sends with it, no
  longer builds every package a second time (and fails at the end); the release's own run builds it.

### Fixed

- Mini opens one window after an update, not two: on the first launch after it (Widevine downloading), a
  blank window opened beside Mini's. Mini's window is made first again, and Widevine comes in the background.

## Mini 0.1.0-rc.2 (7 December 2026)

### Added

- Netflix, Spotify and other DRM-protected video and music play: Mini is built on castLabs' Electron, which
  fetches Widevine at startup as Chrome does. Netflix also needs the Mac and Windows builds VMP-signed by
  castLabs' EVS, done when the EVS_ACCOUNT_NAME and EVS_PASSWD secrets are set.

### Changed

- A click on a tab's icon is a click on the tab (switches to it, or edits its address); the site's menu,
  with the tab's own items in it, is the right-click's alone. In the top bar with many tabs, icons only, a
  click went to the menu instead of the tab.
- Dialog buttons are wide enough for their labels: the card widens a little for a long one (Reset and
  Restart), and the buttons stay equal. Only in a window too narrow for that does a label get cut short,
  with the whole of it in a tooltip.
- A release can be made on GitHub's Releases page: a new tag (v0.1.0-rc.2) on main, published, and the
  release workflow makes the version's commit, moves the tag onto it, builds every package and attaches
  them. bun run release still works as before.

### Fixed

- The packages build with castLabs' Electron (the first builds of this version all failed). Off a Mac,
  installing failed: Electron's fuses were set as it installed, before castLabs' Electron had downloaded;
  they're set before a development run instead. And castLabs' EVS refused to VMP-sign the Mac builds with
  the file protocol's fuse flipped, so Mac and Windows builds keep castLabs' fuses (Linux, needing no
  signing, still flips it).
- A release still being built (published, its packages not yet attached) is passed over by the updater
  until its Mac zip is there, rather than shown as an error.

## Mini 0.1.0-rc.1 (7 December 2026)

History and Downloads as Search has them, Reset All Settings, and Bun.

### Added

- Settings > General > Reset All Settings: every preference back to how Mini comes, after asking, and Mini
  restarts. Bookmarks, history, passwords, extensions, the downloads list and site permissions stay.
- The guide's User scripts section: turning them on, a first script run with !run, one that runs by itself
  with `@match`, the header lines Mini reads, and what isn't there.

### Changed

- The History page, as Search's: a filled field to search everywhere you've been, each day a card of
  rows with the site's icon, the title over its address and the time, Remove in the time's place under the
  pointer, and at the foot how many pages and Clear…. Its tab shows a clock.
- The Downloads page, as Search's: Current downloads, each with its progress, Pause (or Resume) and Cancel,
  and Completed, each with its site and how long ago (31 sec ago, 19 min ago), a moved file faded with a
  badge on its icon; cards with smooth squircle corners, and Clear list at the foot, which leaves the files
  where they are. Its tab shows the downloads arrow. Downloads can now be paused.
- Downloads rows are Search's 42px; a finished one shows Show in Finder and Remove under the pointer.
- History, Bookmarks and Downloads pages at Search's type sizes: 13px rows, 12px beside them, a 20px title.
  A row's title (History's and Bookmarks') had come out at 16px.
- A ! command's result (from !bookmarks, !history…) and Mini's own pages typed as mini:// addresses open in a
  new tab, leaving the page you were on as it was; from an empty new tab, in that tab. An address or search
  still opens where you are, and a page already open (Settings, History…) is gone to rather than opened twice.
- !run with nothing to run says why: User scripts are off (Return opens Settings at Browsing) or No user
  scripts yet (Return opens the scripts folder).
- A dialog button whose label doesn't fit (Reset and Rest…) shows the whole of it in a tooltip.
- Bun in place of npm: bun install, bun run start and bun run build…, in the release workflow too
  (bun.lock pins the packages; the build scripts still run on Node 22).

### Fixed

- Settings' Extensions icon is drawn again; since the rename to Mini it had been a solid square.

## Mini 0.1.0-rc.0 (7 December 2026)

Bookmarks of their own, a quieter console, and the audit's fixes.

### Added

- A build number beside the version, as 0.1.0-rc.0 (3453): the count of commits it's built from, so it
  only goes up. In Settings › About, the About panel, feedback reports, and as the Mac app's own build
  number. The release workflow fetches the whole history for it.
- History and Downloads pages, each in a tab of its own, as the Bookmarks page is (mini://history,
  mini://downloads; one tab each). History: every page visited, by day (Today, Yesterday, then the date),
  newest first, with its site and time; a field finds by title or address; a click opens one (⌘-click
  behind), a right-click has Open in New Tab, Copy Link and Remove From History; Clear History… asks
  first. Downloads: every download kept across launches until cleared, by day, with its file's icon, how
  much has come or its size and site, a stop in its ring while it comes in and Show in Finder once done,
  Moved or deleted when the file is gone; Clear List at the foot. The View menu has Bookmarks, History
  (⇧⌘H, which opens the page now), Downloads (⌥⌘L, the popover) and All Downloads (⇧⌘J), and the
  downloads popover ends with Show All Downloads.
- Settings › Appearance › Advanced › Scroll the tabs across the top (on): off, the tabs narrow together
  to fit the row, and one too narrow for three letters of its title shows its icon alone, centred, as
  Search's do, its close a small disc on its corner; only when even the icons can't all fit does the row
  scroll.
- Settings › Appearance › Advanced › Buttons in the bar: back, forward, reload, bookmarks, extensions,
  the tasks' icons and settings, each a checkbox, as in Search. Their keys work either way, and a popover
  opened from the keyboard with its button hidden opens where the button would be.
- New shortcuts, listed (and changeable) in Settings › Keyboard & Mouse and in the View menu: ⌥⌘B opens
  the bookmarks popover, ⌥⌘X the extensions popover; ⇧⌘E (the task menu) is in the View menu too.
- Settings › Appearance › Advanced › Tab backgrounds (on): across the top, as Search's, each tab on a faint
  grey tile, the one you're on with a thin grey edge.
- Settings › Tabs › Advanced › Dim tabs that aren't loaded (on): a site whose page isn't loaded, not
  opened since Mini started or put to sleep, has its icon faded and grey, as Search's, until you go to it.
- Updates, as Search does them: Mini looks for a new release at every launch and every hour, fetches
  and checks it, and shows "Update ready" with Restart, a card at the foot of the sidebar (a pill at the
  end of the tabs across the top), its × hiding it until the next version. Restart puts the new Mini in
  place and opens it again, tabs and all; quitting puts it in for next time. Mini › Check for Updates…
  follows it. Settings › About: Install updates on its own (on; off, it says "Update available" and waits
  for Install) and Show when an update is ready. Only an update matching its release's SHA-256 and
  signature goes in. Releases are published from a version tag (npm run release -- 0.1.0-rc.0 --push): until the general
  release every version is a release candidate, 0.1.0-rc.N, published as a pre-release, and a Mini on a
  candidate takes the next one.
- Closing a window with more than one tab open (its red light, Close Window, ⌘⇧W) asks first: "Close
  all tabs?", how many are open, Cancel or Close All, and Don't ask me again. Settings > Tabs > Ask before
  closing a window turns it back on. Quitting doesn't ask. Mini's dialogs can now carry a checkbox like
  this one.
- A bookmarks button at the foot of the column (across the top, between extensions and settings), as
  Search has it: a popover of every bookmark with its site's icon, in a list that scrolls, its folders
  opening in place with how many they hold, then Add This Page (or Remove This Page) and Manage
  Bookmarks…. With the tabs folded away and brought out, they stay out while it's open.
- Settings › About as Search's: updates (waiting for the first release), Send Feedback, and What's New…,
  which opens What's New: every version's notes, newest first, from this changelog.
- A Bookmarks page, as Search's (Manage Bookmarks…, a right-click or double-click on the bookmarks button,
  or mini://bookmarks; one tab at most): the bookmarks in the order they were added, in folders that fold
  away and nest, a field that finds them, a right-click menu (open in a new tab, window, Split View or a
  private tab, rename, edit the address, copy the link, move to a folder, remove), dragging onto a folder,
  New Folder…, and Bring in… from Search, Chrome, Brave, Edge, Vivaldi, Arc, Opera or Safari on this Mac,
  or File… from a bookmarks file, its folders kept.

### Changed

- Air is now Mini: its name everywhere, its pages at mini:// (air:// is gone; min:// still opens), and
  github.com/minie-labs/mini. On its first launch Mini takes Air's data (settings, history, bookmarks, tabs,
  extensions, passwords) and the keychain key they're locked with, so nothing is lost and no one is
  signed out; macOS may ask once to let it read that key.
- The Windows installer's animation is Mini's own: its icon on Mini's light grey, "Installing Mini" and three
  dots pulsing in turn, in place of the generic blue one (scripts/makeInstallerAnimation.py makes it).
- Downloads, as Safari's: the bar along the bottom of the window is gone. A downloads button sits in the
  bar beside bookmarks while there are downloads, a down arrow in a circle whose edge fills clockwise in
  blue as they come in (an arc going round while a size isn't known), the arrow bouncing when one
  finishes. A click (or ⌥⌘L, also in the View menu) opens a popover: each download with its file's icon,
  its name, how much of how much has come and about how long is left, and a stop in its own ring; once
  done, its size and a magnifier that shows it in the Finder. A click opens a finished file, it can be
  dragged out, and a right-click has Open, Show in Finder, Copy Address and Remove From List. Clear takes
  away the finished ones; the list stays until then.
- Settings › General › Language has Hugeicons' Languages icon (文 and A), in place of the boxed translate one.
- No flash of grey when a new page opens while the tabs are out above it (folded across the top, brought out
  at the edge): until the site drew, its page showed what was behind it, the window's grey or the desktop
  through glass, between the page you left and the new one. A page now starts on its own white (Mini's dark
  ground in dark mode).
- The + across the top is Search's: a small +, its ground under the pointer as tall as a tab, out of
  sight until the pointer is on the bar, growing in as it comes and fading as it goes.
- A tab made with + or ⌘T goes at the end of the tabs, not beside the one you were on.
- Folded tabs brought out from the edge stay out while any menu opened from them is up (a tab's right-click
  menu too), as they do for the bookmarks and extensions popovers.
- The window opens at the size, and in the place, it was left at last time (maximized, if it was), kept
  as it's resized or moved and as it closes. It always opened at the default size before.
- Electron 45.6.1 (from 45.3.2), electron-builder 26 and `@electron/fuses` 2.
- The extensions popover lists your extensions at once after starting Mini, before they've all loaded:
  as they were last time, names and icons, then the current list in its place.
- The bookmarks popover opens at once, the first time too: it no longer waits for every site's icon
  (asked for over the network the first time, up to seconds for a slow site). Letter tiles stand in, and
  each icon comes in as it arrives, a slow site holding up no other.
- Folded tabs brought out from the edge stay out while the task menu is open, and while a task is being
  renamed from it, as they do for the bookmarks and extensions popovers; they go once it's closed and
  the pointer is off them.
- Tabs have Search's corners: Apple's continuous (squircle) curve at a 9pt radius, measured from
  Search's own tab, on the rows down the side, across the top and in the icons-only column, in Split View
  blocks, and on the highlight that glides between tabs. They were 7px circles.
- Every icon redrawn with Hugeicons' Stroke Rounded set (MIT; see NOTICE): smooth, rounded and sharp,
  the same style everywhere: the sidebar's controls, the address field and its list, menus, popovers,
  task icons, settings, the bookmarks page and the permission prompts. The old icon font is gone; its
  names draw the same icons (ext/icons/iconfont.css), and scripts/buildIcons.mjs makes them.
- The address field's history, bookmarks and commands buttons are finer, and closer together; the
  bookmark icon's corners are softened a little.
- Icons in menus are drawn for Retina screens, so they're sharp.
- Popovers (bookmarks, extensions, a task's icons, an extension's menu in Settings) come and go as
  Search's do: a fade growing a little out of the button, and a shorter fade away, smooth throughout.
  Before, part of one could appear late over the page, or flash at the end of closing.
- The page as a card has a faint edge, so it shows even where the page is the frame's own colour.
- Mini's own pages (Settings, Bookmarks, What's New, the error pages) share one width, a little over
  half the page, and Search's type sizes: 13px text, 20px titles.

### Fixed

- Google's sign-in refuses Mini less often ("This browser or app may not be secure"). Its frame on
  accounts.youtube.com had been told Mini is built on Electron, with the rest of YouTube. The sign-in page
  also no longer gets Mini's stand-in for `window.chrome` (Firefox has none), it reads a user agent that
  looks built in, and it's told a Firefox version that's out already. What the sign-in page loads (its
  scripts, fonts and pings) says Firefox too, as the page does.
- YouTube videos no longer stop about 40 seconds in ("Something went wrong. Refresh or try again
  later"). Told Mini was Chrome, YouTube held it to Chrome's own check that it's a real browser, which
  only Chrome passes, and cut the stream off once the check failed; YouTube's own requests now say Mini
  is built on Electron, which it doesn't check. Everywhere else Mini is still Chrome. And YouTube's test
  for a blocker (a made-up answer, ad and all, read back every few seconds) is left alone.
- YouTube without ads, as Search's Shield has it: they're taken out of the player's own data before it
  reads it (an ad list alone can't block them: they come from YouTube itself), the ad requests it still
  makes are blocked or answered without anything being sent, its sponsored tiles, banners and promoted
  videos are hidden, and a video the stream holds where its ad was is started again at once. Not on a
  site you've turned blocking off for.
- YouTube videos start straight away. With autoplay off, a page could only start a video within a
  moment of a click, so YouTube starting its video once the stream was ready, a playlist's next video,
  and the restart above were refused; autoplay off is now Chrome's own rule (a page plays once you've
  clicked in it). A video waiting for its play button is no longer taken for one held by its ad, and
  one whose stream sends nothing for a second before you've pressed play (held from the start) is
  loaded again, so it's ready when you do: 10 to 18 seconds before a video started, now 2 to 3.
- Signing in to Google works: it said "This browser or app may not be secure". Its sign-in page is told
  Mini is Firefox, consistently, in the request and to the page's own scripts; every other site still
  sees Chrome.
- The column can't be made so narrow that the back button goes under the window's green button (193px
  at least on a Mac).
- Mini's own pages (Bookmarks, Settings, a new tab) can't be bookmarked: no star, and Add This Page is
  greyed out. Reader View and a PDF are kept as the page they show.
- The session is saved however Mini is left: on quitting, with the window closed, or with Mini in the
  background. Before, only a focused window saved, every 30 seconds, and nothing at all on quitting, so
  the tabs opened in the last half minute before a quit didn't come back.
- The full-screen button works again.
- The user agent no longer names Mini (or Min), so sites aren't confused by it.
- Generating a password fills it in and offers to save it.
- A page loading or changing its title in another task no longer breaks the tab bar.
- Commands (`!`) are ranked by how often they're used.
- A Bitwarden error no longer stops the password list from opening.
- Updating history always answers, even when the write fails.
- Mini no longer warns about the extension menu permission it provides itself, nor about too many
  startup listeners.
- A newly installed extension always sets itself up (its menu items, its defaults), even when Chromium
  stops its first worker straight away, and no error about it shows in the console.
- A tab moved to a new window or another task is no longer offered by Reopen Closed Tab, and leaves
  this window properly.
- A tab opened when none is selected goes at the end, not second.
- Back from the keyboard, the menu and `!back` skips the error and Reader View pages a redirect left,
  as the button does.
- Search suggestions and history results never show an older answer over a newer one, and history
  results no longer throw away the full-text ones.
- Tag suggestions stay right after clearing history, and a page bookmarked for the first time is
  counted.
- The history list no longer keeps every row it has drawn, nor breaks when it's replaced while scrolling.
- A new window never hangs waiting for the tasks from a window that's closing.
- Mini is called Mini everywhere: menus, error pages, settings, translations, the About box, `-v`,
  installers and the Windows registry.

### Removed

- The update check that asked minbrowser.org for new versions.
- Unused code, styles, translations and the dragula dependency: about 2,800 fewer lines.
- The Help menu's links to Min's keyboard shortcuts wiki and tour.

## Mini 1.0

Everything Mini does, by area.

### Tabs

- Tabs down the left, down the right, across the top, or as icons only; the column or bar can hide until
  the pointer reaches the window's edge (⌘S), and peeks out over the page.
- The tab background glides from tab to tab on Search's spring, in every layout. Glass tab
  (Settings › Appearance, off unless turned on) sets the tab you're on under a pane of glass that
  stretches and overshoots as it moves.
- Pick several tabs: ⌘-click picks one, ⇧-click a run; right-clicked, they share one menu (Split View,
  Copy Addresses, Mute, Close, Close Others), and carried, they go together.
- Tabs grow in when opened and fade when closed; the close button slides in under the pointer; a site's
  camera, microphone and sound show on its tab.
- Across the top, the tabs scroll sideways smoothly, with the + always in sight.
- A tab keeps its back and forward history across a relaunch, a task returned to, and a closed tab
  reopened.

### Tasks

- Tasks as Search's spaces: one menu lists every task, with Rename, Icon, Close, New Task and Close All
  Tasks. A new task is named in the tabs' own place, with an icon and Signed in or Signed out.
- Signed-out tasks keep their own cookies and sign-ins.
- ⌃1 to ⌃9 go to a task; closing a task with pages open asks first.
- Return to your previous task from the address field's suggestions at launch.

### Split View

- Two to four pages side by side: ⌥⌘N, ⌥-click a tab, a tab's menu, or a tab dropped onto a page's edge.
- A divider that snaps and evens out, controls over a page (move, remove, close), the other page's site
  shown, the keys following the page clicked, and splits kept per task.
- An empty page of a split offers the open tabs it could take.

### The address field

- A centred field and its suggestions as two cards, with sites' own icons; open tabs in every task found
  as you type (Switch to Tab); history, bookmarks and commands in the same style.
- Always show the address bar, a search field on an empty tab, and switches to hide suggestions.
- The page behind the field stays live, blurred, instead of a picture of it.

### Pages

- Reader View after Search's: a serif column, light, dark or as the window.
- JSON shown as a tree, with Pretty, Raw and Copy.
- A page's alert, confirm and prompt over that page only, not the whole window.
- Back and forward with a two-finger swipe, with Search's disc.
- The page as a card, with continuous corners that stay their colour while the tabs peek out.

### Privacy

- Ads and trackers blocked (EasyList and EasyPrivacy), and the empty boxes blocked ads leave behind
  hidden, as uBlock Origin and Chrome do.
- Camera, Microphone, Location and Notifications per site (Ask, Allow or Deny), asked in a small toast
  over the page; video calls work, embedded ones too. Screen sharing with a picker.
- The site's menu, from a tab's icon: its connection, permissions, zoom, blocking, developer tools.

### Passwords

- Saved logins offered as soon as a page has a login form, filled with one choice; Bitwarden and
  1Password never asked to unlock for it.
- Saving a password takes the tab bar's place, so the bar can't slide over it.

### Extensions

- Chrome Web Store extensions: added from the store's own Add button or a link, brought over from other
  browsers, loaded unpacked, or Safari's from apps.
- A puzzle button with every extension, and pinned ones in the tab bar.
- They work as in Chrome: their items in a page's right-click menu (kept across restarts), set up when
  installed and updated, their own pages open, and Google Translate's popup translates the selection.
  Not uBlock Origin Lite or Tampermonkey, which need Chrome APIs Electron doesn't have.

### Appearance

- Light and dark, Mini's own dialogs and tooltips in place of the system's, and Apple's continuous corners
  on every rounded corner.
- Motion throughout (segmented choices, presses, the address field growing from the tab bar), all
  stilled under Reduce Motion.
- A light or dark app icon.

### Settings

- Laid out as Search's: General, Appearance, Tabs, Keyboard & Mouse (every shortcut listed), Privacy,
  Passwords, Extensions; reopens where it was left, in one tab at most.

### Under the hood

- Mini's own pages at mini:// (min:// still opens).
- `npm run build` in one process that only rebuilds what changed; Mac packaging in seconds.
