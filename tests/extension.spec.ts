import {
  test,
  expect,
  chromium,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import { mkdtemp, rm, readFile, writeFile, cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { unzipSync } from 'fflate'

let root: string
let context: BrowserContext
let page: Page
let origin: string
async function launch() {
  const unpacked = join(root, 'extension')
  context = await chromium.launchPersistentContext(join(root, 'profile'), {
    executablePath: process.env.TABDECK_CHROME,
    channel: 'chromium',
    headless: !process.env.TABDECK_HEADED,
    viewport: { width: 1440, height: 1000 },
    args: [
      '--disable-extensions-except=' + unpacked,
      '--load-extension=' + unpacked,
    ],
  })
  const worker =
    context
      .serviceWorkers()
      .find((w) => w.url().startsWith('chrome-extension://')) ??
    (await context.waitForEvent('serviceworker', (w) =>
      w.url().startsWith('chrome-extension://'),
    ))
  origin = 'chrome-extension://' + new URL(worker.url()).host
  page = await context.newPage()
  await page.goto(origin + '/index.html')
}
test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'tabdeck-e2e-'))
  await cp(resolve('dist'), join(root, 'extension'), { recursive: true })
  if (
    test.info().title.startsWith('real Chrome bookmark') ||
    test.info().title.startsWith('live holiday')
  ) {
    const path = join(root, 'extension', 'manifest.json')
    const manifest = JSON.parse(await readFile(path, 'utf8'))
    manifest.permissions.push('bookmarks')
    manifest.optional_permissions = manifest.optional_permissions.filter(
      (p: string) => p !== 'bookmarks',
    )
    manifest.host_permissions = ['https://date.nager.at/*']
    manifest.optional_host_permissions =
      manifest.optional_host_permissions.filter(
        (p: string) => p !== 'https://date.nager.at/*',
      )
    await writeFile(path, JSON.stringify(manifest))
  }
  await launch()
})
test.afterEach(async () => {
  await context?.close()
  await rm(root, { recursive: true, force: true })
})

test('new tab override, offline gallery and Chrome bookmarks', async () => {
  const tab = await context.newPage()
  await tab.goto('chrome://newtab/')
  await expect(tab.getByRole('heading', { name: 'Workspace' })).toBeVisible()
  await tab.close()
  await context.setOffline(true)
  await expect
    .poll(() =>
      page
        .locator('.tile img')
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  await context.setOffline(false)
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Allow Chrome bookmarks' }),
  ).toBeVisible()
  const worker = context.serviceWorkers()[0]
  // The extension still needs a real optional permission. Puppeteer/CDP cannot answer native permission bubbles in headless mode.
  const authorized = await worker.evaluate(() =>
    chrome.permissions.contains({ permissions: ['bookmarks'] }),
  )
  expect(authorized).toBe(false)
})

