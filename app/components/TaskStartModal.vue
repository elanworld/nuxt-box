<script setup lang="ts">
defineProps<{
  open: boolean
  taskTitle: string
  busy?: boolean
}>()

const emit = defineEmits<{
  close: []
  libraryOnly: []
  tomato: []
}>()
</script>

<template>
  <div v-if="open" class="start-modal-overlay" role="presentation" @click.self="emit('close')">
    <div class="start-modal" role="dialog" aria-labelledby="start-modal-title">
      <h2 id="start-modal-title" class="start-modal-title">开始任务</h2>
      <p class="start-modal-desc">{{ taskTitle }}</p>
      <div class="start-modal-actions">
        <button type="button" class="btn" :disabled="busy" @click="emit('libraryOnly')">仅在任务库开始</button>
        <button type="button" class="primary-btn" :disabled="busy" @click="emit('tomato')">用番茄节律专注</button>
        <button type="button" class="btn ghost" :disabled="busy" @click="emit('close')">取消</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.start-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgb(15 20 25 / 55%);
}

.start-modal {
  width: min(100%, 26rem);
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1.25rem;
  display: grid;
  gap: 0.75rem;
}

.start-modal-title {
  margin: 0;
  font-size: 1.1rem;
}

.start-modal-desc {
  margin: 0;
  color: var(--muted);
  font-size: 0.92rem;
}

.start-modal-actions {
  display: grid;
  gap: 0.5rem;
  margin-top: 0.25rem;
}

.btn {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  border-radius: 8px;
  padding: 0.45rem 0.75rem;
  cursor: pointer;
}

.btn.ghost {
  color: var(--muted);
}

.primary-btn {
  border: 1px solid var(--accent);
  background: var(--accent);
  color: #fff;
  border-radius: 8px;
  padding: 0.45rem 0.75rem;
  cursor: pointer;
}

.primary-btn:disabled,
.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>