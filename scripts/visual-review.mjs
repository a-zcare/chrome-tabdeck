import { chromium } from '@playwright/test'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const out = resolve(process.env.TABDECK_SCREENSHOT_DIR ?? 'docs/top-deck')
await mkdir(out, { recursive: true })
const root = await mkdtemp(join(tmpdir(), 'top-deck-visual-'))
const ext = join(root, 'extension')
await cp(resolve(process.env.TABDECK_DIST ?? 'dist'), ext, { recursive: true })
const manifestPath = join(ext, 'manifest.json')
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
manifest.permissions = [...new Set([...manifest.permissions, 'bookmarks'])]
manifest.optional_permissions = manifest.optional_permissions.filter((permission) => permission !== 'bookmarks')
await writeFile(manifestPath, JSON.stringify(manifest))
const context = await chromium.launchPersistentContext(join(root, 'profile'), {
  executablePath: process.env.TABDECK_CHROME,
  headless: true,
  channel: "chromium",
  viewport: { width: 1440, height: 900 },
  args: ['--no-sandbox', '--disable-extensions-except=' + ext, '--load-extension=' + ext],
})
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  console.log('extension ready')
  const origin = 'chrome-extension://' + new URL(worker.url()).host
  const folder = await worker.evaluate(async () => {
    const root = (await chrome.bookmarks.getTree())[0]
    const parent = await chrome.bookmarks.create({ parentId: root.children?.[0]?.id ?? root.id, title: 'Рабочие папки' })
    const nested = await chrome.bookmarks.create({ parentId: parent.id, title: 'Инструменты' })
    await chrome.bookmarks.create({ parentId: nested.id, title: 'GitHub', url: 'https://github.com' })
    await chrome.bookmarks.create({ parentId: nested.id, title: 'Figma', url: 'https://figma.com' })
    return [root.children?.[0]?.id, parent.id, nested.id].filter(Boolean)
  })
  console.log('bookmark fixture ready')
  const page = await context.newPage()
  await page.goto(origin + '/index.html')
  await page.waitForSelector('.workspace .tile')
  console.log('workspace ready')
  const setup = page.getByRole('button', { name: 'Skip setup' })
  if (await setup.isVisible().catch(() => false)) {
    await page.screenshot({ path: join(out, 'first-run.png') })
    await setup.click()
  }
  await page.evaluate(async (expanded) => {
    const { deck } = await chrome.storage.local.get('deck')
    const p = deck.profiles.find((entry) => entry.id === 'work')
    const extras = [
      ['Docs и проектные заметки для команды', 'https://docs.google.com', 'google.webp'],
      ['Материалы исследования рынка и интервью', 'https://www.notion.so', 'claude.webp'],
      ['Тестирование пользовательских сценариев', 'https://www.figma.com', 'figma.webp'],
      ['Музыка для сосредоточенной работы', 'https://music.youtube.com', 'youtubemusic.webp'],
    ]
    const [template] = p.tiles
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: deck.preferences.zone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date())
    const [year, month, day] = today.split('-').map(Number)
    deck.localEvents = [
      { id: 'visual-planning', title: 'Design review', start: today + 'T09:00:00Z', end: today + 'T10:00:00Z' },
      { id: 'visual-checkpoint', title: 'Release checkpoint', start: today, end: new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10) },
    ]
    deck.birthdays.push({ id: 'visual-birthday', name: 'Alex Rivera', month, day, remind: false, own: false })
    deck.notes.push({
      id: 'visual-note',
      title: 'Design review notes',
      body: 'Collect questions before opening the project in Figma.',
      tags: ['research'],
    })
    for (const [index, [title, url, image]] of extras.entries())
      p.tiles.push({ ...structuredClone(template), id: `visual-${index}`, title, url, image: { gallery: image }, pos: { x: index * 2, y: 0, w: 2, h: 2 } })
    p.groups[0].name = 'Рабочие инструменты'
    p.groups.push({ id: 'visual-research', name: 'Планирование и исследования', collapsed: false, style: {}, pos: { x: 0, y: 8, w: 12, h: 5 } })
    p.tiles.find((tile) => tile.id === 'visual-1').group = 'visual-research'
    p.tiles.find((tile) => tile.id === 'visual-2').group = 'visual-research'
    p.tiles.find((tile) => tile.id === 'visual-3').group = 'visual-research'
    p.tiles.find((tile) => tile.id === 'visual-1').sizing = { size: 'medium' }
    p.tiles.find((tile) => tile.id === 'visual-3').sizing = { size: 'small' }

    p.tiles.find((tile) => tile.id === 'visual-2').note = 'visual-note'
    p.expandedBookmarks = expanded
    p.panels.find((panel) => panel.id === 'bookmarks').visible = true
    p.panels.find((panel) => panel.id === 'calendar').visible = true
    p.calendarUnderBookmarks = true
    p.calendarCollapsed = false
    p.calendarMode = 'month'
    p.bookmarksCollapsed = false
    deck.preferences.language = 'en'
    await chrome.storage.local.set({ deck, onboarding: false })
  }, folder)
  await page.reload()
  await page.waitForSelector('.workspace .tile')
  await page.screenshot({ path: join(out, 'compact-1440.png'), fullPage: true })
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.screenshot({ path: join(out, 'compact-1024.png'), fullPage: true })
  await page.setViewportSize({ width: 768, height: 900 })
  await page.screenshot({ path: join(out, 'compact-768.png'), fullPage: true })
  await page.setViewportSize({ width: 420, height: 860 })
  await page.screenshot({ path: join(out, 'compact-420.png'), fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(async () => { const { deck } = await chrome.storage.local.get('deck'); deck.profiles.find((p) => p.id === 'work').theme.mode = 'paper'; await chrome.storage.local.set({ deck }) })
  await page.reload()
  await page.waitForSelector('.workspace .tile')
  await page.screenshot({ path: join(out, 'light-theme.png'), fullPage: true })
  await page.evaluate(async () => { const { deck } = await chrome.storage.local.get('deck'); deck.profiles.find((p) => p.id === 'work').theme.mode = 'graphite'; await chrome.storage.local.set({ deck }) })
  await page.reload()
  await page.waitForSelector('.workspace .tile')
  if (!process.env.TABDECK_BASELINE) {
    await page.locator('.topdeck-rail').screenshot({
      path: join(out, 'calendar-under-bookmarks.png'),
      style: '.topbar { position: static !important; }',
    })
    await page.evaluate(() => window.scrollTo(0, 0))
    const actions = page.getByRole('button', { name: 'Workspace actions', exact: true })
    await actions.click()
    await page.screenshot({ path: join(out, 'workspace-actions.png') })
    await actions.click()
    await actions.click()
    await page.getByRole('button', { name: 'Open calendar', exact: true }).click()
    const calendar = page.getByRole('dialog', { name: 'Calendar', exact: true })
    await calendar.getByLabel('View', { exact: true }).selectOption('month')
    for (const [width, height] of [[1440, 900], [1024, 768], [420, 860]]) {
      await page.setViewportSize({ width, height })
      await page.screenshot({ path: join(out, 'calendar-' + width + '.png') })
    }
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
    if (process.env.TABDECK_LEGACY_MENU) {
      await actions.click()
      await page.getByRole('button', { name: 'Backup', exact: true }).click()
    } else {
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Backup', exact: true }).click()
    }
    await page.getByRole('button', { name: 'Restore Top Deck', exact: true }).click()
    await page.getByLabel('Top Deck backup file').waitFor()
    await page.screenshot({ path: join(out, 'backup.png') })
    await page.keyboard.press('Escape')
    const search = page.getByRole('combobox', { name: 'Search workspace' })
    await search.fill('github')
    await page.waitForSelector('.search-result')
    await page.screenshot({ path: join(out, 'mini-search.png'), fullPage: true })
    await search.fill('design')
    await page.getByRole('option', { name: /Design review notes/ }).waitFor()
    await page.getByRole('option', { name: /Design review.*Calendar events/ }).waitFor()
    await page.screenshot({ path: join(out, 'mixed-search.png') })
    await page.keyboard.press('Escape')
    await search.fill('')
    await page.getByRole('switch', { name: 'Edit workspace' }).click()
    await page.getByRole('button', { name: 'Save edits' }).waitFor()
    await page.getByRole('switch', { name: 'Notes · Visible' }).click()
    await page.getByRole('group', { name: 'Notes · Side' }).getByRole('button', { name: 'Left' }).click()
    await page.screenshot({ path: join(out, 'editing.png'), fullPage: true })
    await page.getByRole('button', { name: 'Save edits' }).click()
    await page.getByRole('switch', { name: 'Edit workspace' }).waitFor()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('heading', { name: 'Tiles & grid' }).waitFor()
    await page.screenshot({ path: join(out, 'settings-layout-en.png') })
    await page.getByRole('button', { name: 'Profiles', exact: true }).click()
    await page.getByRole('heading', { name: 'Profiles' }).waitFor()
    await page.screenshot({ path: join(out, 'settings-profiles.png') })
    await page.getByRole('button', { name: 'Layout', exact: true }).click()
    await page.getByRole('heading', { name: 'Tiles & grid' }).waitFor()
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.screenshot({ path: join(out, 'settings-layout-1024.png') })
    await page.setViewportSize({ width: 420, height: 860 })
    await page.screenshot({ path: join(out, 'settings-layout-420.png') })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: 'Appearance', exact: true }).click()
    await page.getByRole('heading', { name: 'Themes' }).waitFor()
    await page.screenshot({ path: join(out, 'settings-themes-graphite.png') })
    await page.getByRole('button', { name: 'Paper', exact: true }).click()
    await page.screenshot({ path: join(out, 'settings-themes-paper.png') })
    await page.getByRole('button', { name: 'Custom', exact: true }).click()
    await page.getByLabel('Background').fill('#172638')
    await page.getByLabel('Text', { exact: true }).fill('#f0f5fc')
    await page.getByLabel('Accent').fill('#76dfc0')
    await page.screenshot({ path: join(out, 'custom-theme.png') })
    await page.getByRole('button', { name: 'Paper', exact: true }).click()
    await page.getByLabel('Text size').selectOption('xlarge')
    await page.getByLabel('Language').selectOption('ru')
    await page.getByRole('button', { name: 'Оформление', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Раскладка', exact: true }).click()
    await page.screenshot({ path: join(out, 'settings-layout-ru.png') })
    await page.setViewportSize({ width: 420, height: 860 })
    await page.screenshot({ path: join(out, 'settings-narrow-ru.png') })
    await page.getByRole('button', { name: 'Применить', exact: true }).click()
    await page.getByRole('dialog', { name: 'Настройки' }).waitFor({ state: 'hidden' })
    await page.screenshot({ path: join(out, 'workspace-420-ru.png'), fullPage: true })
    if (process.env.TABDECK_LAYOUT_SAMPLES) {
      await page.setViewportSize({ width: 1440, height: 900 })
      for (const layout of ['list', 'free']) {
        await page.evaluate(async (layout) => {
          const { deck } = await chrome.storage.local.get('deck')
          const profile = deck.profiles.find((item) => item.id === deck.active)
          profile.layout = layout
          profile.theme.mode = 'graphite'
          deck.preferences.language = 'en'
          deck.preferences.textSize = 'normal'
          await chrome.storage.local.set({ deck })
        }, layout)
        await page.reload()
        await page.waitForSelector('.workspace.' + layout + ' .tile')
        await page.screenshot({ path: join(out, layout + '.png'), fullPage: true })
      }
    }
  }
  console.log('Screenshots saved in docs/top-deck from the unpacked built extension.')
} finally {
  await context.close()
  await rm(root, { recursive: true, force: true })
}
