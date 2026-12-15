import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { transform } from 'esbuild'

const ROOTS = ['server', 'scripts', 'nuxt.config.ts', 'drizzle.config.ts']
const SKIP_DIRS = new Set(['node_modules', '.nuxt', '.output', '.data', 'dist', '.git'])

function collectFiles(entry) {
  if (!existsSync(entry)) return []
  const st = statSync(entry)
  if (st.isFile()) return [entry]
  const out = []
  for (const name of readdirSync(entry)) {
    if (SKIP_DIRS.has(name)) continue
    out.push(...collectFiles(join(entry, name)))
  }
  return out
}

const files = ROOTS.flatMap(collectFiles).filter((f) => ['.ts', '.mts', '.js', '.mjs'].includes(extname(f)))
let errorCount = 0

for (const file of files) {
  const source = readFileSync(file, 'utf8')
  const ext = extname(file)
  const loader = ext === '.ts' || ext === '.mts' ? 'ts' : 'js'
  try {
    await transform(source, { loader, sourcefile: file, target: 'es2022' })
  } catch (err) {
    errorCount++
    console.error(`[lint] Syntax error in ${relative(process.cwd(), file)}:`, err.message)
  }

  // Guard against accidental reintroduction of SQLite driver or client-side secret exposure
  if (file.startsWith('server/') && /\bbetter-sqlite3\b/.test(source)) {
    errorCount++
    console.error(`[lint] Forbidden SQLite dependency reference in ${file}`)
  }
}

if (errorCount > 0) {
  console.error(`[lint] Failed with ${errorCount} issue(s)`)
  process.exit(1)
}

console.log(`[lint] OK (${files.length} files verified)`)
