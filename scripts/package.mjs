import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { createHash } from 'node:crypto'

const files = {}
async function collect(folder = 'dist', prefix = '') {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const name = prefix + entry.name
    const path = join(folder, entry.name)
    if (entry.isDirectory()) await collect(path, name + '/')
    else files[name] = new Uint8Array(await readFile(path))
  }
}
await collect()
const { version } = JSON.parse(Buffer.from(files['manifest.json']))
const archive = 'Top-Deck-' + version + '.zip'
await mkdir('release', { recursive: true })
const bytes = zipSync(files, { level: 6 })
await writeFile(join('release', archive), bytes)
await writeFile(
  join('release', archive + '.sha256'),
  createHash('sha256').update(bytes).digest('hex') + '  ' + archive + '\n',
)
console.log(join('release', archive))
