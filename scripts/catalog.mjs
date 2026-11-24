import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import * as simple from 'simple-icons'
import {
  faMicrosoft,
  faWindows,
  faSlack,
  faAws,
  faLinkedin,
  faCodepen,
  faBlogger,
  faBloggerB,
} from '@fortawesome/free-brands-svg-icons'
const categories = {
  'Google & work':
    'Google|google|google.com|гугл;Chrome|googlechrome||хром;Gmail|gmail|mail.google.com|гмейл;Calendar|googlecalendar|calendar.google.com|календарь гугл;Drive|googledrive|drive.google.com|гугл диск;Docs|googledocs|docs.google.com|гугл документы;Sheets|googlesheets||гугл таблицы;Slides|googleslides||гугл презентации;Meet|googlemeet|meet.google.com;Maps|googlemaps|maps.google.com;Photos|googlephotos|photos.google.com;Translate|googletranslate|translate.google.com;Microsoft|microsoft|microsoft.com;Windows|windows;Outlook|microsoftoutlook|outlook.com;Teams|microsoftteams|teams.microsoft.com;OneDrive|microsoftonedrive|onedrive.live.com;Word|microsoftword;Excel|microsoftexcel;PowerPoint|microsoftpowerpoint;Microsoft 365|microsoft365|microsoft365.com;Notion|notion|notion.so,notion.com|ноушн;Slack|slack|slack.com|слак;Zoom|zoom|zoom.us|зум;Trello|trello|trello.com;Jira|jira|jira.com;Confluence|confluence|confluence.atlassian.com;Blogger|blogger|blogger.com,blogspot.com;Blogger B|blogger-b',
  'AI & development':
    'ChatGPT|openai|chatgpt.com,openai.com|чатгпт,openai;Claude|claude|claude.ai|клод;Gemini|googlegemini|gemini.google.com|джемини;Google Antigravity|googleantigravity|antigravity.google;GitHub|github|github.com|гитхаб,гитхуб;GitHub Copilot|githubcopilot|copilot.github.com|копайлот;GitLab|gitlab|gitlab.com|гитлаб;Bitbucket|bitbucket|bitbucket.org;Replit|replit|replit.com;Cursor|cursor|cursor.com;VS Code|visualstudiocode|code.visualstudio.com;Continue|continue|continue.dev;Ollama|ollama|ollama.com;Hugging Face|huggingface|huggingface.co;n8n|n8n|n8n.io;Flowise|flowise|flowiseai.com;Stack Overflow|stackoverflow|stackoverflow.com;CodePen|codepen|codepen.io;Postman|postman|postman.com;Figma|figma|figma.com|фигма;Canva|canva|canva.com|канва',
  Infrastructure:
    'Google Cloud|googlecloud|cloud.google.com;AWS|amazonwebservices|aws.amazon.com;Azure|microsoftazure|azure.microsoft.com;Hetzner|hetzner|hetzner.com;DigitalOcean|digitalocean|digitalocean.com;Cloudflare|cloudflare|cloudflare.com;Docker|docker|docker.com|докер;Kubernetes|kubernetes|kubernetes.io;Terraform|terraform|terraform.io;OpenTofu|opentofu|opentofu.org;Ansible|ansible|ansible.com;Linux|linux|linux.org|линукс;Ubuntu|ubuntu|ubuntu.com;Debian|debian|debian.org;Red Hat|redhat|redhat.com;Proxmox|proxmox|proxmox.com;VMware|vmware|vmware.com;Grafana|grafana|grafana.com;Prometheus|prometheus|prometheus.io;Zabbix|zabbix|zabbix.com;PostgreSQL|postgresql|postgresql.org;Redis|redis|redis.io',
  'Learning & careers':
    'Coursera|coursera|coursera.org;Udemy|udemy|udemy.com;edX|edx|edx.org;freeCodeCamp|freecodecamp|freecodecamp.org;roadmap.sh|roadmapdotsh|roadmap.sh;LinkedIn|linkedin|linkedin.com|линкедин;CV.lv|cvlv|cv.lv;GitHub Learning|githublearning|skills.github.com',
  'Social & media':
    'YouTube|youtube|youtube.com|ютуб;YouTube Music|youtubemusic|music.youtube.com;Spotify|spotify|spotify.com|спотифай;Twitch|twitch|twitch.tv;Discord|discord|discord.com|дискорд;Telegram|telegram|telegram.org,t.me|телеграм;WhatsApp|whatsapp|whatsapp.com|ватсап;Signal|signal|signal.org;Reddit|reddit|reddit.com;Facebook|facebook|facebook.com;Instagram|instagram|instagram.com|инстаграм;TikTok|tiktok|tiktok.com|тикток;Netflix|netflix|netflix.com;Steam|steam|steampowered.com;TMDB|themoviedatabase|themoviedb.org;Seasonvar|seasonvar|seasonvar.ru',
  Local:
    'SS.lv|sslv|ss.lv;Dokobit|dokobit|dokobit.com;GrapheneOS|grapheneos|grapheneos.org;Hermes Phone|hermesphone;TaxSolutions|taxsolutions;A-Z Care|azcare;Personal Hub|personalhub',
}
const symbols = {
  'Bookmarks & navigation':
    'bookmark:закладка folder:папка star:звезда compass:компас home:дом globe:глобус link:ссылка search:поиск map-pin:метка',
  'Work & documents':
    'file-text:документ briefcase:работа clipboard:буфер printer:принтер pencil:карандаш notebook-pen:блокнот sheets:таблица table:таблица',
  'Development & terminal':
    'code:код terminal:терминал bug:ошибка git-branch:ветка binary:двоичный brackets:скобки cpu:процессор database:база',
  'Cloud & servers':
    'cloud:облако server:сервер network:сеть wifi:вайфай bluetooth:блютуз hard-drive:диск router:маршрутизатор ethernet-port:порт',
  Security:
    'shield:щит key:ключ lock:замок fingerprint:отпечаток eye:глаз shield-check:защита scan-face:биометрия',
  'Calendar & time':
    'calendar:календарь clock:часы alarm-clock:будильник timer:таймер hourglass:песочные-часы calendar-days:даты',
  Communication:
    'mail:конверт message-circle:сообщение phone:телефон users:люди video:видео megaphone:рупор send:отправить',
  Learning:
    'book:книга graduation-cap:выпуск lightbulb:идея library:библиотека microscope:микроскоп languages:языки flask-conical:колба',
  'Finance & shopping':
    'wallet:кошелёк shopping-cart:корзина credit-card:карта banknote:деньги receipt:чек shopping-bag:покупки chart-line:график',
  'Transport & travel':
    'ticket:билет plane:самолёт train-front:поезд car:автомобиль bike:велосипед bus:автобус luggage:багаж ship:корабль',
  'Health & sports':
    'heart-pulse:пульс dumbbell:гантель stethoscope:стетоскоп pill:таблетка trophy:кубок medal:медаль activity:активность',
  'Music, movies & games':
    'music:музыка film:кино gamepad-2:геймпад headphones:наушники camera:камера clapperboard:хлопушка microphone:микрофон mic:микрофон',
  'Animals, food & nature':
    'paw-print:лапа cat:кот dog:собака leaf:лист tree-pine:ель coffee:кофе pizza:пицца apple:яблоко mountain:гора sun:солнце',
  'Arrows, shapes & symbols':
    'arrow-up:вверх arrow-down:вниз arrow-left:влево arrow-right:вправо circle:круг square:квадрат triangle:треугольник plus:плюс check:галочка x:крестик heart:сердце',
}
const fallback = {
  microsoft: faMicrosoft,
  windows: faWindows,
  slack: faSlack,
  amazonwebservices: faAws,
  linkedin: faLinkedin,
  codepen: faCodepen,
  blogger: faBlogger,
  'blogger-b': faBloggerB,
}
const fallbackColor = {
  microsoft: '737373',
  windows: '0078D4',
  slack: '611F69',
  amazonwebservices: 'FF9900',
  linkedin: '0A66C2',
  codepen: '202124',
  blogger: 'E86000',
  'blogger-b': 'E86000',
}
for (const [slug, value] of Object.entries(fallback))
  if (!value) throw new Error('Missing Font Awesome icon: ' + slug)
