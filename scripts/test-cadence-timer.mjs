import assert from 'node:assert/strict'
import test from 'node:test'

const timerState = await import('../app/cadence/utils/timerPersistence.ts')
const focusTarget = timerState

const durations = { focus: 25, shortBreak: 5, longBreak: 15 }

function withMockStorage(fn) {
  const entries = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, String(value)),
      removeItem: (key) => entries.delete(key),
    },
  }
  try {
    return fn(entries)
  } finally {
    delete globalThis.window
  }
}

test('running focus restores from its wall-clock deadline after refresh', () => {
  const started = timerState.createRunningSnapshot('task-a', 'focus', 25 * 60, 1_000_000)
  const restored = timerState.restoreSnapshot(JSON.stringify(started), 'task-a', 1_012_345)
  assert.equal(restored.kind, 'running')
  assert.equal(restored.snapshot.secondsLeft, 1488)
})

test('pause freezes remaining time and starting again resumes against a new deadline', () => {
  const started = timerState.createRunningSnapshot('task-a', 'focus', 1500, 2_000_000)
  const paused = timerState.pauseSnapshot(started, 2_010_000)
  assert.equal(paused.secondsLeft, 1490)
  const whilePaused = timerState.restoreSnapshot(JSON.stringify(paused), 'task-a', 2_600_000)
  assert.equal(whilePaused.kind, 'paused')
  assert.equal(whilePaused.snapshot.secondsLeft, 1490)
  const resumed = timerState.createRunningSnapshot('task-a', paused.mode, paused.secondsLeft, 2_600_000)
  const afterResume = timerState.restoreSnapshot(JSON.stringify(resumed), 'task-a', 2_605_000)
  assert.equal(afterResume.kind, 'running')
  assert.equal(afterResume.snapshot.secondsLeft, 1485)
})

test('expiry completes once and leaves the next phase paused', () => {
  const started = timerState.createRunningSnapshot('task-a', 'focus', 60, 3_000_000)
  const expired = timerState.restoreSnapshot(JSON.stringify(started), 'task-a', 3_060_000)
  assert.equal(expired.kind, 'expired')
  const completed = timerState.completeSnapshot(expired.snapshot, durations)
  assert.deepEqual(
    { mode: completed.mode, secondsLeft: completed.secondsLeft, running: completed.running },
    { mode: 'shortBreak', secondsLeft: 300, running: false },
  )
  assert.equal(timerState.restoreSnapshot(JSON.stringify(completed), 'task-a', 3_600_000).kind, 'paused')
})

test('repeated expiry refreshes skip a previously claimed phase', () => {
  withMockStorage(() => {
    assert.equal(timerState.claimTimerCompletion('timer', 'task-a', 3_060_000), true)
    assert.equal(timerState.claimTimerCompletion('timer', 'task-a', 3_060_000), false)
    assert.equal(timerState.claimTimerCompletion('timer', 'task-a', 4_060_000), true)
  })
})

test('reset stops a running timer at the configured phase duration', () => {
  const started = timerState.createRunningSnapshot('task-a', 'focus', 1500, 3_500_000)
  const paused = timerState.pauseSnapshot(started, 3_510_000)
  const reset = timerState.resetSnapshot(paused, durations)
  assert.deepEqual(
    { mode: reset.mode, secondsLeft: reset.secondsLeft, running: reset.running, deadlineAt: reset.deadlineAt },
    { mode: 'focus', secondsLeft: 1500, running: false, deadlineAt: null },
  )
  assert.equal(timerState.restoreSnapshot(JSON.stringify(reset), 'task-a', 3_800_000).kind, 'paused')
})

test('a timer snapshot cannot be restored for another task after switching', () => {
  const started = timerState.createRunningSnapshot('task-a', 'focus', 1200, 4_000_000)
  assert.equal(timerState.restoreSnapshot(JSON.stringify(started), 'task-b', 4_005_000).kind, 'none')
})

test('returning from the focus panel preserves the running timer and reopening the same task continues uninterrupted', () => {
  withMockStorage((entries) => {
    focusTarget.activateFocusTarget(null, { id: 'task-a', title: '编写方案' }, true)
    const started = timerState.createRunningSnapshot('task-a', 'focus', 1500, 5_000_000)
    entries.set(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY, JSON.stringify(started))

    // User clicks "返回" while focus timer is running
    const dismissed = focusTarget.dismissFocusPanel({ id: 'task-a', title: '编写方案' })
    assert.deepEqual(dismissed, { id: 'task-a', title: '编写方案', open: false })
    assert.deepEqual(focusTarget.readStoredFocusState(), { id: 'task-a', title: '编写方案', open: false })

    // Running timer snapshot must remain intact while browsing task list
    const whileInList = timerState.restoreSnapshot(
      entries.get(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY) ?? null,
      'task-a',
      5_020_000,
    )
    assert.equal(whileInList.kind, 'running')
    assert.equal(whileInList.snapshot.secondsLeft, 1480)

    // User clicks "专注" on the same task 15s later to re-enter the focus panel
    const reopened = focusTarget.activateFocusTarget('task-a', { id: 'task-a', title: '编写方案' }, false)
    assert.deepEqual(reopened, { id: 'task-a', title: '编写方案', open: true })

    const afterReopen = timerState.restoreSnapshot(
      entries.get(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY) ?? null,
      'task-a',
      5_035_000,
    )
    assert.equal(afterReopen.kind, 'running')
    assert.equal(afterReopen.snapshot.secondsLeft, 1465)
    assert.equal(afterReopen.snapshot.deadlineAt, started.deadlineAt)
  })
})

