import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Writes the build's file list into dist/sw.js so the service worker can cache the whole app shell (hashed scripts,
// styles, fonts, icons) on first visit. The version is a hash of that list, so every release gets a fresh cache.
function precacheManifest() {
  let outDir = 'dist', publicDir = 'public'
  let files = []
  return {
    name: 'paddle-planner-precache',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); publicDir = config.publicDir },
    generateBundle(_, bundle) { files = Object.keys(bundle) },
    closeBundle() {
      const sw = resolve(outDir, 'sw.js')
      if (!existsSync(sw)) return
      const extra = existsSync(publicDir) ? readdirSync(publicDir).filter(name => name !== 'sw.js') : []
      const list = ['./', ...new Set([...files, ...extra].filter(name => !name.endsWith('.map')).map(name => `./${name}`))]
      const version = createHash('sha256').update(list.join('\n') + readFileSync(resolve(outDir, 'index.html'))).digest('hex').slice(0, 12)
      const source = readFileSync(sw, 'utf8').replace('__PP_VERSION__', version).replace('self.__PP_PRECACHE__', JSON.stringify(list))
      writeFileSync(sw, source)
    },
  }
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
  base: './',
})
