import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Files from public/ the app needs offline, next to everything the build makes.
const STATIC = ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'audio/manifest.json', 'video/manifest.json', 'privacy.html', 'delete-account.html']
// Built files only the public pages use: not stored for offline use.
const PUBLIC_PAGE = /^hi\/|landing-/

// Writes the list of this release's files into sw.js, so the app works offline from its second opening.
const offline = () => ({
  name: 'ojasfit-offline',
  apply: 'build',
  writeBundle({ dir }, bundle) {
    const files = [...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map') && !PUBLIC_PAGE.test(f)), ...STATIC]
    const page = readFileSync(join(dir, 'index.html'), 'utf8')
    const entry = Object.values(bundle).find((c) => c.isEntry && page.includes(c.fileName)).fileName
    const sw = readFileSync('public/sw.js', 'utf8')
    const hash = createHash('sha256').update(sw)
    for (const f of ['index.html', ...files]) hash.update(f).update(readFileSync(join(dir, f)))
    const build = JSON.stringify({ version: hash.digest('hex').slice(0, 10), entry, files })
    const out = sw.replace(/^const BUILD = .*\/\/ @build$/m, () => `const BUILD = ${build}`)
    if (out === sw) this.error('public/sw.js has no "@build" line to fill in')
    writeFileSync(join(dir, 'sw.js'), out)
  },
})

// The public pages, index.html and hi/index.html. Their shared styles and scripts live in landing/ and
// are written into the page, so it needs no other file to be drawn. In index.html the tags that load
// the app move into the gate: visitors who are only reading do not download it.
const inline = (f) => readFileSync(`landing/${f}`, 'utf8').replace(/^\s*\/\/.*\n/gm, '')
const landing = () => [
  {
    name: 'ojasfit-landing-parts',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html
        .replace('<!-- landing:gate -->', () => `<script>\n${inline('gate.js')}</script>`)
        .replace('<!-- landing:css -->', () => `<style>\n${readFileSync('landing/page.css', 'utf8')}</style>`)
        .replace('<!-- landing:js -->', () => `<script>\n${inline('page.js')}</script>`),
    },
  },
  {
    name: 'ojasfit-landing-gate',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const tags = []
        const out = html.replace(/[ \t]*(<script type="module"[^>]*src="[^"]*(?:assets\/|main\.jsx)[^>]*><\/script>|<link rel="(?:stylesheet|modulepreload)"[^>]*>)\n?/g, (_, tag) => { tags.push(tag); return '' })
        const gate = JSON.stringify(tags.join('')).replaceAll('</', '<\\/')
        return out.replace('__APP_TAGS__', () => gate)
      },
    },
  },
]

export default defineConfig({
  plugins: [react(), landing(), offline()],
  base: './',
  build: { outDir: 'dist', sourcemap: false, rollupOptions: { input: ['index.html', 'hi/index.html'] } },
  server: { host: '0.0.0.0', port: 5174 },
})
