# Google Calendar в TabDeck

1. Для публикации сначала создайте черновик расширения в Chrome Web Store Developer Dashboard, загрузив стандартный ZIP. На странице пакета скопируйте открытый ключ. Этот ключ задаёт стабильный ID распакованной версии для разработки и проверки OAuth. Для частной установки вне магазина можно создать собственную пару ключей.
2. Создайте проект Google Cloud, включите **Google Calendar API**, настройте экран согласия Google Auth Platform и добавьте тестовых пользователей, если приложение работает в режиме тестирования.
3. Создайте OAuth Client ID типа **Chrome Extension** и укажите ID расширения. Добавьте области `https://www.googleapis.com/auth/calendar.calendarlist.readonly` и `https://www.googleapis.com/auth/calendar.events.readonly`. Первая нужна для списка календарей, вторая для чтения событий. [Области доступа Calendar API](https://developers.google.com/workspace/calendar/api/auth)
4. Передайте два значения только в окружение сборки. Ключ должен быть в Base64 DER SPKI, без заголовков PEM.

```sh
TABDECK_GOOGLE_CLIENT_ID='your-client.apps.googleusercontent.com' \
TABDECK_EXTENSION_KEY='base64-public-key' \
npm run package:oauth
```

Скрипт выведет ожидаемый ID и запишет `key` и `oauth2` в `dist/manifest.json`. Сверьте выведенный ID с `chrome://extensions`. Смена ключа создаёт новый ID и отдельное хранилище. Перед первым переходом со сборки без ключа сделайте ZIP-копию рабочего пространства. [Документация Chrome по ключу](https://developer.chrome.com/docs/extensions/reference/manifest/key)

Если пакет предназначен только для локальных установок, сгенерируйте ключ и вычислите ID так, прежде чем создавать клиент OAuth. Закрытый ключ храните вне репозитория.

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out tabdeck-private.pem
openssl pkey -in tabdeck-private.pem -pubout -outform DER -out tabdeck-public.der
sha256sum tabdeck-public.der | cut -c 1-32 | tr '0-9a-f' 'a-p'
base64 -w0 tabdeck-public.der
```

Откройте **Настройки → Календарь → Подключить Google** в Chrome с тестовым аккаунтом. Подтвердите доступ, выберите календари и обновите период. Проверяйте покрытие и время обновления в календаре. При отключении TabDeck удаляет локальный кэш и очищает токены Chrome Identity для расширения. Доступ в аккаунте можно отозвать на странице подключений Google.

Проверены пагинация, ошибки HTTP, экземпляр повторяющегося события и даты событий на весь день на тестовых ответах. Вход, выдачу разрешения и чтение календаря живого аккаунта должен проверить владелец после создания клиента. [Manifest oauth2](https://developer.chrome.com/docs/extensions/reference/manifest/oauth2) · [Calendar Events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)
