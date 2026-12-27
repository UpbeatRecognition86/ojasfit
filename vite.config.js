import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Files from public/ the app needs offline, next to everything the build makes.
const STATIC = ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'audio/manifest.json', 'video/manifest.json', 'privacy.html', 'delete-account.html']

// Writes the list of this release's files into sw.js, so the app works offline from its second opening.
const offline = () => ({
  name: 'ojasfit-offline',
  apply: 'build',
  writeBundle({ dir }, bundle) {
    const files = [...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map')), ...STATIC]
    const entry = Object.values(bundle).find((c) => c.isEntry).fileName
    const sw = readFileSync('public/sw.js', 'utf8')
    const hash = createHash('sha256').update(sw)
    for (const f of ['index.html', ...files]) hash.update(f).update(readFileSync(join(dir, f)))
    const build = JSON.stringify({ version: hash.digest('hex').slice(0, 10), entry, files })
    const out = sw.replace(/^const BUILD = .*\/\/ @build$/m, () => `const BUILD = ${build}`)
    if (out === sw) this.error('public/sw.js has no "@build" line to fill in')
    writeFileSync(join(dir, 'sw.js'), out)
  },
})

export default defineConfig({
  plugins: [react(), offline()],
  base: './',
  build: { outDir: 'dist', sourcemap: false },
  server: { host: '0.0.0.0', port: 5174 },
})
