/*
Focus rings only while you're moving with Tab, as in Search. WebKit on the Mac rings what has the focus
only once you've pressed Tab, and a press of the mouse ends that; Chromium rings far more: what a click
focused once any key is pressed after it (Escape closing a menu, an arrow, Space), what a script focuses
after a key (a menu, a sheet or a dialog handing the focus back), and what a page styles with :focus.

So a stylesheet of the browser's own (user origin, whose !important wins over the page's) keeps every
outline off, except a text field's, which rings as it always does, as in Search; Tab (or Shift-Tab) takes
it away, so the keyboard can find its way, and a press of the mouse, a finger or a pen puts it back. A
frame the Tab key moved the focus into rings too. Nothing is added to the page: the stylesheet is put in
and taken out. In Mini's own window (required by js/default.js) and in every page and frame (in
dist/preload.js).
*/
;(function () {
  let webFrame
  try {
    webFrame = require('electron').webFrame
  } catch (e) {
    return
  }

  const BUTTON_TYPES = ['button', 'submit', 'reset', 'checkbox', 'radio', 'image', 'range', 'color', 'file', 'hidden']
  const textField = 'textarea, [contenteditable]:not([contenteditable="false"]), input:not(' + BUTTON_TYPES.map(t => '[type="' + t + '"]').join(', ') + ')'
  const NO_RINGS = ':is(:focus, :focus-visible):not(' + textField + ') { outline: none !important; }'

  let key = null // the stylesheet keeping the rings off, while it's in
  const ringsOff = function () {
    if (key === null) {
      try {
        key = webFrame.insertCSS(NO_RINGS, { cssOrigin: 'user' })
      } catch (e) {}
    }
  }
  const ringsOn = function () {
    if (key !== null) {
      try {
        webFrame.removeInsertedCSS(key)
      } catch (e) {}
      key = null
    }
  }
  ringsOff()

  let pressedAt = 0
  window.addEventListener('pointerdown', function (e) {
    if (!e.isTrusted) return
    pressedAt = Date.now()
    ringsOff()
  }, true)

  window.addEventListener('keydown', function (e) {
    if (e.isTrusted && e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) ringsOn()
  }, true)

  // a frame: the focus coming into it without a press here came with Tab from the page around it
  if (window.top !== window) {
    window.addEventListener('focus', function (e) {
      if (e.isTrusted && e.target === window && Date.now() - pressedAt > 500) ringsOn()
    })
  }
})()
