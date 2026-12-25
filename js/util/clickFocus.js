/*
No focus ring on what was clicked, as in Search. Chromium focuses a button, a link or a checkbox when it's
clicked and shows no ring for it then, but the next plain key pressed (Escape, closing a menu or a sheet; an
arrow; Space) counts as the keyboard having reached it, and the ring appears round whatever was clicked last.
Search, on WebKit, never focuses those on a click on the Mac, so it never rings them.

So: what a click focused, when a key would ring it, is marked, and a stylesheet of the browser's own (user
origin, which wins over the page's) keeps its outline off until it loses the focus. Tab moves on to the next
thing, which rings as it should, so the keyboard can still find its way. Text fields ring as they always do.
In Mini's own window (required by js/default.js) and in every page and frame (in dist/preload.js).
*/
;(function () {
  const MARK = 'data-mini-clicked'
  try {
    require('electron').webFrame.insertCSS('[' + MARK + ']:focus-visible { outline: none !important; }', { cssOrigin: 'user' })
  } catch (e) {
    return
  }

  const BUTTON_INPUTS = ['button', 'submit', 'reset', 'checkbox', 'radio', 'image', 'range', 'color', 'file']
  const takesText = el => el.isContentEditable || el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && !BUTTON_INPUTS.includes(el.type))

  // the element with the focus, through open shadow roots
  const focused = function () {
    let el = document.activeElement
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement
    return el
  }

  let clicked = null // what the last click left focused

  // after the press, once the focus has gone where the click puts it
  window.addEventListener('pointerup', function (e) {
    if (!e.isTrusted) return
    const el = focused()
    clicked = el && el !== document.body && el !== document.documentElement && !takesText(el) ? el : null
  }, true)

  window.addEventListener('keydown', function (e) {
    if (!e.isTrusted) return
    // the keyboard moving on: the next thing rings
    if (e.key === 'Tab') {
      clicked = null
      return
    }
    if (clicked && focused() === clicked && !clicked.hasAttribute(MARK)) clicked.setAttribute(MARK, '')
  }, true)

  window.addEventListener('focusout', function (e) {
    if (!e.isTrusted) return
    const el = e.composedPath ? e.composedPath()[0] : e.target
    if (el && el.removeAttribute && el.hasAttribute && el.hasAttribute(MARK)) el.removeAttribute(MARK)
    if (el === clicked) clicked = null
  }, true)
})()
