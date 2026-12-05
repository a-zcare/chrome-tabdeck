import {
  test,
  expect,
  chromium,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import { mkdtemp, rm, readFile, writeFile, cp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { unzipSync } from 'fflate'
import type { Deck } from '../src/model'

let root: string
let context: BrowserContext
let page: Page
let origin: string
async function launch(profileDirectory = 'profile') {
  const unpacked = join(root, 'extension')
  context = await chromium.launchPersistentContext(
    join(root, profileDirectory),
    {
      executablePath: process.env.TABDECK_CHROME,
      channel: 'chromium',
      headless: !process.env.TABDECK_HEADED,
      viewport: { width: 1440, height: 1000 },
      args: [
        '--disable-extensions-except=' + unpacked,
        '--load-extension=' + unpacked,
      ],
    },
  )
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
  root = await mkdtemp(join(process.env.TABDECK_TEST_TMP ?? tmpdir(), 'tabdeck-e2e-'))
  await cp(resolve(process.env.TABDECK_DIST ?? 'dist'), join(root, 'extension'), { recursive: true })
  if (
    test.info().title.startsWith('real Chrome bookmark') ||
    test.info().title.startsWith('live holiday') ||
    test.info().title.startsWith('save open tabs')
  ) {
    const path = join(root, 'extension', 'manifest.json')
    const manifest = JSON.parse(await readFile(path, 'utf8'))
    manifest.permissions.push('bookmarks')
    if (test.info().title.startsWith('save open tabs')) manifest.permissions.push('tabs')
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
async function menuAction(name: string) {
  await page.getByRole('button', { name: 'Workspace actions', exact: true }).click()
  await page.getByRole('group', { name: 'Workspace actions' }).getByRole('button', { name, exact: true }).click()
}
async function openSettings() {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Tiles & grid', exact: true })).toBeVisible()
}

async function openBackup(action: 'Export Top Deck' | 'Restore Top Deck') {
  await openSettings()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Backup', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings.getByRole('button', { name: action, exact: true }).click()
  await expect(page.getByRole('dialog', { name: action, exact: true })).toBeVisible()
}
async function closeBackup() {
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
}

test('settings preview, cancel, profile isolation, text scale and language persistence', async () => {
  const setup = page.getByRole('button', { name: 'Skip setup' })
  await expect.poll(async () => page.evaluate(async () => Boolean((await chrome.storage.local.get('deck')).deck))).toBe(true)
  if (await setup.isVisible().catch(() => false)) await setup.click()
  await page.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck') as any
    const home = structuredClone(deck.profiles[0])
    home.id = 'home-test'; home.name = 'Home test'; home.tileSizing.size = 'large'
    deck.profiles.push(home)
    await chrome.storage.local.set({ deck })
  })
  const baseline = await page.evaluate(async () => (await chrome.storage.local.get('deck') as any).deck.profiles.map((p: any) => [p.id, p.tileSizing.size]))
  await openSettings()
  await page.getByRole('group', { name: 'Tile size' }).getByRole('button', { name: 'Small' }).click()
  await expect(page.locator('.tile-sizing-preview')).toHaveCSS('--td-tile-width', '72px')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  let sizes = await page.evaluate(async () => (await chrome.storage.local.get('deck') as any).deck.profiles.map((p: any) => [p.id, p.tileSizing.size]))
  expect(sizes).toEqual(baseline)
  await openSettings()
  await page.getByRole('group', { name: 'Tile size' }).getByRole('button', { name: 'Small' }).click()
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByLabel('Text size').selectOption('xlarge')
  await page.getByLabel('Language').selectOption('ru')
  await page.getByRole('button', { name: 'Применить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Настройки', exact: true })).toBeVisible()
  await expect.poll(async () => page.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck') as any
    return [deck.preferences.textSize, deck.preferences.language, deck.profiles.find((p: any) => p.id === 'work').tileSizing.size]
  })).toEqual(['xlarge', 'ru', 'small'])
  await page.reload()
  const result = await page.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck') as any
    return { sizes: deck.profiles.map((p: any) => [p.id, p.tileSizing.size]), text: deck.preferences.textSize, lang: deck.preferences.language }
  })
  expect(result).toEqual({ sizes: baseline.map(([id, size]: [string, string]) => [id, id === 'work' ? 'small' : size]), text: 'xlarge', lang: 'ru' })
  expect(await page.locator('.app').getAttribute('data-text-size')).toBe('xlarge')
})

test('new tab override, offline gallery and Chrome bookmarks', async () => {
  const setup = page.getByRole('button', { name: 'Skip setup' })
  if (await setup.isVisible().catch(() => false)) await setup.click()
  const tab = await context.newPage()
  await tab.goto('chrome://newtab/')
  await expect(tab.getByRole('button', { name: 'GitHub', exact: true })).toBeVisible()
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
  await page.evaluate(async () => { const { deck } = await chrome.storage.local.get('deck'); (deck as any).profiles.find((p: any) => p.id === (deck as any).active).panels.find((p: any) => p.id === 'bookmarks').visible = true; await chrome.storage.local.set({ deck }) })
  await page.reload()
  await page.getByRole('button', { name: 'Allow Chrome bookmarks' }).waitFor()
  await expect(page.getByRole('button', { name: 'Allow Chrome bookmarks' })).toBeVisible()
  const worker = context.serviceWorkers()[0]
  // The extension still needs a real optional permission. Puppeteer/CDP cannot answer native permission bubbles in headless mode.
  const authorized = await worker.evaluate(() =>
    chrome.permissions.contains({ permissions: ['bookmarks'] }),
  )
  expect(authorized).toBe(false)
})

