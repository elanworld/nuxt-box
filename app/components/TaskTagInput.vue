<script setup lang="ts">
import { Plus, X } from 'lucide-vue-next'

const tags = defineModel<string[]>({ required: true })
const draft = defineModel<string>('draft', { required: true })

function addTag() {
  const tag = draft.value.trim()
  if (tag && !tags.value.includes(tag)) {
    tags.value = [...tags.value, tag]
  }
  draft.value = ''
}

function onEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  addTag()
}
</script>

<template>
  <fieldset class="min-w-0 m-0 p-0 border-0 space-y-2">
    <legend class="text-xs font-medium text-slate-600 dark:text-slate-400 p-0">
      标签（选填）
    </legend>

    <ul v-if="tags.length" class="flex flex-wrap gap-1.5 list-none m-0 p-0" aria-label="已添加的标签">
      <li
        v-for="tag in tags"
        :key="tag"
        class="inline-flex items-center gap-1 max-w-full rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
      >
        <span class="break-all">#{{ tag }}</span>
        <button
          type="button"
          :aria-label="`移除标签 ${tag}`"
          class="inline-flex items-center justify-center rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          @click="tags = tags.filter((item) => item !== tag)"
        >
          <X class="w-3 h-3" aria-hidden="true" />
        </button>
      </li>
    </ul>

    <div class="flex items-center gap-2">
      <input
        v-model="draft"
        type="text"
        aria-label="输入标签"
        placeholder="输入标签后按回车添加"
        class="flex-1 min-w-0 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors"
        @keydown.enter="onEnter"
      />
      <button
        type="button"
        :disabled="!draft.trim()"
        class="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        @click="addTag"
      >
        <Plus class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>添加标签</span>
      </button>
    </div>
  </fieldset>
</template>