test('notes, independent panels, user images, backups and browser restart/update', async () => {
  await page.getByRole('button', { name: 'Notes', exact: true }).click()
  await page.getByRole('button', { name: 'New note', exact: true }).click()
  await page.getByLabel('Title', { exact: true }).fill('Research')
  await page
    .getByLabel('Text', { exact: true })
    .fill('A uniquely searchable sentence')
  await page.getByRole('button', { name: 'Save note' }).click()
  await page
    .getByRole('combobox', { name: 'Search workspace' })
    .fill('uniquely searchable')
  await expect(page.getByRole('option', { name: /Research/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Hide Calendar' }).click()
  await expect(page.getByRole('complementary', { name: 'Notes' })).toBeVisible()
  await expect(
    page.getByRole('complementary', { name: 'Calendar' }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Tiles only' }).click()
  await expect(page.getByRole('complementary', { name: 'Notes' })).toHaveCount(
    0,
  )
  await page.getByRole('button', { name: 'Show panels' }).click()
  await expect(page.getByRole('complementary', { name: 'Notes' })).toBeVisible()
  await page.getByRole('button', { name: '+ Tile' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Offline image')
  await page.getByLabel('URL', { exact: true }).fill('https://example.org/')
  const upload = join(root, 'temporary-upload.png')
  await cp(resolve('public/icon.png'), upload)
  await page.getByLabel('Choose or drop an image').setInputFiles(upload)
  await expect
    .poll(() =>
      page
        .locator('dialog .picture img')
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Save tile' }).click()
  await expect(
    page.getByRole('button', { name: 'Offline image', exact: true }),
  ).toBeVisible()
  await rm(upload)
  const openTransfer = () =>
    page.getByRole('button', { name: 'Import & backup' }).click()
  await openTransfer()
  await page.getByLabel('Include notes').check()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup ZIP' }).click()
  const path = join(root, 'workspace.zip')
  await (await download).saveAs(path)
  expect(
    Object.keys(unzipSync(await readFile(path))).some((name) =>
      name.startsWith('images/'),
    ),
  ).toBe(true)
  const templateDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export appearance template' }).click()
  const templatePath = join(root, 'template.json')
  await (await templateDownload).saveAs(templatePath)
  const template = await readFile(templatePath, 'utf8')
  for (const value of [
    'example.org',
    'Research',
    'Offline image',
    'github.webp',
    'token',
  ])
    expect(template).not.toContain(value)
  await page.getByLabel('Backup or nightTab file').setInputFiles({
    name: 'corrupt.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('invalid'),
  })
  await expect(page.getByRole('alert')).toContainText('Transfer failed')
  await expect(
    page.getByRole('button', { name: 'Restore and replace workspace' }),
  ).toHaveCount(0)
  await page.getByLabel('Backup or nightTab file').setInputFiles(path)
  await page
    .getByRole('button', { name: 'Restore and replace workspace' })
    .click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Offline image', exact: true }),
  ).toBeVisible()
  await context.close()
  const manifestPath = join(root, 'extension', 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  await writeFile(
    manifestPath,
    JSON.stringify({ ...manifest, version: '1.0.1' }),
  )
  await launch()
  await context.setOffline(true)
  await expect(
    page.getByRole('complementary', { name: 'Notes' }),
  ).toContainText('Research')
  await expect
    .poll(() =>
      page
        .getByRole('button', { name: 'Offline image', exact: true })
        .locator('img')
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  await expect(
    page.getByRole('complementary', { name: 'Calendar' }),
  ).toHaveCount(0)
})
test('screenshots from release build', async () => {
  await expect(page.getByRole('heading', { name: 'Workspace' })).toBeVisible()
  await page
    .locator('.tile img')
    .last()
    .evaluate((img: HTMLImageElement) => img.decode())
  if (process.env.TABDECK_SCREENSHOTS)
    await page.screenshot({
      path: 'docs/workspace.png',
      animations: 'disabled',
    })
  await page.getByRole('button', { name: 'Customize' }).click()
  await page.getByRole('button', { name: 'GitHub', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  if (process.env.TABDECK_SCREENSHOTS)
    await page.screenshot({ path: 'docs/editor.png', animations: 'disabled' })
})

test('real Chrome bookmark tree with permission granted in the isolated test package', async () => {
  const worker = context
    .serviceWorkers()
    .find((w) => w.url().startsWith(origin))!
  const folderId = await worker.evaluate(async () => {
    const folder = await chrome.bookmarks.create({
      title: 'TabDeck fixture folder',
    })
    await chrome.bookmarks.create({
      parentId: folder.id,
      title: 'Bookmark from Chrome',
      url: 'https://example.net/tabdeck-fixture',
    })
    return folder.id
  })
  await page.getByRole('button', { name: 'Bookmarks', exact: true }).click()
  const bookmarks = page.getByRole('complementary', { name: 'Bookmarks' })
  await bookmarks
    .getByPlaceholder('Search bookmarks')
    .fill('Bookmark from Chrome')
  await expect(
    bookmarks.getByRole('link', { name: 'Bookmark from Chrome' }),
  ).toHaveAttribute('href', 'https://example.net/tabdeck-fixture')
  await page
    .getByRole('combobox', { name: 'Search workspace' })
    .fill('tabdeck-fixture')
  await expect(
    page.getByRole('option', { name: /Bookmark from Chrome/ }),
  ).toBeVisible()
  await worker.evaluate((id) => chrome.bookmarks.removeTree(id), folderId)
  await expect(
    page.getByRole('option', { name: /Bookmark from Chrome/ }),
  ).toHaveCount(0)
})
test('live holiday responses for Latvia and Estonia appear together offline', async () => {
  test.skip(!process.env.TABDECK_LIVE_HOLIDAYS, 'External smoke test')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Calendar', exact: true }).click()
  for (const country of ['LV', 'EE']) {
    await dialog.getByLabel('Two-letter country code').fill(country)
    await dialog.getByRole('button', { name: 'Add country' }).click()
  }
  await dialog.getByLabel('From', { exact: true }).fill('2026-01-01')
  await dialog.getByLabel('Through', { exact: true }).fill('2026-12-31')
  await dialog.getByRole('button', { name: 'Fetch Nager.Date' }).click()
  await expect(dialog.getByText(/EE 2026, LV 2026/)).toBeVisible({
    timeout: 30000,
  })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await context.setOffline(true)
  await page.getByRole('button', { name: /Open calendar/ }).click()
  await page.getByLabel('Calendar date').fill('2026-12-25')
  await page.getByLabel('View', { exact: true }).selectOption('day')
  await expect(page.getByRole('dialog').locator('.agenda')).toContainText(
    'Nager.Date · EE',
  )
  await expect(page.getByRole('dialog').locator('.agenda')).toContainText(
    'Nager.Date · LV',
  )
})

test('nightTab import preview, replacement and recovery with a fixture', async () => {
  const legacy = {
    nightTab: true,
    bookmark: [
      {
        name: { text: 'Demo group' },
        items: [
          {
            url: 'https://example.com/tabdeck',
            display: {
              name: { text: 'Imported link', show: false },
              visual: {
                image: {
                  url: 'https://a-zcare.github.io/browser-bookmarks/github.png',
                },
              },
            },
          },
          {
            url: 'https://example.net/',
            background: {
              show: true,
              image: { url: 'https://example.net/photo.png' },
            },
          },
        ],
      },
    ],
  }
  const open = () =>
    page.getByRole('button', { name: 'Import & backup' }).click()
  await open()
  await page.getByLabel('Backup or nightTab file').setInputFiles({
    name: 'nightTab.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(legacy)),
  })
  await expect(page.getByText('Manual fixes: 1')).toBeVisible()
  await expect(
    page
      .getByRole('dialog')
      .getByText('Imported link · https://example.com/tabdeck'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Replace tiles and groups' }).click()
  await expect(
    page.getByRole('button', { name: 'GitHub', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Imported link' }).locator('img'),
  ).toHaveAttribute('src', 'gallery/github.webp')
  await open()
  await page.getByRole('button', { name: 'Restore recovery point' }).click()
  await expect(
    page.getByRole('button', { name: 'GitHub', exact: true }),
  ).toBeVisible()
})
test('editor cancellation, group movement and localized keyboard commands', async () => {
  await page.getByRole('button', { name: 'Customize' }).click()
  await page.getByRole('button', { name: 'Add group' }).click()
  await page.getByLabel('Name', { exact: true }).fill('New group')
  await page.getByRole('button', { name: 'Save group' }).click()
  await page.getByRole('button', { name: 'GitHub', exact: true }).click()
  await page
    .getByLabel('Group', { exact: true })
    .selectOption({ label: 'New group' })
  await page.getByLabel('Label position').selectOption('hidden')
  await page.getByRole('button', { name: 'Save tile' }).click()
  const newGroup = page
    .locator('section.group')
    .filter({ has: page.getByRole('heading', { name: 'New group' }) })
  await expect(
    newGroup
      .getByRole('button', { name: 'GitHub', exact: true })
      .locator('.cover'),
  ).toHaveClass(/label-hidden/)
  const dropZone = page.locator('.drop-zone')
  await dropZone.scrollIntoViewIfNeeded()
  await newGroup
    .getByRole('button', { name: 'GitHub', exact: true })
    .dragTo(dropZone)
  const standalone = page
    .locator('.workspace > .tile-wrap')
    .getByRole('button', { name: 'GitHub', exact: true })
  await expect(standalone.locator('.cover')).toHaveClass(/label-hidden/)
  await page.getByRole('button', { name: 'Cancel editing' }).click()
  await expect(newGroup).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Language', { exact: true }).selectOption('ru')
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await page.getByRole('heading', { name: 'Рабочее пространство' }).click()
  await page.keyboard.press('/')
  const search = page.getByRole('combobox', {
    name: 'Поиск по рабочему пространству',
  })
  await expect(search).toBeFocused()
  await search.fill('>новая заметка')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Заметка' })).toBeVisible()
})
