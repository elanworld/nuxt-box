import assert from 'node:assert/strict'
import test from 'node:test'

const timerState = await import('../app/cadence/utils/timerPersistence.ts')

const durations = { focus: 25, shortBreak: 5, longBreak: 15 }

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
  const entries = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, value),
      removeItem: (key) => entries.delete(key),
    },
  }
  assert.equal(timerState.claimTimerCompletion('timer', 'task-a', 3_060_000), true)
  assert.equal(timerState.claimTimerCompletion('timer', 'task-a', 3_060_000), false)
  assert.equal(timerState.claimTimerCompletion('timer', 'task-a', 4_060_000), true)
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

test('explicit close removes the saved active timer', () => {
  const entries = new Map([['task_library_active_timer_v1', 'saved']])
  globalThis.window = { localStorage: { removeItem: (key) => entries.delete(key) } }
  timerState.clearTimerSnapshot('task_library_active_timer_v1')
  assert.equal(entries.has('task_library_active_timer_v1'), false)
  delete globalThis.window
})

test.after(async () => {
  delete globalThis.window
})
