/*
Two fingers sideways means back, or forward, as in Search (Sources/Search/Swipe.swift, Tab.swift).

A disc comes in from the edge being pulled from (main/miniSwipe.js draws it, over the page), a ring winds
round it as the fingers go, and closes where letting go would mean it. Let go then and the page goes;
before, and the disc slips out again. Nothing slides.

Read here, in the page, because only the page can say whether a sideways swipe is its own: a carousel, a
wide table, a map that pans with its own wheel handler. Chromium gives a page no word of fingers landing
or lifting, so a gesture begins after a pause in the wheel events, and ends at the next pause or when the
events start to die away evenly, which is the glide after the fingers have lifted. The glide isn't the
fingers: once it's seen, the swipe is judged by where the fingers were when it began, so a short pull that
glides on doesn't go, and one let go armed goes then, not when the glide has run out.
*/
;(function () {
  if (!process.isMainFrame) {
    return
  }

  // in points of finger travel, as Search's PageView
  var SHOW = 6 // drawn in from here
  var ARM = 70 // far enough that letting go will do it
  var GIVE_BACK = 20 // drawn back this far from the furthest, it lets go again
  var FLICK = 30 // a quick flick this far goes, armed or not…
  var FLICK_TIME = 250 // …if it was this quick
  var GAP = 120 // no wheel event for this long: a new gesture
  var SCROLLING_ON = 400 // a page scrolled down this recently needs a plainly sideways swipe
  var PLAINLY_SIDEWAYS = 3

  var g = null // the gesture under way
  var lastEvent = 0
  var lastDown = 0 // when the page was last scrolled up or down
  var endTimer = null

  // when each box, and the page, last moved sideways (a swipe that carried a box to its edge found it
  // there already: Chromium scrolls it before the page hears of the wheel event)
  var moved = new WeakMap()
  var at = new WeakMap()
  var watching = false
  var unwatchTimer = null

  function placeOf (el) {
    return el === document.documentElement ? window.scrollX : el.scrollLeft
  }
  function onScroll (e) {
    var el = e.target === document || e.target === document.body ? document.documentElement : e.target
    if (!el || el.nodeType !== 1) return
    var x = placeOf(el)
    if (at.has(el) && Math.abs(at.get(el) - x) < 1) return
    at.set(el, x)
    moved.set(el, Date.now())
  }
  function watch () {
    clearTimeout(unwatchTimer)
    if (!watching) {
      watching = true
      window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    }
    unwatchTimer = setTimeout(function () {
      watching = false
      window.removeEventListener('scroll', onScroll, { passive: true, capture: true })
    }, 2000)
  }

  function rootCanScroll () {
    var html = getComputedStyle(document.documentElement).overflowX
    var body = document.body ? getComputedStyle(document.body).overflowX : 'visible'
    var effective = html === 'visible' ? body : html
    return effective !== 'hidden' && effective !== 'clip'
  }

  // a page that sets overscroll-behavior-x to none or contain on its root has said a sideways scroll past
  // its edge goes nowhere, Back included, as Chrome reads it (only sideways: both ways is a page that
  // just doesn't want to bounce)
  function rootHolds () {
    var s = getComputedStyle(document.documentElement)
    var held = function (b) { return b === 'none' || b === 'contain' }
    return held(s.overscrollBehaviorX) && !held(s.overscrollBehaviorY)
  }

  // whether something under the pointer would scroll this way, or was scrolling a moment ago
  function taken (e) {
    if (rootHolds()) return true
    var now = Date.now()
    var el = e.target
    if (el && el.nodeType !== 1) el = el.parentElement
    var vv = window.visualViewport
    while (el) {
      var root = el === document.documentElement || el === document.body
      var can, left, max
      if (root && vv && vv.scale > 1.01) {
        // pinched in: what's on screen pans across the page until its edge
        can = true
        left = vv.pageLeft
        max = (rootCanScroll() ? document.documentElement.scrollWidth : document.documentElement.clientWidth) - vv.width
      } else if (root) {
        can = rootCanScroll()
        left = window.scrollX || 0
        max = document.documentElement.scrollWidth - window.innerWidth
      } else {
        var ox = getComputedStyle(el).overflowX
        can = ox === 'auto' || ox === 'scroll'
        left = el.scrollLeft
        max = el.scrollWidth - el.clientWidth
      }
      if (can && max > 1) {
        if (e.deltaX > 0 ? left < max - 1 : left > 1) return true
        // at its edge: free only if it was resting there
        if (now - (moved.get(root ? document.documentElement : el) || 0) < 400) return true
      }
      el = el.parentElement
    }
    return false
  }

  function send (pull) {
    ipc.send('swipe-pull', pull)
  }

  function travelOf () {
    return Math.max(0, g.back ? -g.sideways : g.sideways)
  }

  function tell () {
    var travel = travelOf()
    g.peak = Math.max(g.peak, travel)
    // drawn all the way back, the disc goes; drawn out again, it returns
    if (travel < SHOW) {
      if (g.showing) {
        g.showing = false
        send(null)
      }
      return
    }
    if (!g.shownAt) g.shownAt = Date.now()
    g.showing = true
    g.armed = travel >= ARM && travel > g.peak - GIVE_BACK
    send({ back: g.back, travel: travel, armed: g.armed, going: false })
  }

  // where the fingers were when they lifted: before the glide, if one was seen
  function lifted (gesture) {
    var track = gesture.track
    var at = gesture.liftAt != null ? gesture.liftAt : track.length - 1
    var travel = at >= 0 ? track[at] : 0
    var peak = 0
    for (var i = 0; i <= at; i++) peak = Math.max(peak, track[i])
    return { travel: travel, peak: peak, armed: travel >= ARM && travel > peak - GIVE_BACK }
  }

  function end () {
    clearTimeout(endTimer)
    if (!g || g.spent) {
      g = null
      return
    }
    var gesture = g
    gesture.spent = true
    var lift = lifted(gesture)
    var travel = lift.travel
    var flicked = !gesture.afterScroll && travel >= FLICK && travel > lift.peak - GIVE_BACK &&
      gesture.shownAt && gesture.lastFingerAt - gesture.shownAt <= FLICK_TIME
    if (gesture.showing && (lift.armed || flicked)) {
      // the page has the last word: a handler that took the last wheel events says so once they've all run
      setTimeout(function () {
        if (gesture.refused) {
          send(null)
        } else {
          send({ back: gesture.back, travel: travel, armed: true, going: true })
        }
      }, 0)
    } else if (gesture.showing) {
      send(null)
    }
  }

  function refuse () {
    if (!g) return
    var was = g.showing
    g.refused = true
    g.spent = true
    if (was) send(null)
  }

  window.addEventListener('wheel', function (e) {
    if (e.ctrlKey || e.metaKey) return
    var now = Date.now()
    var fresh = now - lastEvent > GAP
    lastEvent = now
    clearTimeout(endTimer)

    if (fresh) {
      g = {
        sideways: 0,
        gx: 0,
        gy: 0,
        axis: null,
        back: false,
        peak: 0,
        armed: false,
        showing: false,
        shownAt: 0,
        spent: false,
        refused: false,
        afterScroll: now - lastDown < SCROLLING_ON,
        speeds: [],
        ratios: [],
        track: [], // the travel after each event across
        liftAt: null, // the event the fingers lifted at, once the glide is seen
        lastFingerAt: now
      }
    }
    if (!g || g.spent) {
      if (g && g.axis === 'down') lastDown = now
      endTimer = setTimeout(end, GAP)
      return
    }

    if (g.axis === 'across') {
      // the fingers lifting, where Chromium passes it on: a wheel event that moves nothing
      if (e.deltaX === 0 && e.deltaY === 0) {
        end()
        return
      }
      // the glide after the fingers lift: each event a steady fraction of the last, the same way. Fingers
      // slowing down by hand slow unevenly; the glide's fraction hardly changes from one event to the next
      var speed = Math.abs(e.deltaX)
      var s = g.speeds
      var prev = s[s.length - 1]
      var ratio = prev ? speed / prev : 0
      var r = g.ratios
      var dying = prev > 0 && ratio < 0.99 && ratio >= 0.5 && Math.sign(e.deltaX) === g.sign &&
        (r.length === 0 || r[r.length - 1] === 0 || Math.abs(ratio - r[r.length - 1]) < 0.08)
      g.decaying = dying ? (g.decaying || 0) + 1 : 0
      s.push(speed)
      r.push(dying ? ratio : 0)
      g.sign = Math.sign(e.deltaX)
      if (!dying) g.lastFingerAt = now
      if (g.decaying >= 3) {
        // the glide: the fingers lifted at the event before it began
        g.liftAt = g.track.length - g.decaying
        end()
        return
      }
    }

    if (g.axis === null) {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) watch()
      g.gx += Math.abs(e.deltaX)
      g.gy += Math.abs(e.deltaY)
      g.sideways += e.deltaX
      if (g.gx + g.gy <= 6) {
        endTimer = setTimeout(end, GAP)
        return
      }
      g.axis = g.gx > g.gy * (g.afterScroll ? PLAINLY_SIDEWAYS : 1.3) ? 'across' : 'down'
      if (g.axis === 'down') {
        lastDown = now
        g.spent = true
        endTimer = setTimeout(end, GAP)
        return
      }
      // the fingers going right (deltaX < 0) pull the disc in from the left: back
      g.back = g.sideways < 0
      if (taken(e)) {
        refuse()
        return
      }
    } else {
      g.sideways += e.deltaX
      if (taken(e)) {
        refuse()
        return
      }
    }
    g.track.push(travelOf())
    // a page's own wheel handler that takes the event (a whiteboard, a map) says so once every handler has run
    var gesture = g
    setTimeout(function () {
      if (e.defaultPrevented && gesture === g) refuse()
    }, 0)
    // what may be the glide starting holds the disc where the fingers left it
    if (!g.decaying) tell()
    endTimer = setTimeout(end, GAP)
  }, { passive: true, capture: true })
})()