const simpleBySlug = new Map(
  Object.values(simple)
    .filter((x) => x?.slug)
    .map((x) => [x.slug, x]),
)
const catalog = []
const report = []
await mkdir('public/catalog', { recursive: true })
await mkdir('public/notices', { recursive: true })
for (const [category, lines] of Object.entries(categories))
  for (const line of lines.split(';')) {
    const [name, slug, domain = '', alias = ''] = line.split('|')
    const icon = simpleBySlug.get(slug)
    const alternate = fallback[slug]
    const licenseOk =
      icon &&
      (!icon.license ||
        ['CC0-1.0', 'MIT', 'ISC', 'Apache-2.0'].includes(icon.license.type))
    if (!licenseOk && !alternate) {
      report.push(name + (icon ? ' (license: ' + icon.license.type + ')' : ''))
      continue
    }
    const id = 'brand-' + slug
    const [width, height, , , paths] = alternate?.icon ?? []
    const svg = licenseOk
      ? icon.svg.replace('<path', '<path fill="#' + icon.hex + '"')
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><!-- Font Awesome Free by Fonticons, Inc. https://fontawesome.com/license/free (CC BY 4.0); colored for TabDeck -->${[
          paths,
        ]
          .flat()
          .map((path) => `<path fill="#${fallbackColor[slug]}" d="${path}"/>`)
          .join('')}</svg>`
    await writeFile('public/catalog/' + id + '.svg', svg)
    const metadata = licenseOk
      ? {
          source: icon.source,
          license: icon.license ?? null,
          guidelines: icon.guidelines ?? null,
        }
      : {
          source:
            'https://fontawesome.com/icons/' +
            alternate.iconName +
            '?f=brands&s=solid',
          license: {
            type: 'CC-BY-4.0',
            url: 'https://fontawesome.com/license/free',
          },
          guidelines: null,
        }
    catalog.push({
      id,
      name,
      category,
      domains: domain.split(',').filter(Boolean),
      aliases: alias.split(',').filter(Boolean),
      ...metadata,
    })
  }
for (const [category, lines] of Object.entries(symbols))
  for (const line of lines.split(' ')) {
    const [slug, alias] = line.split(':')
    const svg = await readFile(
      'node_modules/lucide-static/icons/' + slug + '.svg',
      'utf8',
    ).catch((error) => {
      if (error.code !== 'ENOENT') throw error
      return ''
    })
    if (!svg) continue
    const id = 'icon-' + slug
    await writeFile('public/catalog/' + id + '.svg', svg)
    catalog.push({
      id,
      name: slug.replace(/-/g, ' '),
      category,
      domains: [],
      aliases: [alias.replace(/-/g, ' ')],
    })
  }
await writeFile('src/catalog.json', JSON.stringify(catalog, null, 2) + '\n')
await writeFile(
  'src/brand-domains.json',
  JSON.stringify(
    catalog
      .filter(
        (x) => x.domains.length || /^brand-googles(heets|lides)$/.test(x.id),
      )
      .map(({ id, name, domains }) => ({ id, name, domains })),
  ) + '\n',
)
await writeFile(
  'docs/catalog-coverage.md',
  '# Покрытие каталога\n\nTXT со списком иконок отсутствовал в доступном рабочем пространстве. Обработано строк TXT: 0. Использован стартовый список из задания.\n\n- Логотипы: ' +
    catalog.filter((x) => x.id.startsWith('brand-')).length +
    '\n- Пиктограммы: ' +
    catalog.filter((x) => x.id.startsWith('icon-')).length +
    '\n- Бренды стартового списка без включённого точного знака: ' +
    report.length +
    '\n\n' +
    report.map((name) => '- ' + name).join('\n') +
    '\n\nДля отсутствующих знаков доступны загрузка, буква и нейтральные пиктограммы.\n',
)
for (const [file, dest] of [
  ['@fortawesome/free-brands-svg-icons/LICENSE.txt', 'font-awesome.txt'],
  ['lucide-static/LICENSE', 'lucide.txt'],
  ['simple-icons/LICENSE.md', 'simple-icons.txt'],
  ['simple-icons/DISCLAIMER.md', 'simple-icons-disclaimer.md'],
])
  await copyFile('node_modules/' + file, 'public/notices/' + dest)
