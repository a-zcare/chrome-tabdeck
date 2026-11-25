# Top Deck · композиция и кнопки

Сравнение собрано из production-сборок в Chromium на одинаковом наборе данных. До — коммит `d877206`. В демонстрационном наборе есть длинные названия, плитки трёх размеров, вложенные папки Chrome, заметка и локальные события. Настройки и архивы используют прежнюю схему. Пресеты Medium и Large теперь дают ширину 108 и 164 px. Пользовательские размеры и оформление сохраняются.

| Экран | До | После |
| --- | --- | --- |
| Новая вкладка 1440 px | [До](before/compact-1440.png) | [После](after/compact-1440.png) |
| Новая вкладка 1024 px | [До](before/compact-1024.png) | [После](after/compact-1024.png) |
| Новая вкладка 420 px | [До](before/compact-420.png) | [После](after/compact-420.png) |
| Edit | [До](before/editing.png) | [После](after/editing.png) |
| Настройки 1440 px | [До](before/settings-layout-en.png) | [После](after/settings-layout-en.png) |
| Настройки 1024 px | [До](before/settings-layout-1024.png) | [После](after/settings-layout-1024.png) |
| Настройки 420 px, RU | [До](before/settings-narrow-ru.png) | [После](after/settings-narrow-ru.png) |
| Закладки Chrome и календарь | [До](before/calendar-under-bookmarks.png) | [После](after/calendar-under-bookmarks.png) |
| Paper | [До](before/light-theme.png) | [После](after/light-theme.png) |

[Paper на русском, 420 px](after/workspace-420-ru.png) · [Список](after/list.png) · [Свободная раскладка](after/free.png) · [Поиск](after/mini-search.png) · [Карточки тем](after/settings-themes-graphite.png)

Шапка использует компактные иконки с подсказками и видимым фокусом. Шестерёнка остаётся единственным входом в настройки. Одно раскрытие на группу или папку. В Edit инструменты плитки размещены под обложкой, а в диалогах сохранение, отмена и удаление имеют разные роли.

Команды проверки — `npm test`, `npm run package` и `TABDECK_LIVE_HOLIDAYS=1 npm run test:browser`. Тесты проверяют единственную видимую кнопку настроек с открытым и закрытым меню, в Edit, на трёх ширинах и в двух языках. Отдельный тест проверяет, что инструменты плитки расположены за пределами кнопки с обложкой в трёх раскладках.
