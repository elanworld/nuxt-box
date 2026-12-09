import assert from 'node:assert/strict'
import test from 'node:test'
import { createRenderer, h, onMounted } from 'vue'

const { useFocusTimer } = await import('../app/cadence/composables/useFocusTimer.ts')
const persistence = await import('../app/cadence/utils/timerPersistence.ts')

const timerDurations = { focus: 25, shortBreak: 5, longBreak: 15 }

async function mountHydratedTimer(snapshot, now, callbacks = {}) {
  const storage = new Map(snapshot ? [['timer-key', JSON.stringify(snapshot)]] : [])
  let nextInterval = 1
  const intervals = new Map()
  const listeners = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    setInterval: (callback) => {
      const id = nextInterval++
      intervals.set(id, callback)
      return id
    },
    clearInterval: (id) => intervals.delete(id),
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type) => listeners.delete(type),
  }
  let currentNow = now
  const originalNow = Date.now
  Date.now = () => currentNow

  let shortcutsActive = true
  let timer
  const renderer = createRenderer({
    createElement: (type) => ({ type, children: [] }),
    createText: (text) => ({ text }),
    createComment: (text) => ({ text }),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.text = text },
    insert: (node, parent, anchor) => {
      const index = anchor ? parent.children.indexOf(anchor) : -1
      if (index < 0) parent.children.push(node)
      else parent.children.splice(index, 0, node)
      node.parent = parent
    },
    remove: (node) => {
      const index = node.parent?.children.indexOf(node) ?? -1
      if (index >= 0) node.parent.children.splice(index, 1)
    },
    parentNode: (node) => node.parent ?? null,
    nextSibling: (node) => {
      const siblings = node.parent?.children ?? []
      return siblings[siblings.indexOf(node) + 1] ?? null
    },
  })
  const app = renderer.createApp({
    setup() {
      timer = useFocusTimer({
        initialDurations: timerDurations,
        enableKeyboardShortcuts: true,
        isShortcutActive: () => shortcutsActive,
        persistenceKey: 'timer-key',
        persistenceTaskId: 'task-a',
        deferPersistenceRestore: true,
        onTimerStart: callbacks.onTimerStart,
        onTimerPause: callbacks.onTimerPause,
        onPhaseComplete: callbacks.onPhaseComplete,
      })
      onMounted(() => {
        // Mirrors useCadenceWorkspace's persisted-settings hydration order.
        timer.setDurations({ focus: 30, shortBreak: 7, longBreak: 20 })
        timer.restorePersistedState()
      })
      return () => h('div')
    },
  })
  app.mount({ type: 'root', children: [] })

  return {
    timer,
    setNow: (nextNow) => { currentNow = nextNow },
    setShortcutsActive: (active) => { shortcutsActive = active },
    dispatchKeydown: (event) => listeners.get('keydown')?.(event),
    storedSnapshot: () => JSON.parse(storage.get('timer-key')),
    unmount: () => {
      app.unmount()
      Date.now = originalNow
      delete globalThis.window
    },
  }
}

test('deferred settings hydration preserves a running deadline across restore', async () => {
  const startedAt = 1_000_000
  const saved = persistence.createRunningSnapshot('task-a', 'focus', 1500, startedAt)
  const mounted = await mountHydratedTimer(saved, startedAt + 10_000)
  try {
    assert.equal(mounted.timer.isRunning.value, true)
    assert.equal(mounted.timer.secondsLeft.value, 1490)
    assert.equal(mounted.storedSnapshot().deadlineAt, saved.deadlineAt)
    assert.equal(mounted.storedSnapshot().running, true)
  } finally {
    mounted.unmount()
  }
})

test('deferred settings hydration preserves a paused snapshot across restore', async () => {
  const pausedAt = 2_010_000
  const started = persistence.createRunningSnapshot('task-a', 'focus', 1500, 2_000_000)
  const saved = persistence.pauseSnapshot(started, pausedAt)
  const mounted = await mountHydratedTimer(saved, pausedAt + 5_000)
  try {
    assert.equal(mounted.timer.isRunning.value, false)
    assert.equal(mounted.timer.secondsLeft.value, saved.secondsLeft)
    assert.deepEqual(
      { running: mounted.storedSnapshot().running, secondsLeft: mounted.storedSnapshot().secondsLeft },
      { running: false, secondsLeft: saved.secondsLeft },
    )
  } finally {
    mounted.unmount()
  }
})

