<script setup lang="ts">
import { Moon, Sun, Timer } from 'lucide-vue-next'
import { readStoredFocusState } from './cadence/utils/timerPersistence'
import { useTomatoEnabled } from './composables/useTomatoEnabled'
import { useCadenceFocusState } from './composables/useCadenceFocusState'

useHead({ title: '任务库' })

const route = useRoute()
const { enabled: tomatoEnabled, setEnabled } = useTomatoEnabled()
const {
  cadenceTarget,
  cadenceTargetStatus,
  inFocus,
  setCadenceTarget,
  hideCadencePanel,
  restoreCadenceTarget,
  clearCadenceTarget,
} = useCadenceFocusState()
const requestFetch = useRequestFetch()

const showCadencePanel = computed(() => tomatoEnabled.value && inFocus.value)
const isDark = ref(false)

function applyTheme(dark: boolean) {
  isDark.value = dark
  if (!import.meta.client) return
  document.documentElement.classList.toggle('dark', dark)
  try {
    window.localStorage.setItem('task_library_theme', dark ? 'dark' : 'light')
  } catch {
    // Ignore storage quota errors
  }
}

function toggleTheme() {
  applyTheme(!isDark.value)
}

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
  try {
    const savedTheme = window.localStorage.getItem('task_library_theme')
    if (savedTheme === 'dark' || savedTheme === 'light') {
      applyTheme(savedTheme === 'dark')
    } else {
      applyTheme(false)
    }
  } catch {
    applyTheme(false)
  }
  if (tomatoEnabled.value) void ensureSavedCadenceTarget()
})
</script>

<template>
  <div class="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
    <!-- Top Bar: single-row three-zone contract -->
    <header
      class="sticky top-0 z-30 h-15 border-b border-slate-200/90 dark:border-slate-800/90 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md"
    >
      <div class="max-w-5xl mx-auto h-full px-4 sm:px-8 flex items-center justify-between gap-6">
        <!-- Left Zone: Brand wordmark + hairline divider + navigation -->
        <div class="flex items-center gap-5 min-w-0">
          <NuxtLink
            to="/"
            class="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded"
            @click="hideCadencePanel"
          >
            任务库
          </NuxtLink>

          <span
            aria-hidden="true"
            class="hidden sm:block h-4 w-px bg-slate-200 dark:bg-slate-800 shrink-0"
          />

          <nav aria-label="主导航" class="hidden sm:flex items-center gap-5 text-sm font-medium">
            <NuxtLink
              to="/"
              class="transition-colors whitespace-nowrap shrink-0 py-1"
              :class="
                !showCadencePanel && route.path === '/'
                  ? 'text-slate-900 dark:text-slate-100 border-b-2 border-blue-600 dark:border-blue-500'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              "
              @click="hideCadencePanel"
            >
              任务列表
            </NuxtLink>
            <button
              v-if="tomatoEnabled && cadenceTarget"
              type="button"
              class="inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer"
              :class="
                showCadencePanel
                  ? 'text-slate-900 dark:text-slate-100 border-b-2 border-blue-600 dark:border-blue-500'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              "
              @click="setCadenceTarget({ ...cadenceTarget, status: cadenceTargetStatus ?? undefined }, false, { autoStart: true })"
            >
              <Timer class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>当前专注</span>
            </button>
          </nav>
        </div>

        <!-- Right Zone: Compact workspace controls -->
        <div class="flex items-center gap-4 shrink-0">
          <label
            v-if="!showCadencePanel"
            class="inline-flex items-center gap-2.5 cursor-pointer select-none text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors whitespace-nowrap"
          >
            <input
              type="checkbox"
              class="sr-only peer"
              :checked="tomatoEnabled"
              aria-label="接入番茄节律网页"
              @change="onToggleTomato"
            />
            <span
              aria-hidden="true"
              class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-slate-200 dark:bg-slate-700 transition-colors duration-150 peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-600/40 after:content-[''] after:absolute after:left-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-xs after:transition-transform after:duration-150 peer-checked:after:translate-x-4"
            />
            <span>{{ tomatoEnabled ? '已接入节律' : '仅任务库' }}</span>
          </label>

          <button
            type="button"
            :aria-label="isDark ? '切换到浅色模式' : '切换到深色模式'"
            class="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40"
            @click="toggleTheme"
          >
            <Sun v-if="isDark" class="w-4 h-4" aria-hidden="true" />
            <Moon v-else class="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>

    <main class="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-8">
      <section v-if="tomatoEnabled && cadenceTarget" v-show="showCadencePanel">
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