test('notes, independent panels, user images, backups and browser restart/update', async () => {
  const setup = page.getByRole('button', { name: 'Skip setup' })
  if (await setup.isVisible().catch(() => false)) await setup.click()
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await page.getByRole('switch', { name: 'Notes · Visible' }).click()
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
  await expect(page.getByRole('complementary', { name: 'Notes' })).toBeVisible()
  await expect(
    page.getByRole('complementary', { name: 'Calendar' }),
  ).toHaveCount(0)
  await menuAction('Tiles only')
  await expect(page.getByRole('complementary', { name: 'Notes' })).toHaveCount(
    0,
  )
  await menuAction('Show panels')
  await expect(page.getByRole('complementary', { name: 'Notes' })).toBeVisible()
  await page.getByRole('switch', { name: 'Calendar · Visible' }).click()
  await expect(page.getByRole('complementary', { name: 'Calendar' })).toBeVisible()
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
  await page.getByRole('button',{name:'Save edits'}).click();
  await expect(
    page.getByRole('button', { name: 'Offline image', exact: true }),
  ).toBeVisible()
  await rm(upload)
  await openBackup('Export Top Deck')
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
  await closeBackup()
  await openBackup('Restore Top Deck')
  await page.getByLabel('Top Deck backup file').setInputFiles({
    name: 'corrupt.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('invalid'),
  })
  await expect(page.getByRole('alert')).toContainText('Choose an intact Top Deck or TabDeck backup ZIP')
  await expect(
    page.getByRole('button', { name: 'Restore and replace workspace' }),
  ).toHaveCount(0)
  await page.getByLabel('Top Deck backup file').setInputFiles(path)
  await page
    .getByRole('button', { name: 'Restore and replace workspace' })
    .click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Workspace restored')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Offline image', exact: true }),
  ).toBeVisible()
  await context.close()
  await rm(join(root,'restore-profile'),{recursive:true,force:true})
  await launch('restore-profile')
  await page.getByRole('button',{name:'Skip setup'}).click()
  await openBackup('Restore Top Deck')
  await page.getByLabel('Top Deck backup file').setInputFiles(path)
  await page.getByRole('button',{name:'Restore and replace workspace'}).click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Workspace restored')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('button',{name:'Offline image',exact:true})).toBeVisible()
  await expect(page.getByRole('complementary',{name:'Notes'})).toContainText('Research')
  await context.setOffline(true)
  await expect.poll(()=>page.getByRole('button',{name:'Offline image',exact:true}).locator('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0)
  await context.setOffline(false)
  await context.close()
  const manifestPath = join(root, 'extension', 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  await writeFile(
    manifestPath,
    JSON.stringify({ ...manifest, version: '1.2.1' }),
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
  await expect(page.getByRole('complementary',{name:'Calendar'})).toBeVisible()
})
test('screenshots from release build', async () => {
  await expect(page.getByRole('button', { name: 'GitHub', exact: true })).toBeVisible()
  await page
    .locator('.tile img')
    .last()
    .evaluate((img: HTMLImageElement) => img.decode())
  if (process.env.TABDECK_SCREENSHOTS)
    await page.screenshot({
      path: 'docs/workspace.png',
      animations: 'disabled',
    })
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await page.getByRole('button', { name: 'GitHub', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  if (process.env.TABDECK_SCREENSHOTS)
    await page.screenshot({ path: 'docs/editor.png', animations: 'disabled' })
})

test('clean profile startup reaches visible tile and local search',async()=>{
  const started=Date.now();await page.reload();await expect(page.getByRole('button',{name:'GitHub',exact:true})).toBeVisible();const tileReady=Date.now()-started
  const search=page.getByRole('combobox',{name:'Search workspace'});const searchStarted=Date.now();await search.fill('GitHub');await expect(page.getByRole('option',{name:/GitHub/}).first()).toBeVisible();const searchReady=Date.now()-searchStarted
  console.log(`Clean profile reload to tile: ${tileReady} ms; local search to result: ${searchReady} ms`)
})

test('real Chrome bookmark tree with permission granted in the isolated test package', async () => {
  const setup = page.getByRole('button', { name: 'Skip setup' })
  if (await setup.isVisible().catch(() => false)) await setup.click()
  await page.evaluate(async () => { const { deck } = await chrome.storage.local.get('deck'); (deck as any).profiles.find((p: any) => p.id === (deck as any).active).panels.find((p: any) => p.id === 'bookmarks').visible = true; await chrome.storage.local.set({ deck }) })
  await page.reload()
  const worker = context
    .serviceWorkers()
    .find((w) => w.url().startsWith(origin))!
  const { folderId, parentTitle } = await worker.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree()
    const parent = root.children?.[0]
    if (!parent) throw new Error('Chrome did not initialize a bookmarks folder')
    const folder = await chrome.bookmarks.create({
      parentId: parent.id,
      title: 'TabDeck fixture folder',
    })
    await chrome.bookmarks.create({
      parentId: folder.id,
      title: 'Bookmark from Chrome',
      url: 'https://example.net/tabdeck-fixture',
    })
    return { folderId: folder.id, parentTitle: parent.title }
  })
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
  await page.keyboard.press('Escape')
  await bookmarks.getByPlaceholder('Search bookmarks').fill('')
  const parent = bookmarks.getByRole('button', { name: parentTitle, exact: true })
  if (await parent.getAttribute('aria-expanded') === 'false') await parent.click()
  const folder = bookmarks.getByRole('button', { name: 'TabDeck fixture folder' })
  await folder.click()
  const link = bookmarks.getByRole('link', { name: 'Bookmark from Chrome' })
  await expect(link).toBeVisible()
  await context.route('https://example.net/tabdeck-fixture', (route) => route.fulfill({ body: 'Bookmark opened' }))
  const popup = context.waitForEvent('page')
  await link.click()
  const opened = await popup
  await expect(opened.getByText('Bookmark opened')).toBeVisible()
  await opened.close()
  await folder.click()
  await expect(bookmarks.getByRole('link', { name: 'Bookmark from Chrome' })).toHaveCount(0)
  expect(
    await worker.evaluate(
      async (id) => (await chrome.bookmarks.getChildren(id)).length,
      folderId,
    ),
  ).toBe(1)
  await folder.click()
  await worker.evaluate((id) => chrome.bookmarks.removeTree(id), folderId)
  await expect(bookmarks.getByRole('link', { name: 'Bookmark from Chrome' })).toHaveCount(0)
})
test('live holiday responses for Latvia and Estonia appear together offline', async () => {
  test.skip(!process.env.TABDECK_LIVE_HOLIDAYS, 'External smoke test')
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await openSettings()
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
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  const visibility = page.getByRole('switch', { name: 'Calendar · Visible' })
  if (await visibility.getAttribute('aria-checked') === 'false') await visibility.click()
  await page.getByRole('button', { name: 'Save edits' }).click()
  await expect(page.getByRole('switch', { name: 'Edit workspace' })).not.toBeChecked()
  await context.setOffline(true)
  const calendarToggle = page.locator('.topbar').getByRole('button', { name: 'Calendar', exact: true })
  if (await calendarToggle.getAttribute('aria-expanded') === 'false') await calendarToggle.click()
  await page.getByRole('button', { name: /Expand calendar/ }).click()
  await page.getByLabel('Calendar date').fill('2026-12-25')
  await page.getByLabel('View', { exact: true }).selectOption('day')
  await expect(page.getByRole('dialog').locator('.agenda')).toContainText(
    'Nager.Date · EE',
  )
  await expect(page.getByRole('dialog').locator('.agenda')).toContainText(
    'Nager.Date · LV',
  )
})

test('editor cancellation, group movement and localized keyboard commands', async () => {
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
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
  await page.setViewportSize({ width: 1440, height: 1250 })
  const dropZone = page.locator('.drop-zone')
  await dropZone.scrollIntoViewIfNeeded()
  await newGroup
    .getByRole('button', { name: 'GitHub', exact: true })
    .dragTo(dropZone)
  const standalone = page
    .locator('.workspace > .tile-wrap')
    .getByRole('button', { name: 'GitHub', exact: true })
  await expect(standalone.locator('.cover')).toHaveClass(/label-hidden/)
  const editSwitch = page.getByRole('switch', { name: 'Edit workspace' })
  await editSwitch.click()
  await expect(page.getByRole('button', { name: 'Save edits' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue editing' }).click()
  await expect(editSwitch).toHaveAttribute('aria-checked', 'true')
  await editSwitch.click()
  await page.getByRole('button', { name: 'Discard edits' }).click()
  await expect(newGroup).toHaveCount(0)
  await openSettings()
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByLabel('Language', { exact: true }).selectOption('ru')
  await page.getByRole('button', { name: 'Применить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Настройки', exact: true })).toBeFocused()
  const search = page.getByRole('combobox', {
    name: 'Поиск по рабочему пространству',
  })
  await search.focus()
  await expect(search).toBeFocused()
  await search.fill('>новая заметка')
  await expect(page.getByRole('option', { name: /Новая заметка/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('switch', { name: 'Редактирование' }).click()
  await expect(page.getByRole('switch', { name: 'Редактирование' })).toHaveAttribute('aria-checked', 'true')
  await search.fill('>новая заметка')
  await expect(page.getByRole('option', { name: /Новая заметка/ })).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Заметка' })).toBeVisible()
})

test('appearance catalog loads on demand, supports layers and keeps artwork offline', async () => {
  const cdp = await context.newCDPSession(page)
  const scripts = new Set<string>()
  const requests = new Set<string>()
  cdp.on('Debugger.scriptParsed', (event) => scripts.add(event.url))
  cdp.on('Network.requestWillBeSent', (event) =>
    requests.add(event.request.url),
  )
  await cdp.send('Debugger.enable')
  await cdp.send('Network.enable')
  await page.reload()
  await expect(page.getByRole('button', { name: 'GitHub', exact: true })).toBeVisible()
  expect(
    [...scripts, ...requests].some((name) =>
      /appearance-editor|\/catalog\//.test(name),
    ),
  ).toBe(false)
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  const actions = () => page.getByLabel('Tile actions · GitHub', { exact: true })
  await actions().click()
  await actions().locator('..').getByRole('button', { name: 'Appearance', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Tile appearance' })
  const search = dialog.getByLabel('Search artwork')
  await expect(search).toBeVisible()
  expect(await dialog.locator('.catalog-choice').count()).toBeLessThanOrEqual(
    18,
  )
  const timings: number[] = []
  for (const query of ['GitHub', 'github.com', 'гитхаб']) {
    const start = performance.now()
    await search.fill(query)
    await expect(
      dialog.getByRole('button', { name: 'GitHub', exact: true }),
    ).toBeVisible()
    timings.push(performance.now() - start)
  }
  console.log(
    'Appearance search input-to-result (ms): ' +
      timings.map((n) => n.toFixed(1)).join(', '),
  )
  expect(Math.max(...timings)).toBeLessThan(2000)
  expect(
    [...scripts].filter((name) => /appearance-editor.*\.js/.test(name)),
  ).toHaveLength(1)
  await dialog.getByRole('button', { name: 'Letter', exact: true }).click()
  await dialog.getByLabel('Letter, initials or emoji').fill('Я')
  await dialog.locator('summary').filter({ hasText: 'Advanced' }).click()
  await dialog.getByLabel('Show label').uncheck()
  await expect(dialog.locator('.appearance-preview .layer-symbol')).toHaveText(
    'Я',
  )
  await expect(dialog.locator('.appearance-preview .tile-label')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(
    page
      .getByRole('button', { name: 'GitHub', exact: true })
      .locator('.picture img'),
  ).toHaveAttribute('src', 'gallery/github.webp')

  await actions().click()
  await actions().locator('..').getByRole('button', { name: 'Appearance', exact: true }).click()
  await dialog.getByRole('button', { name: 'My pictures', exact: true }).click()
  await dialog.getByLabel('Place picture on').selectOption('background')
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#2e8452"/></svg>',
  )
  const upload = dialog.getByLabel('Upload or drop an image')
  await upload.setInputFiles({
    name: 'unsafe.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
    ),
  })
  await expect(dialog.getByRole('alert')).toBeVisible()
  await upload.setInputFiles({
    name: 'private-test-artwork.svg',
    mimeType: 'image/svg+xml',
    buffer: svg,
  })
  await expect(
    dialog.locator('.appearance-preview .layer-back img'),
  ).toHaveAttribute('src', /^blob:/)
  await expect(dialog.locator('.appearance-preview .layer-symbol')).toHaveCount(
    0,
  )
  await dialog
    .getByRole('button', { name: 'Suggested: GitHub', exact: true })
    .click()
  await dialog.locator('summary').filter({ hasText: 'Advanced' }).click()
  await dialog.getByLabel('Corner badge', { exact: true }).fill('Work')
  await dialog.getByLabel('Preset name').fill('Personal preset title')
  await dialog.getByRole('button', { name: 'Save preset' }).click()
  await expect(
    dialog.locator('.appearance-preview .layer-symbol img'),
  ).toHaveAttribute('src', 'catalog/brand-github.svg')
  if (process.env.TABDECK_APPEARANCE_SCREENSHOT) {
    await dialog.locator('summary').filter({ hasText: 'Advanced' }).click()
    await dialog.getByRole('button', { name: 'Brands', exact: true }).click()
    await page.screenshot({
      path: 'docs/tile-appearance.png',
      animations: 'disabled',
    })
  }
  await dialog.getByRole('button', { name: 'Apply to group' }).click()
  await expect(
    dialog.getByRole('heading', { name: 'Group preview' }),
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Confirm group changes' }).click()
  await expect(
    page
      .getByRole('button', { name: 'Gmail', exact: true })
      .locator('.layer-badge'),
  ).toHaveText('Work')
  await expect(
    page
      .getByRole('button', { name: 'Gmail', exact: true })
      .locator('img[src="catalog/brand-github.svg"]'),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo group appearance' }).click()
  await expect(
    page.getByRole('button', { name: 'Gmail', exact: true }).locator('img'),
  ).toHaveAttribute('src', 'gallery/gmail.webp')
  await actions().click()
  await actions().locator('..').getByRole('button', { name: 'Appearance', exact: true }).click()
  await dialog
    .getByRole('button', { name: 'Suggested: GitHub', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'My pictures', exact: true }).click()
  await dialog.getByLabel('Place picture on').selectOption('background')
  await dialog
    .getByRole('button', { name: 'private-test-artwork.svg', exact: true })
    .click()
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Save edits' }).click()
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()
  const worker = context
    .serviceWorkers()
    .find((w) => w.url().startsWith(origin))!
  const saved = await worker.evaluate(async () => {
    const { deck } = (await chrome.storage.local.get('deck')) as {
      deck: { profiles: { tiles: { title: string; url: string }[] }[] }
    }
    return deck.profiles[0].tiles.find((tile) => tile.title === 'GitHub')
  })
  expect(saved?.url).toBe('https://github.com')
  await openBackup('Export Top Deck')
  const backupDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup ZIP' }).click()
  const path = join(root, 'layered.zip')
  await (await backupDownload).saveAs(path)
  await closeBackup()
  await openBackup('Restore Top Deck')
  await page.getByLabel('Top Deck backup file').setInputFiles(path)
  await page
    .getByRole('button', { name: 'Restore and replace workspace' })
    .click()
  await expect(page.getByRole('status')).toContainText('Workspace restored')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await context.close()
  await launch('restore-to-fresh-profile')
  await openBackup('Restore Top Deck')
  await page.getByLabel('Top Deck backup file').setInputFiles(path)
  await page
    .getByRole('button', { name: 'Restore and replace workspace' })
    .click()
  await expect(page.getByRole('status')).toContainText('Workspace restored')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await context.close()
  await launch('restore-to-fresh-profile')
  await context.setOffline(true)
  const tile = page.getByRole('button', { name: 'GitHub', exact: true })
  await expect(tile.locator('.layer-back img')).toHaveAttribute('src', /^blob:/)
  await expect
    .poll(() =>
      tile
        .locator('.layer-symbol img')
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  await page.setViewportSize({ width: 390, height: 790 })
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await actions().click()
  await actions().locator('..').getByRole('button', { name: 'Appearance', exact: true }).click()
  const narrow = page.getByRole('dialog', { name: 'Tile appearance' })
  const narrowSearch = narrow.getByLabel('Search artwork')
  await expect(narrowSearch).toBeVisible()
  expect(
    await narrow.evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
  ).toBe(true)
  await narrowSearch.focus()
  await page.keyboard.press('Escape')
  await expect(narrow).toHaveCount(0)
})

test('1.3.1 full archive restores profiles, notes, styling and local pictures into clean Top Deck', async () => {
  await context.close()
  await rm(join(root, 'profile'), { recursive: true, force: true })
  const installed = join(root, 'extension')
  await rm(installed, { recursive: true, force: true })
  const archive = unzipSync(await readFile(resolve('tests/fixtures/TabDeck-1.3.1.zip')))
  for (const [name, bytes] of Object.entries(archive)) {
    const path = join(installed, name)
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, bytes)
  }
  expect(JSON.parse(await readFile(join(installed, 'manifest.json'), 'utf8')).version).toBe('1.3.1')
  await launch()
  await expect.poll(() => page.evaluate(async () => Boolean((await chrome.storage.local.get('deck')).deck))).toBe(true)
  const testImage = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,13,73,68,65,84,120,156,99,248,207,192,240,31,0,5,0,1,255,137,153,61,29,0,0,0,0,73,69,78,68,174,66,96,130])
  await page.evaluate(async (png) => {
    const { deck: raw } = await chrome.storage.local.get('deck')
    const deck = raw as any
    const profile = deck.profiles.find((p: any) => p.id === 'work')
    const study = deck.profiles.find((p: any) => p.id === 'study')
    const groupId = 'upgrade-group', imageId = crypto.randomUUID()
    profile.layout = 'grid'; profile.compact = 'list'; profile.theme.mode = 'light'
    profile.panels.find((panel: any) => panel.id === 'notes').visible = true
    profile.groups.push({id:groupId,name:'Upgrade Group',collapsed:false,style:{border:'#98abc3'},pos:{x:0,y:0,w:12,h:2}})
    const tile = structuredClone(profile.tiles[0]);tile.id='upgrade-image';tile.title='Upgrade image';tile.url='https://upgrade.example/image';tile.group=groupId;tile.image={local:imageId};tile.style={shape:'circle',label:'hidden',fill:'#123456'};tile.pos={x:0,y:5,w:4,h:4};profile.tiles.push(tile)
    study.theme.bg='#17324d';deck.notes.push({id:'upgrade-note',title:'Upgrade note',body:'Must survive archive migration',tags:['upgrade']});deck.visualLibrary??={images:[],favorite:[],recent:[],presets:[]};deck.visualLibrary.images.push({id:imageId,name:'Upgrade image'})
    await chrome.storage.local.set({deck})
    const request=indexedDB.open('tabdeck-images',1)
    await new Promise<void>((resolve,reject)=>{request.onupgradeneeded=()=>request.result.createObjectStore('images');request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result;const tx=db.transaction('images','readwrite');tx.objectStore('images').put(new Blob([Uint8Array.from(png)],{type:'image/png'}),imageId);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)}})
  }, [...testImage])
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Upgrade Group' })).toBeVisible()
  await page.getByRole('button', { name: 'Import & backup', exact: true }).click()
  await page.getByLabel('Include notes').check()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup ZIP' }).click()
  const backupPath = join(root, 'from-tabdeck-1.3.1.zip')
  await (await download).saveAs(backupPath)
  expect(Object.keys(unzipSync(await readFile(backupPath))).some((name)=>name.startsWith('images/'))).toBe(true)
  await context.close()
  await rm(installed, { recursive: true, force: true })
  await cp(resolve('dist'), installed, { recursive: true })
  await rm(join(root,'restore-profile'),{recursive:true,force:true})
  await launch('restore-profile')
  if (await page.getByRole('button',{name:'Skip setup'}).isVisible().catch(()=>false)) await page.getByRole('button',{name:'Skip setup'}).click()
  await openBackup('Restore Top Deck')
  await page.getByLabel('Top Deck backup file').setInputFiles(backupPath)
  await page.getByRole('button',{name:'Restore and replace workspace'}).click()
  await expect(page.getByRole('status')).toContainText('Workspace restored')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  const preserved=await page.evaluate(async()=>{const {deck}=await chrome.storage.local.get('deck');const work=(deck as any).profiles.find((p:any)=>p.id==='work');const study=(deck as any).profiles.find((p:any)=>p.id==='study');return {title:work.tiles.find((t:any)=>t.id==='upgrade-image')?.title,group:work.groups.find((g:any)=>g.id==='upgrade-group')?.name,layout:work.layout,compact:work.compact,theme:work.theme.mode,study:study.theme.bg,note:(deck as any).notes.find((n:any)=>n.id==='upgrade-note')?.body}})
  expect(preserved).toEqual({title:'Upgrade image',group:'Upgrade Group',layout:'grid',compact:'list',theme:'light',study:'#17324d',note:'Must survive archive migration'})
  await expect(page.getByRole('heading',{name:'Upgrade Group'})).toBeVisible()
  await page.getByRole('complementary', { name: 'Notes' }).getByRole('button', { name: 'Upgrade note' }).click()
  const reader = page.getByRole('dialog', { name: 'Upgrade note' })
  await expect(reader).toContainText('Must survive archive migration')
  await expect(reader.getByRole('button', { name: 'Edit note' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await context.setOffline(true)
  await expect.poll(()=>page.getByRole('button',{name:'Upgrade image',exact:true}).locator('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0)
  await context.setOffline(false)
})

test('first run, quick add, shortcut, tab set and single edit undo', async () => {
  await expect(
    page.getByRole('heading', { name: 'Get started with Top Deck' }),
  ).toBeVisible()
  for (const name of [
    'Restore Top Deck',
    'Start with a ready layout',
  ])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  for (const name of ['Move from another extension', 'Import browser bookmarks'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  if (process.env.TABDECK_WORKFLOW_SCREENSHOTS)
    await page.screenshot({
      path: 'docs/first-run.png',
      animations: 'disabled',
    })
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.locator('header').getByRole('button', { name: 'Add site', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add site' })
  await dialog
    .getByLabel('URL', { exact: true })
    .fill('https://github.com/tabdeck-fixture')
  await expect(dialog.locator('img')).toHaveAttribute(
    'src',
    'catalog/brand-github.svg',
  )
  await dialog.getByRole('button', { name: 'Save site' }).click()
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  const tile = page
    .locator('.workspace > .tile-wrap')
    .getByRole('button', { name: 'GitHub', exact: true })
  await tile.click()
  await page.getByLabel('Favorite', { exact: true }).check()
  await page.getByRole('button', { name: 'Save tile' }).click()
  const target = page.getByRole('heading', { name: 'Tools' })
  await tile.dragTo(target)
  await expect(page.locator('.workspace > .tile-wrap')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo move' }).click()
  await expect(tile).toBeVisible()
  await tile.click()
  await page.getByRole('button', { name: 'Delete tile' }).click()
  await expect(tile).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo tile removal' }).click()
  await expect(tile).toBeVisible()
  await page.getByRole('button', { name: 'Save edits' }).click()
  await page.getByLabel(/^Group actions ·/).first().click()
  await page.getByRole('button', { name: 'Open tab set' }).click()
  const tabs = page.getByRole('dialog', { name: 'Open tab set' })
  await expect(tabs.getByText('Tabs to open: 6')).toBeVisible()
  for (const input of (await tabs.getByRole('checkbox').all()).slice(1))
    await input.uncheck()
  const opened = context.waitForEvent('page')
  await tabs.getByRole('button', { name: 'Open selected tabs' }).click()
  await (await opened).close()
  await openSettings()
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByLabel('Favorite tile shortcut').selectOption('alt')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.locator('.brand').click()
  await page.keyboard.press('Alt+1')
  await expect(tile).toBeFocused()
  const search = page.getByRole('combobox', { name: 'Search workspace' })
  await search.fill('Today')
  await expect(search).toBeFocused()
  await page.keyboard.press('Alt+1')
  await expect(search).toBeFocused()
})

test('large workspace keeps off-screen artwork and the catalog unloaded', async () => {
  await expect(page.getByRole('heading', { name: 'Get started with Top Deck' })).toBeVisible()
  const worker = context
    .serviceWorkers()
    .find((w) => w.url().startsWith(origin))!
  await worker.evaluate(async () => {
    const { deck } = (await chrome.storage.local.get('deck')) as {
      deck: { profiles: { tiles: Record<string, unknown>[] }[] }
    }
    const profile = deck.profiles[0]
    const original = profile.tiles[0]
    profile.tiles = Array.from({ length: 1200 }, (_, i) => ({
      ...original,
      id: 'fixture-' + i,
      title: 'Large fixture ' + i,
      url: 'https://fixture.test/' + i,
      image: { gallery: i === 1199 ? 'youtube.webp' : 'github.webp' },
    }))
    await chrome.storage.local.set({ deck })
  })
  const audit = await context.newCDPSession(page)
  const requests = new Set<string>()
  audit.on('Network.requestWillBeSent', (event) =>
    requests.add(event.request.url),
  )
  await audit.send('Network.enable')
  const start = performance.now()
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Large fixture 0', exact: true }),
  ).toBeVisible()
  console.log(
    '1200 tiles, reload to first visible tile (ms): ' +
      (performance.now() - start).toFixed(1),
  )
  await expect(
    page
      .getByRole('button', { name: 'Large fixture 1199', exact: true })
      .locator('img'),
  ).toHaveCount(0)
  expect(
    [...requests].some((url) =>
      /appearance-editor|\/catalog\/|youtube\.webp/.test(url),
    ),
  ).toBe(false)
})

test('search source picker, text scopes, all profiles and repeatable help tour', async () => {
  await page.getByRole('button',{name:'Skip setup'}).click()
  await page.evaluate(async()=>{const {deck:raw}=await chrome.storage.local.get('deck');const deck=raw as any;deck.preferences.advancedSearch=true;deck.notes.push({id:'fixture-note',title:'Интервью prep',body:'Linux deployment notes',tags:['devops','на потом']});deck.profiles.find((p:any)=>p.id==='work').name='Моя работа';const study=deck.profiles.find((p:any)=>p.id==='study');study.tiles.push({...structuredClone(deck.profiles[0].tiles[0]),id:'study-github',title:'Study GitHub',url:'https://github.com/study-fixture',group:undefined});await chrome.storage.local.set({deck})})
  await page.reload();await expect(page.getByRole('button',{name:'GitHub',exact:true})).toBeVisible()
  const search=page.getByRole('combobox',{name:'Search workspace'});await search.fill('заметки: интервью');await expect(page.getByRole('option',{name:/Интервью prep/})).toBeVisible()
  await search.fill('профиль:Учёба github');await expect(page.getByRole('option',{name:/Study GitHub/})).toBeVisible()
  await search.fill('профиль:"Моя работа" github');await expect(page.getByRole('option',{name:/GitHub/}).first()).toBeVisible();await page.getByRole('button',{name:'Моя работа ×'}).click();await expect(search).toHaveValue('github')
  await search.fill('тег:devops linux');await expect(page.getByRole('option',{name:/Интервью prep/})).toBeVisible()
  await search.fill('тег:"на потом" linux');await expect(page.getByRole('option',{name:/Интервью prep/})).toBeVisible();await page.getByRole('button',{name:'#на потом ×'}).click();await expect(search).toHaveValue('linux')
  await search.fill('github');await page.getByRole('button',{name:'Choose sources'}).click()
  await page.getByRole('checkbox',{name:'Notes'}).uncheck();await page.getByRole('checkbox',{name:'Chrome bookmarks'}).uncheck();await page.getByRole('checkbox',{name:'Tiles'}).check();await page.getByRole('checkbox',{name:'Events'}).uncheck();await page.getByLabel('All profiles').check()
  await expect(page.getByRole('option',{name:/Study GitHub/})).toBeVisible()
  if(process.env.TABDECK_WORKFLOW_SCREENSHOTS)await page.screenshot({path:'docs/search-scope.png',animations:'disabled'})
  await openSettings();await page.getByRole('button',{name:'Help',exact:true}).click();await page.getByRole('button',{name:'Start or repeat quick tour'}).click()
  await expect(page.getByRole('heading',{name:'Bring your workspace'})).toBeVisible()
  if(process.env.TABDECK_WORKFLOW_SCREENSHOTS)await page.screenshot({path:'docs/quick-tour.png',animations:'disabled'})
  await page.getByRole('button',{name:'Next'}).click();await expect(page.getByRole('heading',{name:'Add your first site'})).toBeVisible();await page.getByRole('button',{name:'Restart tour'}).click();await expect(page.getByText('Step 1 / 4')).toBeVisible()
})

test('profile sizing and panel visibility persist independently across reloads', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await expect(page.getByText('Quick Links', { exact: true })).toHaveCount(0)
  const profilePicker = page.getByRole('combobox', { name: 'Profile' })
  await profilePicker.selectOption('work')
  await openSettings()
  await expect(page.getByText('Profile: Work')).toBeVisible()
  await page.getByRole('group', { name: 'Tile size' }).getByRole('button', { name: 'Small' }).click()
  await page.getByRole('group', { name: 'Columns' }).getByRole('button', { name: 'Fixed number' }).click()
  await page.getByLabel('Number of columns').selectOption('4')
  await page.getByRole('button', { name: 'Panels', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Calendar below bookmarks' })).toBeChecked()
  await page.getByLabel('Calendar view').selectOption('week')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeFocused()
  await expect.poll(async()=>page.evaluate(async()=>{const deck=(await chrome.storage.local.get('deck')).deck as any;return [deck.profiles.find((p:any)=>p.id==='work').tileSizing.size,deck.profiles.find((p:any)=>p.id==='work').tileSizing.columns]})).toEqual(['large','auto'])
  await openSettings()
  await page.getByRole('group', { name: 'Tile size' }).getByRole('button', { name: 'Small' }).click()
  await page.getByRole('group', { name: 'Columns' }).getByRole('button', { name: 'Fixed number' }).click()
  await page.getByLabel('Number of columns').selectOption('4')
  await page.getByRole('button', { name: 'Panels', exact: true }).click()
  await page.getByLabel('Calendar view').selectOption('week')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect.poll(async()=>page.evaluate(async()=>{const deck=(await chrome.storage.local.get('deck')).deck as any;const p=deck.profiles.find((p:any)=>p.id==='work');return [deck.active,p.tileSizing.size,p.tileSizing.columns,p.calendarMode]})).toEqual(['work','small',4,'week'])
  await profilePicker.selectOption('personal')
  await expect.poll(()=>page.evaluate(async()=>((await chrome.storage.local.get('deck')).deck as any).active)).toBe('personal')
  await openSettings()
  await page.getByRole('group', { name: 'Tile size' }).getByRole('button', { name: 'Large' }).click()
  await page.getByRole('button', { name: 'Panels', exact: true }).click()
  const showPanelArea = page.getByRole('checkbox', { name: 'Show right panel area' })
  await showPanelArea.uncheck()
  await expect(showPanelArea).not.toBeChecked()
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect.poll(async()=>page.evaluate(async()=>{const d=(await chrome.storage.local.get('deck')).deck as any;const p=d.profiles.find((x:any)=>x.id==='personal');return [p.tileSizing.size,p.showPanels]})).toEqual(['large',false])
  await page.reload()
  await expect(page.locator('.topdeck-rail')).toHaveCount(0)
  const stored = await page.evaluate(async () => (await chrome.storage.local.get('deck')).deck as any)
  const work = stored.profiles.find((p: any) => p.id === 'work')
  const home = stored.profiles.find((p: any) => p.id === 'personal')
  expect([work.tileSizing.size, work.tileSizing.columns, work.calendarUnderBookmarks, work.calendarMode]).toEqual(['small', 4, true, 'week'])
  expect(work.showPanels).toBe(true)
  expect([home.tileSizing.size, home.showPanels]).toEqual(['large', false])
  await page.getByRole('combobox', { name: 'Profile' }).selectOption('work')
  await expect.poll(()=>page.evaluate(async()=>((await chrome.storage.local.get('deck')).deck as any).active)).toBe('work')
  await page.evaluate(async()=>{const d=(await chrome.storage.local.get('deck')).deck as any;const p=d.profiles.find((x:any)=>x.id==='work');p.panels.find((x:any)=>x.id==='bookmarks').visible=true;p.panels.find((x:any)=>x.id==='calendar').visible=true;p.calendarUnderBookmarks=true;await chrome.storage.local.set({deck:d})})
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Profile' })).toHaveValue('work')
  await expect(page.locator('.topdeck-rail')).toBeVisible()
})

test('settings open directly, close by keyboard, and remember English or Russian', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await expect.poll(async () => page.evaluate(async () => ((await chrome.storage.local.get('deck')).deck as any).preferences.language)).toBe('en')
  const settingsGear = page.getByRole('button', { name: 'Settings', exact: true })
  await settingsGear.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Tiles & grid', exact: true })).toBeVisible()
  const themesSection = page.getByRole('button', { name: 'Appearance', exact: true })
  await themesSection.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Themes', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settingsGear).toBeFocused()
  await settingsGear.click()
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByLabel('Text size').selectOption('large')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog', { name: 'Unsaved settings' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue editing', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await expect(settingsGear).toBeFocused()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByLabel('Language').selectOption('ru')
  await expect(page.getByRole('button', { name: 'Оформление', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Применить', exact: true }).click()
  await expect.poll(async () => page.evaluate(async () => ((await chrome.storage.local.get('deck')).deck as any).preferences.language)).toBe('ru')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Настройки', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 420, height: 820 })
  await page.getByRole('button', { name: 'Настройки', exact: true }).click()
  await page.getByRole('button', { name: 'Оформление', exact: true }).click()
  await expect(page.getByLabel('Язык')).toHaveValue('ru')
  await expect(page.getByRole('button', { name: 'Применить', exact: true })).toBeVisible()
  const rect = await page.locator('dialog.settings-drawer').evaluate((el) => el.getBoundingClientRect().width)
  expect(rect).toBeGreaterThanOrEqual(410)
  const saveRight = await page.getByRole('button', { name: 'Применить', exact: true }).evaluate((el) => el.getBoundingClientRect().right)
  expect(saveRight).toBeLessThanOrEqual(420)
  const noHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  expect(noHorizontalOverflow).toBe(true)
  await page.getByRole('button', { name: 'Отмена', exact: true }).click()
})

test('bulk tile preview preserves identity and can be undone',async()=>{
  await page.getByRole('button',{name:'Skip setup'}).click();await page.getByRole('switch', { name: 'Edit workspace' }).click();await page.getByRole('button',{name:'Select tiles'}).click();await page.getByRole('checkbox',{name:'GitHub'}).check();await expect(page.getByText('Selected: 1')).toBeVisible();await page.getByLabel('Bulk background').fill('#315b72');await page.getByRole('button',{name:'Preview'}).click();await page.getByRole('button',{name:'Apply to 1'}).click();await expect(page.getByRole('button',{name:/Undo bulk change/})).toBeVisible()
  await page.getByRole('button',{name:'Save edits'}).click();await expect.poll(async()=>page.evaluate(async()=>{const {deck}=await chrome.storage.local.get('deck');const p=(deck as any).profiles.find((x:any)=>x.id==='work');return p.tiles.find((x:any)=>x.title==='GitHub').style.fill})).toBe('#315b72');const value=await page.evaluate(async()=>{const {deck}=await chrome.storage.local.get('deck');const p=(deck as any).profiles.find((x:any)=>x.id==='work');return {url:p.tiles.find((x:any)=>x.title==='GitHub').url,fill:p.tiles.find((x:any)=>x.title==='GitHub').style.fill}});expect(value.url).toBe('https://github.com');expect(value.fill).toBe('#315b72');await page.getByRole('button',{name:/Undo bulk change/}).last().click();await expect.poll(async()=>page.evaluate(async()=>{const {deck}=await chrome.storage.local.get('deck');return (deck as any).profiles.find((x:any)=>x.id==='work').tiles.find((x:any)=>x.title==='GitHub').style.fill})).not.toBe('#315b72')
})

test('save open tabs to a group keeps tabs open and skips duplicate URLs',async()=>{
  await context.route('https://example.com/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<title>Example Domain</title>'}))
  const one=await context.newPage();await one.goto('https://example.com/one',{waitUntil:'domcontentloaded'});const two=await context.newPage();await two.goto('https://example.com/one',{waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Skip setup'}).click();await menuAction('Save open tabs to a group');const dialog=page.getByRole('dialog',{name:'Save open tabs to a group'});await dialog.getByLabel('Group name').fill('Research set');await dialog.getByLabel('Profile').selectOption('study');await expect(dialog.getByRole('checkbox',{name:'Example Domain'})).toHaveCount(2);await expect(dialog.getByText(/Duplicates will be skipped: 1/)).toBeVisible();await dialog.getByRole('button',{name:'Save group'}).click();await expect(page.getByText('Saved: 1 · skipped duplicates: 1')).toBeVisible();await expect(one).toHaveURL(/example\.com\/one/);await expect(two).toHaveURL(/example\.com\/one/);await expect.poll(async()=>page.evaluate(async()=>{const {deck}=await chrome.storage.local.get('deck');const p=(deck as any).profiles.find((x:any)=>x.id==='study');return p.tiles.filter((x:any)=>x.group&&p.groups.some((g:any)=>g.id===x.group&&g.name==='Research set')).map((x:any)=>x.url)})).toEqual(['https://example.com/one']);await one.close();await two.close()
})

test('corrupt workspace shows recovery screen and restores the last valid copy',async()=>{
  const setup=page.getByRole('button',{name:'Skip setup'});if(await setup.isVisible().catch(()=>false))await setup.click();else await expect(page.getByRole('button',{name:'GitHub',exact:true})).toBeVisible();await page.evaluate(async()=>{const {deck}=await chrome.storage.local.get('deck');await chrome.storage.local.set({deck:{broken:true},recovery:deck})});await page.reload();await expect(page.getByRole('heading',{name:'Top Deck · Recovery'})).toBeVisible();await expect(page.getByText('Readable tile records: 6')).toBeVisible();await page.getByRole('button',{name:'Restore last working copy'}).click();await expect(page.getByRole('button',{name:'GitHub',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'GitHub',exact:true})).toBeVisible()
})


test('edit mode modules are profile scoped and persist after reload', async () => {
  const setup = page.getByRole('button', { name: 'Skip setup' })
  if (await setup.isVisible().catch(() => false)) await setup.click()
  await page.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck') as any
    const home = structuredClone(deck.profiles.find((p: any) => p.id === 'personal'))
    home.id = 'home-module-test'; home.name = 'Home test'
    home.panels.find((p: any) => p.id === 'notes').side = 'right'
    home.panels.find((p: any) => p.id === 'notes').visible = false
    deck.profiles.push(home)
    await chrome.storage.local.set({ deck })
  })
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await expect(page.getByRole('region', { name: 'Workspace modules' })).toBeVisible()
  await page.getByRole('switch', { name: 'Notes · Visible' }).click()
  await page.getByRole('group', { name: 'Notes · Side' }).getByRole('button', { name: 'Left' }).click()
  await page.getByRole('switch', { name: 'Bookmarks · Visible' }).click()
  await page.getByRole('switch', { name: 'Calendar · Visible' }).click()
  await page.getByRole('button', { name: 'Move up · Calendar' }).click()
  await expect(page.getByRole('region', { name: 'Workspace modules' }).getByRole('switch').first()).toHaveAccessibleName('Calendar · Visible')
  await page.getByRole('button', { name: 'Save edits' }).click()
  await expect.poll(async () => page.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck') as any
    const work = deck.profiles.find((p: any) => p.id === 'work')
    const home = deck.profiles.find((p: any) => p.id === 'home-module-test')
    return [work.panels.find((p: any) => p.id === 'notes').visible, work.panels.find((p: any) => p.id === 'notes').side, home.panels.find((p: any) => p.id === 'notes').visible, home.panels.find((p: any) => p.id === 'notes').side]
  })).toEqual([true, 'left', false, 'right'])
  await page.reload()
  const persisted = await page.evaluate(async () => { const { deck } = await chrome.storage.local.get('deck') as any; const p=deck.profiles.find((x:any)=>x.id==='work'); return [p.panels.find((x:any)=>x.id==='notes').visible,p.panels.find((x:any)=>x.id==='notes').side] })
  expect(persisted).toEqual([true, 'left'])
  await expect(page.locator('.topdeck-rail aside').first()).toHaveAccessibleName('Calendar')
  const calendar = page.getByRole('complementary', { name: 'Calendar' })
  const mode = calendar.getByLabel('Panel calendar view')
  await mode.selectOption('week')
  await mode.selectOption('month')
  const period = calendar.locator('.calendar-period')
  await expect(period).toHaveText(/^[A-Za-z]+ \d{4}$/)
  const todayMonth = await period.textContent()
  await calendar.getByRole('button', { name: 'Next period' }).click()
  await expect(period).not.toHaveText(todayMonth!)
  await calendar.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(period).toHaveText(todayMonth!)
  await page.setViewportSize({ width: 420, height: 860 })
  const notes = page.getByRole('button', { name: 'Notes', exact: true })
  await notes.click()
  await expect(page.getByRole('dialog', { name: 'Notes' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(notes).toBeFocused()
})


test('uniform tile sizing temporarily overrides and restores individual sizing', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck') as any
    const work = deck.profiles.find((p: any) => p.id === 'work')
    work.tileSizing = { size: 'large', width: 136, height: 148, gap: 12, columns: 'auto' }
    work.uniformTiles = false
    work.tiles[0].sizing = { size: 'custom', width: 62, height: 67, gap: 4 }
    await chrome.storage.local.set({ deck })
  })
  const firstTile = page.locator('.tile-wrap').first()
  await expect(firstTile).toHaveCSS('--td-tile-width', '62px')
  await openSettings()
  await page.getByLabel('Use one size for all tiles').check()
  await expect(firstTile).toHaveCSS('--td-tile-width', '164px')
  await page.getByLabel('Use one size for all tiles').uncheck()
  await expect(firstTile).toHaveCSS('--td-tile-width', '62px')
  await page.getByLabel('Use one size for all tiles').check()
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect.poll(async () => page.evaluate(async () => (await chrome.storage.local.get('deck') as any).deck.profiles.find((p: any) => p.id === 'work').uniformTiles)).toBe(true)
  await page.reload()
  await expect.poll(() => page.locator('.tile-wrap').first().evaluate((el) => getComputedStyle(el).getPropertyValue('--td-tile-width').trim())).toBe('164px')
  const restored = await page.locator('.tile-wrap').first().evaluate((el) => getComputedStyle(el).getPropertyValue('--td-tile-width').trim())
  expect(restored).toBe('164px')
  const stored = await page.evaluate(async () => { const { deck } = await chrome.storage.local.get('deck') as any; const work=deck.profiles.find((p:any)=>p.id==='work'); return [work.uniformTiles,work.tiles[0].sizing.width,work.tiles[0].url,work.tiles[0].title] })
  expect(stored).toEqual([true,62,'https://github.com','GitHub'])
})

test('notes stay readable with Edit off and can be created, edited and pinned in Edit', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await page.getByRole('switch', { name: 'Notes · Visible' }).click()
  const notes = page.getByRole('complementary', { name: 'Notes' })
  await notes.getByRole('button', { name: 'New note' }).click()
  await page.getByLabel('Title', { exact: true }).fill('Field journal')
  await page.getByLabel('Text', { exact: true }).fill('An old observation')
  await page.getByLabel('Pin as a tile').check()
  await page.getByRole('button', { name: 'Save note' }).click()
  await page.getByRole('button', { name: 'Save edits' }).click()
  const search = page.getByRole('combobox', { name: 'Search workspace' })
  const reader = page.getByRole('dialog', { name: 'Field journal' })
  const preview = notes.getByRole('button', { name: 'Field journal', exact: true })
  await expect(notes.getByRole('button', { name: /Edit note|New note/ })).toHaveCount(0)
  await preview.press('Enter')
  await expect(reader).toContainText('An old observation')
  await expect(reader.getByRole('button', { name: 'Edit note' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(reader).toHaveCount(0)
  await search.fill('old observation')
  await expect(page.getByRole('option', { name: /New note/ })).toHaveCount(0)
  await page.getByRole('option', { name: /Field journal/ }).click()
  await expect(reader).toContainText('An old observation')
  await expect(reader.getByRole('button', { name: 'Edit note' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await search.fill('')
  await page.locator('button.tile[aria-label="Field journal"]').click()
  await expect(reader).toContainText('An old observation')
  await expect(reader.getByRole('button', { name: 'Edit note' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await preview.click()
  await reader.getByRole('button', { name: 'Edit note' }).click()
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Updated observation')
  await page.getByRole('button', { name: 'Save note' }).click()
  await page.getByRole('button', { name: 'Save edits' }).click()
  await preview.click()
  await expect(reader).toContainText('Updated observation')
  await page.keyboard.press('Escape')
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await notes.getByRole('button', { name: 'Edit note · Field journal' }).click()
  await page.getByRole('button', { name: 'Delete note' }).click()
  await page.getByRole('button', { name: 'Save edits' }).click()
  await expect(preview).toHaveCount(0)
  await expect(page.locator('button.tile[aria-label="Field journal"]')).toHaveCount(0)
})

test('notes show site and fallback icons and keep group choice per profile across restart', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  const longTitle = 'A long research title for checking truncation at the narrowest panel width'
  await page.evaluate(async (title) => {
    const { deck } = await chrome.storage.local.get('deck') as any
    const work = deck.profiles.find((p: any) => p.id === 'work')
    const study = deck.profiles.find((p: any) => p.id === 'study')
    for (const profile of [work, study]) {
      Object.assign(profile.panels.find((p: any) => p.id === 'notes'), { visible: true, size: 180 })
    }
    deck.notes.push(
      { id: 'site', title, body: 'GitHub research', tags: [] },
      { id: 'plain', title: 'Loose note', body: 'independent search phrase', tags: [] },
      { id: 'unknown', title: 'Unknown site note', body: '', tags: [] },
      { id: 'attached', title: 'Group memo', body: '', tags: [] },
    )
    work.groups.push({ id: 'research', name: 'Research', note: 'attached', collapsed: false, style: {}, pos: { x: 0, y: 20, w: 6, h: 5 } })
    const template = work.tiles[0]
    work.tiles.push(
      { ...template, id: 'site-tile', title: 'GitHub site', url: 'https://github.com/', group: 'research', note: 'site' },
      { ...template, id: 'unknown-tile', title: 'Unknown site', url: 'https://example.invalid/', note: 'unknown' },
    )
    await chrome.storage.local.set({ deck })
  }, longTitle)
  await page.setViewportSize({ width: 1024, height: 850 })
  await page.reload()
  const notes = () => page.getByRole('complementary', { name: 'Notes' })
  const title = notes().getByRole('button', { name: longTitle, exact: true })
  await expect.poll(() => title.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  for (const name of ['Loose note', 'Unknown site note']) {
    const icon = notes().getByRole('button', { name, exact: true }).locator('.note-icon')
    await expect(icon).toHaveText('▤')
    await expect(icon.locator('img')).toHaveCount(0)
  }
  await expect(title.locator('strong')).toHaveCSS('white-space', 'nowrap')
  expect(await title.locator('strong').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  if (process.env.TABDECK_NOTES_SCREENSHOTS) {
    await notes().screenshot({ path: 'docs/top-deck/notes-reading.png' })
  }
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  const filter = () => page.getByLabel('Notes group', { exact: true })
  await expect(filter()).toHaveValue('')
  await filter().press('ArrowDown')
  await filter().press('End')
  await expect(filter()).toHaveValue('research')
  await expect(notes().getByRole('button', { name: 'Group memo', exact: true })).toBeVisible()
  await expect(notes().getByRole('button', { name: 'Loose note', exact: true })).toHaveCount(0)
  if (process.env.TABDECK_NOTES_SCREENSHOTS) {
    await notes().screenshot({ path: 'docs/top-deck/notes-editing.png' })
  }
  await page.getByRole('button', { name: 'Save edits' }).click()
  await expect(filter()).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Search workspace' }).fill('independent search phrase')
  await expect(page.getByRole('option', { name: /Loose note/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Profile', { exact: true }).selectOption('study')
  await expect(notes().getByRole('button', { name: 'Loose note', exact: true })).toBeVisible()
  await page.getByLabel('Profile', { exact: true }).selectOption('work')
  await expect(notes().getByRole('button', { name: 'Loose note', exact: true })).toHaveCount(0)
  await context.close()
  await launch()
  await expect(notes().getByRole('button', { name: 'Group memo', exact: true })).toBeVisible()
  await expect(notes().getByRole('button', { name: 'Loose note', exact: true })).toHaveCount(0)
  await page.getByRole('switch', { name: 'Edit workspace' }).click()
  await expect(filter()).toHaveValue('research')
  const researchActions = page.getByLabel('Group actions · Research', { exact: true })
  await researchActions.click()
  await researchActions.locator('..').getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Ungroup tiles' }).click()
  await expect(filter()).toHaveValue('')
  await expect(notes().getByRole('button', { name: 'Loose note', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Save edits' }).click()
  await expect(filter()).toHaveCount(0)
  await page.evaluate(async () => {
    const { deck } = await chrome.storage.local.get('deck') as any
    deck.preferences.language = 'ru'
    await chrome.storage.local.set({ deck })
  })
  await page.reload()
  const russianNotes = page.getByRole('complementary', { name: 'Заметки' })
  await russianNotes.getByRole('button', { name: 'Loose note', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Изменить заметку' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('switch', { name: 'Редактирование' }).click()
  await expect(page.getByLabel('Группа заметок').locator('option:checked')).toHaveText('Все заметки')
  await expect(russianNotes.getByRole('button', { name: 'Изменить заметку · Loose note' })).toBeVisible()
})

test('mini search opens from the keyboard and the calendar scope groups calendar sources', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.keyboard.press('Escape')
  await page.locator('.brand').click()
  await page.keyboard.press('/')
  const search = page.getByRole('combobox', { name: 'Search workspace' })
  await expect(search).toBeFocused()
  const scope = page.getByLabel('Search source', { exact: true })
  await expect(scope.locator('option')).toHaveText(['All', 'Tiles', 'Chrome bookmarks', 'Notes', 'Calendar'])
  await scope.selectOption('calendar')
  await search.fill('github')
  await expect(page.getByRole('option', { name: /GitHub/ })).toHaveCount(0)
  await scope.selectOption('tiles')
  await expect(page.getByRole('option', { name: /GitHub/ })).toBeVisible()
})

test('search identifies renamed profiles and scrolls the keyboard selection into view', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.evaluate(async () => {
    const stored = await chrome.storage.local.get('deck')
    const deck = stored.deck as Deck
    const profile = deck.profiles.find((item) => item.id === deck.active)!
    profile.name = 'Studio'
    profile.groups[0].name = 'Reference group'
    const template = profile.tiles[0]
    profile.tiles.push(...Array.from({ length: 28 }, (_, index) => ({
      ...template,
      id: 'selection-' + index,
      title: 'Search fixture ' + index,
      url: 'https://example.test/' + index,
      group: profile.groups[0].id,
    })))
    await chrome.storage.local.set({ deck })
  })
  await page.reload()
  const search = page.getByRole('combobox', { name: 'Search workspace' })
  await search.fill('Search fixture')
  const results = page.getByRole('listbox', { name: 'Search results' })
  await page.getByLabel('Search source', { exact: true }).selectOption('tiles')
  await search.focus()
  await expect(results.getByText('Studio · Reference group').first()).toBeVisible()
  await search.press('ArrowUp')
  const selected = results.getByRole('option', { selected: true })
  await expect(selected).toBeInViewport()
  await expect.poll(() => page.locator('.search-pop').evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await search.press('ArrowDown')
  await expect(results.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')
  await expect(results.getByRole('option').first()).toBeInViewport()
})

test('standard ZIP explains the owner OAuth prerequisite', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await openSettings()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Calendar', exact: true }).click()
  await expect(page.getByText('This build requires a Google OAuth client to connect.')).toBeVisible()
  await page.getByRole('button', { name: 'Connect Google', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Configure the OAuth client in the release manifest first.')
  await page.getByRole('button', { name: 'Reconnect Google', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Configure the OAuth client in the release manifest first.')
})

test('mini search returns focus and Cancel edits keeps the stored workspace', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  const gear = page.getByRole('button', { name: 'Settings', exact: true })
  await gear.focus()
  await page.keyboard.press('/')
  const search = page.getByRole('combobox', { name: 'Search workspace' })
  await expect(search).toBeFocused()
  await search.fill('github')
  await page.keyboard.press('ArrowDown')
  await expect(search).toHaveAttribute('aria-activedescendant', /-0$/)
  await page.getByLabel('Search source', { exact: true }).focus()
  await page.keyboard.press('Escape')
  await expect(gear).toBeFocused()

  const edit = page.getByRole('switch', { name: 'Edit workspace' })
  await edit.click()
  await page.getByRole('switch', { name: 'Notes · Visible' }).click()
  await expect(page.locator('.topbar').getByRole('button', { name: 'Notes', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel edits' }).click()
  await page.getByRole('button', { name: 'Discard edits' }).click()
  await expect(edit).not.toBeChecked()
  await expect(page.locator('.topbar').getByRole('button', { name: 'Notes', exact: true })).toHaveCount(0)

  await openSettings()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'About', exact: true }).click()
  const version = await page.evaluate(() => chrome.runtime.getManifest().version)
  await expect(page.getByText('Version ' + version)).toBeVisible()
})

test('local calendar creates events offline, validates ICS, exports and restores calendar data', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await context.setOffline(true)
  await menuAction('Open calendar')
  const calendar = () => page.getByRole('dialog', { name: 'Calendar', exact: true })
  await calendar().getByLabel('Calendar date').fill('2026-12-25')
  await calendar().getByLabel('View', { exact: true }).selectOption('day')
  await expect(calendar().getByText('Nothing scheduled')).toBeVisible()
  await calendar().getByRole('button', { name: 'New event' }).click()
  await calendar().getByLabel('Event title').fill('Local work session')
  await calendar().getByRole('button', { name: 'Save event' }).click()
  await expect(calendar().locator('.agenda')).toContainText('Local work session')
  const importer = calendar().getByLabel('Import .ics')
  await importer.setInputFiles({
    name: 'invalid.ics', mimeType: 'text/calendar', buffer: Buffer.from('unrelated file'),
  })
  await expect(calendar().getByRole('alert')).toContainText('Could not import this calendar')
  await importer.setInputFiles({
    name: 'work.ics', mimeType: 'text/calendar',
    buffer: Buffer.from([
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fixture//EN',
      'BEGIN:VEVENT', 'UID:standup@test', 'DTSTAMP:20261201T000000Z',
      'DTSTART:20261224T080000Z', 'DTEND:20261224T090000Z',
      'RRULE:FREQ=DAILY;COUNT=2', 'SUMMARY:Imported standup', 'END:VEVENT',
      'END:VCALENDAR', '',
    ].join('\r\n')),
  })
  await expect(calendar().getByRole('status')).toContainText('Events imported: 1')
  await expect(calendar().locator('.agenda')).toContainText('Imported standup')
  await calendar().getByLabel('View', { exact: true }).selectOption('month')
  await expect(calendar().getByRole('heading', { name: 'December 2026' })).toBeVisible()
  await calendar().getByRole('button', { name: 'Next period' }).click()
  await expect(calendar().getByRole('heading', { name: 'January 2027' })).toBeVisible()
  await calendar().getByRole('button', { name: 'Previous period' }).click()
  await expect(calendar().getByRole('heading', { name: 'December 2026' })).toBeVisible()
  const exportDownload = page.waitForEvent('download')
  await calendar().getByRole('button', { name: 'Export .ics' }).click()
  const ics = join(root, 'exported.ics')
  await (await exportDownload).saveAs(ics)
  const exported = await readFile(ics, 'utf8')
  expect(exported).toContain('SUMMARY:Local work session')
  expect(exported).toContain('RRULE:FREQ=DAILY;COUNT=2')
  await page.keyboard.press('Escape')
  await openBackup('Export Top Deck')
  const backupDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup ZIP' }).click()
  const path = join(root, 'calendar-backup.zip')
  await (await backupDownload).saveAs(path)
  await context.close()
  await launch('calendar-restore')
  await page.getByRole('button', { name: 'Restore Top Deck' }).click()
  const restore = page.getByRole('dialog', { name: 'Restore Top Deck', exact: true })
  await restore.getByLabel('Top Deck backup file').setInputFiles({
    name: 'nighttab.json', mimeType: 'application/json', buffer: Buffer.from('{"bookmark":{"items":[]}}'),
  })
  await expect(restore.getByRole('alert')).toContainText('Top Deck or TabDeck backup ZIP')
  await restore.getByLabel('Top Deck backup file').setInputFiles(path)
  await expect(restore.getByText('Local events', { exact: true })).toBeVisible()
  await expect(restore.getByText('Calendar files', { exact: true })).toBeVisible()
  await restore.getByRole('button', { name: 'Restore and replace workspace' }).click()
  await expect(restore.getByRole('status')).toHaveText('Workspace restored')
  await restore.getByRole('button', { name: 'Done' }).click()
  await context.setOffline(true)
  await page.setViewportSize({ width: 420, height: 860 })
  await menuAction('Open calendar')
  await calendar().getByLabel('Calendar date').fill('2026-12-25')
  await calendar().getByLabel('View', { exact: true }).selectOption('day')
  await expect(calendar().locator('.agenda')).toContainText('Local work session')
  await expect(calendar().locator('.agenda')).toContainText('Imported standup')
  await calendar().getByLabel('View', { exact: true }).selectOption('month')
  await expect(calendar().getByRole('heading', { name: 'December 2026' })).toBeVisible()
  expect(await calendar().locator('.calendar-grid').evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(7)
  expect(await calendar().evaluate((element) => element.scrollWidth <= element.clientWidth + 2)).toBe(true)
})

test('Google Calendar recovers from a stale token and explains a failed calendar list', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  const authorization: string[] = []
  let calls = 0
  await page.route('https://www.googleapis.com/calendar/v3/users/me/calendarList*', async (route) => {
    authorization.push(route.request().headers().authorization)
    const status = ++calls === 1 ? 403 : calls === 2 ? 401 : 200
    await route.fulfill({ status, json: { items: [{ id: 'primary', summary: 'Mock calendar' }] } })
  })
  await page.evaluate(() => {
    const manifest = chrome.runtime.getManifest
    chrome.runtime.getManifest = () => ({ ...manifest(), oauth2: { client_id: 'synthetic', scopes: [] } })
    chrome.permissions.request = async () => true
    chrome.permissions.contains = async () => true
    let sequence = 0
    Object.defineProperty(chrome, 'identity', { configurable: true, value: {
      getAuthToken: async () => ({ token: 'fixture-' + ++sequence }),
      removeCachedAuthToken: async () => {},
    } })
  })
  await openSettings()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Calendar', exact: true }).click()
  await page.getByRole('button', { name: 'Connect Google', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Could not load the calendar list. HTTP 403')
  await page.getByRole('button', { name: 'Reconnect Google', exact: true }).click()
  await expect(page.getByText('Connected', { exact: true })).toBeVisible()
  await expect(page.getByText('Mock calendar', { exact: true })).toBeVisible()
  expect(authorization).toEqual(['Bearer fixture-1', 'Bearer fixture-2', 'Bearer fixture-3'])
  await page.keyboard.press('Escape')
  let eventRequests = 0
  await page.route('https://www.googleapis.com/calendar/v3/calendars/primary/events*', async (route) => {
    await route.fulfill({
      status: ++eventRequests === 1 ? 403 : 200,
      json: { items: [{ id: 'reconnected', summary: 'Recovered event', start: { date: '2026-12-25' } }] },
    })
  })
  await menuAction('Open calendar')
  const calendar = page.getByRole('dialog', { name: 'Calendar', exact: true })
  await calendar.getByLabel('Calendar date').fill('2026-12-25')
  await calendar.getByLabel('View', { exact: true }).selectOption('day')
  await calendar.getByRole('button', { name: 'Refresh Google' }).click()
  await expect(calendar.getByRole('alert')).toContainText('Could not load events.')
  await calendar.getByRole('button', { name: 'Reconnect Google' }).click()
  await expect(calendar.locator('.agenda')).toContainText('Recovered event')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0)

})

test('one header settings button in Browse and Edit, across widths and languages', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  for (const scenario of [
    { width: 1440, language: 'en', settings: 'Settings', edit: 'Edit workspace', menu: 'Workspace actions', layout: 'Tiles & grid', cancel: 'Cancel edits', discard: 'Discard edits' },
    { width: 1024, language: 'en', settings: 'Settings', edit: 'Edit workspace', menu: 'Workspace actions', layout: 'Tiles & grid', cancel: 'Cancel edits', discard: 'Discard edits' },
    { width: 420, language: 'ru', settings: 'Настройки', edit: 'Редактирование', menu: 'Действия рабочего пространства', layout: 'Плитки и сетка', cancel: 'Отменить правки', discard: 'Отменить правки' },
  ]) {
    await page.setViewportSize({ width: scenario.width, height: 900 })
    await page.evaluate(async (language) => {
      const { deck } = await chrome.storage.local.get('deck') as any
      deck.preferences.language = language
      deck.preferences.textSize = language === 'ru' ? 'xlarge' : 'normal'
      const profile = deck.profiles.find((entry: any) => entry.id === deck.active)
      profile.theme.mode = language === 'ru' ? 'paper' : 'graphite'
      for (const panel of profile.panels) panel.visible = true
      profile.bookmarksCollapsed = true
      profile.calendarCollapsed = true
      await chrome.storage.local.set({ deck })
    }, scenario.language)
    await page.reload()
    const gear = page.getByRole('button', { name: scenario.settings, exact: true })
    const edit = page.getByRole('switch', { name: scenario.edit })
    const menu = page.getByRole('button', { name: scenario.menu, exact: true })
    await expect(page.locator('.topbar .brand strong')).toBeVisible()
    for (const editing of [false, true]) {
      if (editing) { await edit.click(); await expect(edit).toBeChecked() }
      await expect(gear).toHaveCount(1)
      await expect(page.locator('header').getByRole('button', { name: scenario.settings, exact: true })).toBeVisible()
      await menu.click()
      await expect(page.getByRole('group', { name: scenario.menu })).toBeVisible()
      await expect(gear).toHaveCount(1)
      await expect(page.getByRole('group', { name: scenario.menu }).getByRole('button', { name: /Backup|Резервная копия|Settings|Настройки/ })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(menu).toBeFocused()
      await gear.click()
      const settings = page.getByRole('dialog', { name: scenario.settings, exact: true })
      await expect(settings.getByRole('heading', { name: scenario.layout, exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(settings).toHaveCount(0)
      await expect(gear).toBeFocused()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await page.getByRole('button', { name: scenario.cancel, exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: scenario.discard, exact: true }).click()
    await expect(edit).not.toBeChecked()
    for (const name of scenario.language === 'ru' ? ['Закладки', 'Календарь'] : ['Bookmarks', 'Calendar']) {
      const trigger = page.locator('header').getByRole('button', { name, exact: true })
      await trigger.click()
      if (scenario.width < 720) {
        await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(trigger).toBeFocused()
      } else {
        const panel = page.getByRole('complementary', { name, exact: true })
        await expect(panel).toBeVisible()
        await trigger.click()
        await expect(panel).toBeFocused()
        await panel.getByRole('button', { name: 'Close panel', exact: true }).click()
        await expect(panel).toHaveCount(0)
        await expect(trigger).toBeFocused()
      }
    }
  }
})

test('tile controls sit outside artwork and stay usable across layout modes', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  const edit = page.getByRole('switch', { name: 'Edit workspace' })
  for (const layout of ['Tiles', 'List', 'Free placement']) {
    await openSettings()
    await page.getByRole('group', { name: 'Tile layout' }).getByRole('button', { name: layout, exact: true }).click()
    await page.getByRole('button', { name: 'Apply', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const tile = page.locator('.tile-wrap').filter({ has: page.getByRole('button', { name: 'GitHub', exact: true }) }).first()
    await expect(tile.locator('.tile-controls')).toHaveCount(0)
    await edit.click()
    const controls = tile.locator('.tile-controls')
    await expect(controls).toBeVisible()
    const bounds = await tile.evaluate((element) => {
      const cover = element.querySelector('.tile')!.getBoundingClientRect()
      const tools = element.querySelector('.tile-controls')!.getBoundingClientRect()
      return { coverBottom: cover.bottom, controlsTop: tools.top }
    })
    expect(bounds.controlsTop).toBeGreaterThanOrEqual(bounds.coverBottom - 1)
    await page.getByRole('button', { name: 'Cancel edits', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Discard edits', exact: true }).click()
    await expect(edit).not.toBeChecked()
  }
})