test('backgrounded focus timer ignores Space and R shortcuts after clicking Return', async () => {
  const startedAt = 3_000_000
  const saved = persistence.createRunningSnapshot('task-a', 'focus', 1500, startedAt)
  const events = []
  const mounted = await mountHydratedTimer(saved, startedAt + 10_000, {
    onTimerPause: (mode) => events.push(['pause', mode]),
  })
  try {
    mounted.setShortcutsActive(false)
    mounted.dispatchKeydown({ code: 'Space', key: ' ', target: { tagName: 'DIV' }, preventDefault() {} })
    mounted.dispatchKeydown({ code: 'KeyR', key: 'r', target: { tagName: 'DIV' }, preventDefault() {} })
    assert.equal(mounted.timer.isRunning.value, true)
    assert.equal(mounted.timer.secondsLeft.value, 1490)
    assert.deepEqual(events, [])

    mounted.setShortcutsActive(true)
    mounted.dispatchKeydown({ code: 'Space', key: ' ', target: { tagName: 'DIV' }, preventDefault() {} })
    assert.equal(mounted.timer.isRunning.value, false)
    assert.deepEqual(events, [['pause', 'focus']])
  } finally {
    mounted.unmount()
  }
})

test('user pause, resume, rapid re-pause, and running reset emit expected callbacks without silent-pause loops', async () => {
  const events = []
  const mounted = await mountHydratedTimer(null, 4_000_000, {
    onTimerStart: (mode) => events.push(['start', mode]),
    onTimerPause: (mode) => events.push(['pause', mode]),
  })
  try {
    // Clicking start -> toggleRun pause -> toggleRun resume -> toggleRun pause rapidly
    mounted.timer.toggleRun()
    mounted.timer.toggleRun()
    mounted.timer.toggleRun()
    mounted.timer.toggleRun()
    assert.deepEqual(events, [
      ['start', 'focus'],
      ['pause', 'focus'],
      ['start', 'focus'],
      ['pause', 'focus'],
    ])

    // Calling reset while already paused should not emit an extra pause
    mounted.timer.reset()
    assert.equal(events.length, 4)

    // Calling reset while running should emit pause once
    mounted.timer.toggleRun()
    mounted.timer.reset()
    assert.deepEqual(events.slice(4), [
      ['start', 'focus'],
      ['pause', 'focus'],
    ])

    // Clicking active mode tab while running is a no-op
    mounted.timer.toggleRun()
    assert.equal(mounted.timer.setMode('focus'), 'noop')
    assert.equal(mounted.timer.isRunning.value, true)

    // External silent pause stops timer without emitting onTimerPause
    mounted.timer.pause({ emitPause: false })
    assert.equal(mounted.timer.isRunning.value, false)
    assert.equal(events.length, 7)
  } finally {
    mounted.unmount()
  }
})

test('setMode returns completed at expiry boundary without reporting a plain mode switch', async () => {
  const completions = []
  const paused = []
  const startedAt = 5_000_000
  const saved = persistence.createRunningSnapshot('task-a', 'focus', 1500, startedAt)
  const mounted = await mountHydratedTimer(saved, startedAt + 1_499_000, {
    onPhaseComplete: (payload) => completions.push(payload),
    onTimerPause: (mode) => paused.push(mode),
  })
  try {
    // Cross deadline right when user clicks shortBreak tab
    mounted.setNow(startedAt + 1_500_000)
    assert.equal(mounted.timer.setMode('shortBreak'), 'completed')
    assert.equal(completions.length, 1)
    assert.deepEqual(completions[0], { mode: 'focus', durationMinutes: 30, recorded: true })
    assert.deepEqual(paused, [])
    assert.equal(mounted.timer.mode.value, 'shortBreak')
    assert.equal(mounted.timer.isRunning.value, false)

    // Normal mode switch reports 'switched' without firing onTimerPause directly
    assert.equal(mounted.timer.setMode('longBreak'), 'switched')
    assert.equal(mounted.timer.mode.value, 'longBreak')
    assert.deepEqual(paused, [])
  } finally {
    mounted.unmount()
  }
})
