import { readFile, writeFile } from 'node:fs/promises'
import { createHash, createPublicKey } from 'node:crypto'
const client = process.env.TABDECK_GOOGLE_CLIENT_ID
const publicKey = process.env.TABDECK_EXTENSION_KEY
if (
  !client ||
  !/^[\w-]+\.apps\.googleusercontent\.com$/.test(client) ||
  !publicKey
) {
  throw new Error(
    'Set TABDECK_GOOGLE_CLIENT_ID and TABDECK_EXTENSION_KEY (base64 DER public key).',
  )
}
const der = Buffer.from(publicKey, 'base64')
createPublicKey({ key: der, format: 'der', type: 'spki' })
const digest = createHash('sha256').update(der).digest('hex').slice(0, 32)
const id = [...digest]
  .map((x) => String.fromCharCode(97 + parseInt(x, 16)))
  .join('')
const path = 'dist/manifest.json'
const manifest = JSON.parse(await readFile(path, 'utf8'))
manifest.key = der.toString('base64')
manifest.oauth2 = {
  client_id: client,
  scopes: [
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events.readonly',
  ],
}
await writeFile(path, JSON.stringify(manifest, null, 2) + '\n')
console.log('Extension ID ' + id)
