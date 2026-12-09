<script setup lang="ts">
import { readStoredFocusState } from './cadence/utils/timerPersistence'
import { useTomatoEnabled } from './composables/useTomatoEnabled'
import { useCadenceFocusState } from './composables/useCadenceFocusState'

useHead({ title: '任务库' })

const { enabled: tomatoEnabled, setEnabled } = useTomatoEnabled()
const {
  cadenceTarget,
  inFocus,
  hideCadencePanel,
  restoreCadenceTarget,
  clearCadenceTarget,
} = useCadenceFocusState()
const requestFetch = useRequestFetch()

const showCadencePanel = computed(() => tomatoEnabled.value && inFocus.value)

let validatingSavedTarget = false

async function ensureSavedCadenceTarget() {
  if (!import.meta.client || !tomatoEnabled.value || validatingSavedTarget) return
  const saved = readStoredFocusState()
  if (!saved || cadenceTarget.value?.id === saved.id) return

  validatingSavedTarget = true
  try {
    const detail = await requestFetch<{ task?: { id: string; title: string; status: string } }>(
      `/api/tasks/${saved.id}`,
    )
    if (detail?.task) {
      restoreCadenceTarget([detail.task])
    } else {
      clearCadenceTarget(saved.id)
    }
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number; status?: number })?.statusCode
      ?? (err as { status?: number })?.status
    if (statusCode === 404) {
      clearCadenceTarget(saved.id)
    }
  } finally {
    validatingSavedTarget = false
  }
}

function onToggleTomato(event: Event) {
  const input = event.target as HTMLInputElement
  setEnabled(input.checked)
}

watch(tomatoEnabled, (enabled) => {
  if (enabled) void ensureSavedCadenceTarget()
})

onMounted(() => {
  if (tomatoEnabled.value) void ensureSavedCadenceTarget()
})
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <div class="app-header-left">
        <NuxtLink to="/" class="brand" @click="hideCadencePanel">任务库</NuxtLink>
        <p v-if="!showCadencePanel" class="subtitle">待办 / 已办 · 新建、编辑与进展历史</p>
      </div>
      <div v-if="!showCadencePanel" class="rhythm-settings" aria-label="节律设置">
        <span class="rhythm-settings-label">节律设置</span>
        <label class="toggle-row">
          <input
            class="toggle-input"
            type="checkbox"
            :checked="tomatoEnabled"
            aria-label="接入番茄节律网页"
            @change="onToggleTomato"
          />
          <span class="toggle-ui" aria-hidden="true" />
          <span class="toggle-text">{{ tomatoEnabled ? '已接入节律' : '仅任务库' }}</span>
        </label>
      </div>
    </header>
    <main>
      <section
        v-if="tomatoEnabled && cadenceTarget"
        v-show="showCadencePanel"
        class="cadence-host-panel"
      >
        <EmbeddedCadencePanel
          :key="cadenceTarget.id"
          :library-task-id="cadenceTarget.id"
          :library-task-title="cadenceTarget.title"
          :shortcuts-active="showCadencePanel"
          @close="hideCadencePanel"
        />
      </section>
      <div v-show="!showCadencePanel">
        <NuxtPage />
      </div>
    </main>
  </div>
</template>

<style>
:root {
  color-scheme: light dark;
  font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  line-height: 1.5;
  --bg: #0f1419;
  --card: #171d26;
  --border: #2a3441;
  --text: #e8eef4;
  --muted: #97a6b5;
  --accent: #3b9eff;
  --todo: #f0b429;
  --doing: #3b9eff;
  --paused: #c084fc;
  --done: #3dd68c;
  --cancelled: #9aa5b1;
  --priority-high: #f0b429;
}

@media (prefers-color-scheme: light) {
  :root {
    --bg: #f4f6f8;
    --card: #fff;
    --border: #d9e2ec;
    --text: #102a43;
    --muted: #627d98;
  }
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
}

a {
  color: var(--accent);
  text-decoration: none;
}

.app-shell {
  max-width: 960px;
  margin: 0 auto;
  padding: 1rem 1.25rem 2rem;
}

.cadence-host-panel {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1rem;
}

.app-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.app-header-left {
  min-width: 0;
}

.brand {
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--text);
}

.subtitle {
  margin: 0.25rem 0 0;
  color: var(--muted);
  font-size: 0.95rem;
}

.rhythm-settings {
  display: grid;
  gap: 0.25rem;
  justify-items: end;
  font-size: 0.85rem;
}

.rhythm-settings-label {
  color: var(--muted);
}

.toggle-row {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  user-select: none;
}

.toggle-input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-ui {
  width: 2.5rem;
  height: 1.35rem;
  border-radius: 999px;
  background: var(--border);
  position: relative;
  transition: background 0.15s ease;
}

.toggle-ui::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s ease;
}

.toggle-input:checked + .toggle-ui {
  background: var(--accent);
}

.toggle-input:checked + .toggle-ui::after {
  transform: translateX(1.1rem);
}

.toggle-text {
  color: var(--text);
  white-space: nowrap;
}

.badge[data-status='todo'] {
  color: var(--todo);
}
.badge[data-status='doing'] {
  color: var(--doing);
}
.badge[data-status='paused'] {
  color: var(--paused);
}
.badge[data-status='done'] {
  color: var(--done);
}
.badge[data-status='cancelled'] {
  color: var(--cancelled);
}

.status-note[data-status='todo'] {
  color: var(--todo);
}
.status-note[data-status='doing'] {
  color: var(--doing);
}
.status-note[data-status='paused'] {
  color: var(--paused);
}
.status-note[data-status='done'] {
  color: var(--done);
}
.status-note[data-status='cancelled'] {
  color: var(--cancelled);
}
</style>