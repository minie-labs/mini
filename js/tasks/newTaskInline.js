/*
A new task, made where the tabs are, as Search makes a new space: no window over the page. Down the
left, the column's tabs give way to a small card (the task's icon, "New task", a field for its name,
Signed in / Signed out with a line about it, Cancel and Create); across the top, the row of tabs gives
way to the same things in a line. Return makes it, Esc puts it away. A name left empty leaves the task
unnamed, so it keeps the numbered name that follows its place.

With the tabs folded away they come out first (js/tasks/newTask.js), and stay out while it's named.

A private task (New Private Task, or any new task in a private window) is named the same way, with its own
icon (the hat and glasses, never chosen), and no Signed in / Signed out: its cookies and sign-ins are its own,
kept only while it's open, and a line says so.
*/

const taskIcons = require('util/taskIcons.js')
const iconPicker = require('tasks/iconPicker.js')
const motion = require('util/motion.js')

let form = null
let field = null
let iconButton = null
let detail = null
let segments = null
let segmentButtons = null
let chosenIcon = null
let signedOut = false
let privately = false
let heading = null
let onCreate = null

function el (tag, className, text) {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text !== undefined) e.textContent = text
  return e
}

function build () {
  form = el('form', 'new-task-inline')
  form.id = 'new-task-inline'
  form.hidden = true
  form.setAttribute('aria-label', l('newTaskInlineTitle'))

  iconButton = el('button', 'new-task-inline-icon')
  iconButton.type = 'button'
  iconButton.title = l('taskIconChoose')
  iconButton.setAttribute('aria-label', l('taskIconChoose'))
  iconButton.addEventListener('click', function () {
    // a private task's icon is its own
    if (privately) return
    iconPicker.open(iconButton, chosenIcon, function (id) {
      setIcon(id)
      field.focus()
    })
  })

  heading = el('div', 'new-task-inline-heading')
  heading.append(el('div', 'new-task-inline-title', l('newTaskInlineTitle')), el('div', 'new-task-inline-sub', l('newTaskInlineSub')))

  field = el('input', 'new-task-inline-field')
  field.type = 'text'
  field.spellcheck = false
  field.setAttribute('aria-label', l('newTaskInlineName'))

  segments = el('div', 'name-sheet-segments new-task-inline-segments')
  segments.setAttribute('role', 'radiogroup')
  segments.setAttribute('aria-label', l('newTaskSignIns'))
  segments.appendChild(el('span', 'name-sheet-thumb'))
  segmentButtons = [false, true].map(function (out) {
    const b = el('button', 'name-sheet-segment', l(out ? 'newTaskSignedOut' : 'newTaskSignedIn'))
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.addEventListener('click', function () {
      setSignedOut(out)
    })
    segments.appendChild(b)
    return b
  })

  detail = el('div', 'new-task-inline-detail')

  const cancel = el('button', 'new-task-inline-button', l('newTaskDialogCancel'))
  cancel.type = 'button'
  cancel.addEventListener('click', () => close(false))
  const create = el('button', 'new-task-inline-button primary', l('newTaskDialogCreate'))
  create.type = 'submit'
  const buttons = el('div', 'new-task-inline-buttons')
  buttons.append(cancel, create)

  form.append(iconButton, heading, field, segments, detail, buttons)

  form.addEventListener('submit', function (e) {
    e.preventDefault()
    close(true)
  })
  form.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !iconPicker.isOpen()) {
      e.preventDefault()
      close(false)
    }
  })

  // where the tabs are: in the column (or the row across the top), in their place while it's open
  const navbar = document.getElementById('navbar')
  navbar.insertBefore(form, document.getElementById('tabs'))
}

function setIcon (id) {
  chosenIcon = id
  iconButton.innerHTML = taskIcons.svg(id)
}

function setSignedOut (out) {
  signedOut = out
  segmentButtons.forEach(function (b, i) {
    const on = (i === 1) === out
    b.classList.toggle('selected', on)
    b.setAttribute('aria-checked', on ? 'true' : 'false')
  })
  segments.classList.toggle('second', out)
  detail.textContent = l(out ? 'newTaskInlineSignedOut' : 'newTaskInlineSignedIn')
}

// across the top the tabs and the new task slide past each other; not with reduced motion
function slides () {
  return document.body.classList.contains('tabs-top') && !motion.reduced()
}

// the tabs sliding away, while the new task is on its way in
let opening = null

async function close (confirmed) {
  if (!form || (form.hidden && !opening)) {
    return
  }
  iconPicker.close()
  const then = onCreate
  onCreate = null
  const typed = field.value.trim()

  if (opening) {
    // put away before it arrived: the tabs simply stay
    opening.cancel()
    opening = null
  } else if (slides()) {
    // the new task slides back out to the right, and the tabs come back in from the left
    await form.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(36px)', opacity: 0 }], { duration: 140, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }).finished.catch(() => {})
    form.getAnimations().forEach(a => a.cancel())
  }
  form.hidden = true
  document.body.classList.remove('creating-task')
  if (slides()) {
    document.getElementById('tabs').animate([{ transform: 'translateX(-28px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: motion.ease })
  }
  // an empty tab's address field, kept open, can come back (js/navbar/tabEditor.js)
  setTimeout(() => document.dispatchEvent(new Event('mini-modal-closed')), 0)
  if (confirmed && then) {
    then(typed || null, chosenIcon, signedOut)
  }
}

const newTaskInline = {
  // then(name, icon, signedOut) makes it, name null for unnamed (it takes the numbered name of its place);
  // options.private: a private task's, its icon its own and no Signed in / Signed out
  open: function (suggestedIcon, then, options = {}) {
    if (!form) {
      build()
    }
    onCreate = then
    privately = options.private === true
    const title = l(privately ? 'newTaskInlinePrivateTitle' : 'newTaskInlineTitle')
    heading.firstChild.textContent = title
    field.value = ''
    field.placeholder = document.body.classList.contains('tabs-top') ? title : l('newTaskInlineName')
    setIcon(privately ? 'private' : suggestedIcon)
    iconButton.disabled = privately
    iconButton.title = privately ? '' : l('taskIconChoose')
    setSignedOut(false)
    segments.hidden = privately
    if (privately) detail.textContent = l('newTaskInlinePrivate')
    form.classList.toggle('private', privately)
    // the keyboard comes to the browser's own page, then to the name
    require('electron').ipcRenderer.send('focusMainWebContents')

    // across the top, as Search does: the tabs slide away to the left, and the new task slides in from
    // the right in their place (down the side, the card rises in: css/tabBar.css)
    const tabsEl = document.getElementById('tabs')
    const slide = slides()
    const show = function () {
      form.hidden = false
      document.body.classList.add('creating-task')
      field.focus()
      if (slide) {
        form.animate([{ transform: 'translateX(36px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: motion.ease })
      }
    }
    if (slide) {
      opening = tabsEl.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(-28px)', opacity: 0 }], { duration: 140, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' })
      opening.finished.then(function () {
        opening.cancel()
        opening = null
        if (onCreate === then) {
          show()
        }
      }, function () {})
    } else {
      show()
    }
  },
  isOpen: () => !!form && (!form.hidden || !!opening),
  close: () => close(false)
}

module.exports = newTaskInline
