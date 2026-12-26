import tailwindcss from '@tailwindcss/vite'

const DEFAULT_APP_BASE_URL = '/apps/nuxt-box/'
const DEFAULT_APP_ENTRY_URL = 'https://www.xianneng.top/apps/nuxt-box/'

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) {
    return DEFAULT_APP_BASE_URL
  }
  if (trimmed === '/') {
    return '/'
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  const collapsed = withLeading.replace(/\/+/g, '/')
  const normalized = collapsed.endsWith('/') ? collapsed : `${collapsed}/`
  if (normalized === '/task-library/') {
    return DEFAULT_APP_BASE_URL
  }
  return normalized
}

const appBaseUrl = normalizeBaseUrl(process.env.NUXT_APP_BASE_URL)
// Ensure Nitro dev/build runtimeConfig does not inherit stale /task-library/ from container env
if (process.env.NUXT_APP_BASE_URL?.trim().replace(/\/+$/, '') === '/task-library') {
  process.env.NUXT_APP_BASE_URL = DEFAULT_APP_BASE_URL
}

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  future: { compatibilityVersion: 4 },
  srcDir: 'app',
  css: ['~/assets/cadence.css'],
  devServer: {
    host: '0.0.0.0',
    port: 3000,
  },
  app: {
    baseURL: appBaseUrl,
    head: {
      title: '任务库',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Nuxt 4 + PostgreSQL 任务库与专注节律服务' },
        { property: 'og:title', content: '任务库' },
        { property: 'og:description', content: 'Nuxt 4 + PostgreSQL 任务库与专注节律服务' },
      ],
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
        },
      ],
    },
  },
  runtimeConfig: {
    databaseUrl: '',
    appEntryUrl: process.env.APP_ENTRY_URL || DEFAULT_APP_ENTRY_URL,
    gatewayJwtPublicKey: '',
    gatewayJwtAlgorithms: process.env.GATEWAY_JWT_ALGORITHMS || 'EdDSA',
    gatewayJwtIssuer: process.env.GATEWAY_JWT_ISSUER || 'https://www.xianneng.top',
    gatewayJwtAudience: process.env.GATEWAY_JWT_AUDIENCE || 'nuxt-box',
    public: {},
  },
  nitro: {
    experimental: {
      asyncContext: true,
    },
    preset: 'node-server',
    externals: {
      inline: ['drizzle-orm'],
      external: ['pg', '@electric-sql/pglite'],
    },
  },
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      exclude: ['pg', '@electric-sql/pglite'],
    },
  },
})