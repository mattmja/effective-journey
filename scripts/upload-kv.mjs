// Uploads dist/ to the ASSETS_KV namespace (keys = URL paths, content type in metadata).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { extname, join } from 'node:path'

const config = readFileSync('wrangler.kv.jsonc', 'utf8')
const nsId = config.match(/"ASSETS_KV", "id": "([0-9a-f]+)"/)?.[1]
if (!nsId) throw new Error('KV namespace id not found in wrangler.kv.jsonc')

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' }
const entries = []
const walk = (dir, base = '') => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) walk(p, `${base}/${f}`)
    else if (f !== '_headers') entries.push({ key: `${base}/${f}`, value: readFileSync(p).toString('base64'), base64: true, metadata: { type: TYPES[extname(f)] ?? 'application/octet-stream' } })
  }
}
walk('dist')
writeFileSync('.kv-upload.json', JSON.stringify(entries))
try {
  execFileSync('npx', ['wrangler', 'kv', 'bulk', 'put', '.kv-upload.json', '--namespace-id', nsId, '--remote'], { stdio: 'inherit' })
} finally {
  execFileSync('rm', ['-f', '.kv-upload.json'])
}
console.log(`uploaded ${entries.length} files`)
