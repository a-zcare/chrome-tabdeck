import { chromium } from '@playwright/test'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
const out=resolve('docs/top-deck'); await mkdir(out,{recursive:true})
const root=join(tmpdir(),'top-deck-shots-'+Date.now());const ext=join(root,'extension');await cp(resolve('dist'),ext,{recursive:true})
const manifest=JSON.parse(await readFile(join(ext,'manifest.json'),'utf8'));manifest.permissions.push('bookmarks');manifest.optional_permissions=manifest.optional_permissions.filter(x=>x!=='bookmarks');await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest))
const context=await chromium.launchPersistentContext(join(root,'profile'),{executablePath:process.env.TABDECK_CHROME,headless:true,viewport:{width:1440,height:960},args:['--no-sandbox','--disable-extensions-except='+ext,'--load-extension='+ext]})
const ensurePanel=async(page,name,on)=>{const button=page.getByRole('button',{name,exact:true});const pressed=await button.getAttribute('aria-pressed');if((pressed==='true')!==on)await button.click()}
try {
 const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker');const origin='chrome-extension://'+new URL(worker.url()).host;const page=await context.newPage();await page.goto(origin+'/index.html');await page.waitForSelector('.workspace .tile');await page.getByRole('button',{name:'Skip setup'}).click()
 await page.evaluate(async()=>{const folder=await chrome.bookmarks.create({parentId:'1',title:'Design'});await chrome.bookmarks.create({parentId:folder.id,title:'Figma',url:'https://figma.com'})});await page.reload();await page.waitForSelector('.workspace .tile')
 await ensurePanel(page,'Chrome bookmarks',false);await ensurePanel(page,'Calendar',false);await page.screenshot({path:join(out,'compact.png'),fullPage:true})
 await ensurePanel(page,'Chrome bookmarks',true);await ensurePanel(page,'Calendar',true);await page.getByRole('button',{name:'Bookmarks bar'}).click();await page.getByRole('button',{name:'Design',timeout:10000}).click();await page.waitForTimeout(350);await page.screenshot({path:join(out,'compact-rail.png'),fullPage:true})
 await page.getByRole('button',{name:'Settings'}).click();await page.screenshot({path:join(out,'quick-menu.png'),fullPage:true});await page.getByRole('menuitem',{name:'Customize tab'}).click();await page.screenshot({path:join(out,'settings.png'),fullPage:true})
 const theme=page.getByLabel('Theme',{exact:true});await theme.selectOption('light');await page.screenshot({path:join(out,'light-theme.png'),fullPage:true});await theme.selectOption('custom');await page.screenshot({path:join(out,'custom-theme.png'),fullPage:true});await page.getByRole('button',{name:'Layout & panels'}).click();await page.getByLabel('Tile size').selectOption('custom');await page.getByLabel('Tile width').fill('112');await page.getByLabel('Tile height').fill('124');await page.getByLabel('Columns').selectOption('4');await page.screenshot({path:join(out,'layout-sizing.png'),fullPage:true})
} finally {await context.close()}
