import { chromium } from '@playwright/test'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const out = resolve('docs/top-deck')
await mkdir(out, { recursive: true })
const root = join(tmpdir(), 'top-deck-settings-shots-' + Date.now())
const ext = join(root, 'extension')
await cp(resolve('dist'), ext, { recursive: true })
const manifestPath = join(ext, 'manifest.json')
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
manifest.permissions.push('bookmarks')
manifest.optional_permissions = manifest.optional_permissions.filter((permission) => permission !== 'bookmarks')
await writeFile(manifestPath, JSON.stringify(manifest))
const context = await chromium.launchPersistentContext(join(root, 'profile'), {
  executablePath: process.env.TABDECK_CHROME,
  headless: true,
  viewport: { width: 1440, height: 960 },
  args: ['--no-sandbox', '--disable-extensions-except=' + ext, '--load-extension=' + ext],
})
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  const origin = 'chrome-extension://' + new URL(worker.url()).host
  const page = await context.newPage()
  await page.goto(origin + '/index.html')
  await page.waitForSelector('.workspace .tile')
  await page.getByRole('button', { name: 'Skip setup' }).click()

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.screenshot({ path: join(out, 'settings-layout-en.png'), fullPage: true })
  await page.getByRole('button', { name: 'General', exact: true }).click()
  await page.getByLabel('Language').selectOption('ru')
  await page.getByRole('button', { name: 'Общие', exact: true }).waitFor()
  await page.screenshot({ path: join(out, 'settings-general-ru.png'), fullPage: true })
  await page.setViewportSize({ width: 420, height: 860 })
  await page.screenshot({ path: join(out, 'settings-narrow-ru.png'), fullPage: true })
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
} finally {
  await context.close()
}
