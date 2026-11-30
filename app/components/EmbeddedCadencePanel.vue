<script setup lang="ts">
import CadenceWorkspace from '../cadence/components/CadenceWorkspace.vue'
import type { FocusRoundCompletePayload } from '../cadence/composables/useCadenceWorkspace'
import { ensureShadowTask } from '../composables/useLibraryCadenceLinks'
import { useTaskWriter } from '../composables/useTaskWriter'

const props = defineProps<{
  libraryTaskId: string
  libraryTaskTitle: string
}>()

const emit = defineEmits<{
  close: []
}>()

const { updateTask } = useTaskWriter()
const ready = ref(false)
const tomatoTaskId = ref<string | null>(null)

onMounted(async () => {
  tomatoTaskId.value = await ensureShadowTask(props.libraryTaskId, props.libraryTaskTitle)
  ready.value = true
})

async function onFocusRoundComplete(payload: FocusRoundCompletePayload) {
  if (payload.mode !== 'focus') return
  try {
    await updateTask(props.libraryTaskId, {
      message: `完成第 ${payload.completedRounds} 轮专注（${payload.durationMinutes} 分钟）`,
    })
  } catch (e) {
    console.error('Failed to sync focus round to task library', e)
  }
}
</script>

<template>
  <section class="cadence-panel">
    <header class="cadence-panel-head">
      <div>
        <h2 class="cadence-panel-title">番茄节律 · {{ libraryTaskTitle }}</h2>
        <p class="cadence-panel-meta">任务编号 {{ libraryTaskId }}</p>
      </div>
      <button type="button" class="btn" @click="emit('close')">收起节律</button>
    </header>
    <ClientOnly>
      <CadenceWorkspace
        v-if="ready && tomatoTaskId"
        embedded
        :show-sidebar="false"
        :manage-document-theme="false"
        :enable-document-title="false"
        storage-prefix="task_library_"
        initial-section="timer"
        :initial-active-task-id="tomatoTaskId"
        hide-quick-new-task
        hide-task-add-form
        :on-focus-round-complete="onFocusRoundComplete"
      />
      <p v-else class="state">正在准备节律工作台…</p>
    </ClientOnly>
  </section>
</template>

<style scoped>
.cadence-panel {
  margin-top: 1rem;
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  background: var(--card);
}

.cadence-panel-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.65rem 1rem;
  border-bottom: 1px solid var(--border);
}

.cadence-panel-title {
  margin: 0;
  font-size: 1rem;
}

.cadence-panel-meta {
  margin: 0.15rem 0 0;
  font-size: 0.8rem;
  color: var(--muted);
}

.btn {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  border-radius: 8px;
  padding: 0.35rem 0.75rem;
  cursor: pointer;
}

.state {
  padding: 1rem;
  color: var(--muted);
}
</style>