test('switching focus to another task or terminating the focused task clears the timer snapshot', () => {
  withMockStorage((entries) => {
    focusTarget.activateFocusTarget(null, { id: 'task-a', title: '任务 A' }, true)
    const started = timerState.createRunningSnapshot('task-a', 'focus', 1500, 6_000_000)
    entries.set(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY, JSON.stringify(started))
    focusTarget.dismissFocusPanel({ id: 'task-a', title: '任务 A' })

    // Completing/deleting an unrelated task-b must not interrupt task-a
    assert.equal(focusTarget.terminateFocusTarget('task-a', 'task-b'), false)
    assert.equal(entries.has(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY), true)

    // Switching focus to task-b replaces task-a's snapshot
    focusTarget.activateFocusTarget('task-a', { id: 'task-b', title: '任务 B' }, false)
    assert.equal(entries.has(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY), false)
    assert.deepEqual(focusTarget.readStoredFocusState(), { id: 'task-b', title: '任务 B', open: true })

    // Terminating task-b clears both target and timer snapshot
    entries.set(
      timerState.TASK_LIBRARY_TIMER_STORAGE_KEY,
      JSON.stringify(timerState.createRunningSnapshot('task-b', 'focus', 1500, 6_100_000)),
    )
    assert.equal(focusTarget.terminateFocusTarget('task-b', 'task-b'), true)
    assert.equal(focusTarget.readStoredFocusState(), null)
    assert.equal(entries.has(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY), false)
  })
})

test('pauseStoredTimerSnapshot freezes running snapshots only for the matching task', () => {
  withMockStorage((entries) => {
    const running = timerState.createRunningSnapshot('task-a', 'focus', 1500, 7_000_000)
    entries.set(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY, JSON.stringify(running))

    // Unrelated task must not pause task-a's snapshot
    assert.equal(timerState.pauseStoredTimerSnapshot('task-b', 7_010_000), null)
    assert.equal(
      timerState.restoreSnapshot(entries.get(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY) ?? null, 'task-a', 7_010_000).kind,
      'running',
    )

    // Matching task pauses snapshot at remaining time
    const paused = timerState.pauseStoredTimerSnapshot('task-a', 7_012_000)
    assert.deepEqual(paused, {
      taskId: 'task-a',
      mode: 'focus',
      secondsLeft: 1488,
      running: false,
      deadlineAt: null,
    })
    const afterRestore = timerState.restoreSnapshot(
      entries.get(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY) ?? null,
      'task-a',
      7_500_000,
    )
    assert.equal(afterRestore.kind, 'paused')
    assert.equal(afterRestore.snapshot.secondsLeft, 1488)

    // Expired snapshots are left for completion claim rather than overwritten as 00:00 paused
    const expiredRunning = timerState.createRunningSnapshot('task-a', 'focus', 10, 8_000_000)
    entries.set(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY, JSON.stringify(expiredRunning))
    assert.equal(timerState.pauseStoredTimerSnapshot('task-a', 8_020_000), null)
    assert.equal(
      timerState.restoreSnapshot(entries.get(timerState.TASK_LIBRARY_TIMER_STORAGE_KEY) ?? null, 'task-a', 8_020_000).kind,
      'expired',
    )
  })
})

test('shouldAutoStartAfterRestore starts fresh or paused timers on explicit focus entry without breaking reload or expiry', () => {
  assert.equal(timerState.shouldAutoStartAfterRestore(true, 'none', false), true)
  assert.equal(timerState.shouldAutoStartAfterRestore(true, 'paused', false), true)
  assert.equal(timerState.shouldAutoStartAfterRestore(true, 'running', true), false)
  assert.equal(timerState.shouldAutoStartAfterRestore(true, 'expired', false), false)
  assert.equal(timerState.shouldAutoStartAfterRestore(false, 'none', false), false)
  assert.equal(timerState.shouldAutoStartAfterRestore(false, 'paused', false), false)
})

test.after(async () => {
  delete globalThis.window
})
