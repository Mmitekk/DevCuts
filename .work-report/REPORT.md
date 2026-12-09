<!-- work-report
scope: DevCuts
root: D:\GitHub\DevCuts
updated: 2026-12-09T18:20:46.624Z
status: done
-->

<!-- stage-list
[done] Дизайн и архитектура — изучены PinVideoBoard и PinFilmBoard, спроектирован монохромный сайт на GitHub Pages из папки media/
[done] Фронтенд и коллекции — реализована masonry-сетка, фильтры, просмотр видео, модальные окна папок-коллекций и автообновление
[done] Авто-синхронизация и CI — настроен наблюдатель с 8-секундной задержкой, GitHub Actions workflow и загрузка 30 медиафайлов
[done] Очистка и отчёт — удалён десктоп-виджет по запросу пользователя и зафиксирован отчёт в .work-report/
-->

# DevCuts

_Обновлено: 2026-12-09 23:20 · Статус: done · Область: DevCuts_

<!-- state -->
## Текущее состояние

**Где остановились:** Сайт DevCuts развёрнут на GitHub Pages (https://mmitekk.github.io/DevCuts/), 30 стартовых видео/скриншотов загружены, фоновый наблюдатель `tools/watch-and-push.ps1` работает и авто-запускается при входе в систему. Плавающий десктоп-виджет удалён по просьбе пользователя.

**Что проверено:** `node tools/build-manifest.mjs` и `node --check` для `js/app.js` и `tools/dev-server.mjs` пройдены без ошибок; деплой GitHub Actions `Deploy DevCuts to GitHub Pages` (`48364989439` с 30 медиафайлами и `48366249181`) завершился со статусом `completed success`; локальный наблюдатель зафиксировал `Push succeeded.` в `tools/watch.log`.

**Следующий шаг:** При добавлении новых скриншотов, видео или папок-коллекций в `D:\GitHub\DevCuts\media\` изменения автоматически пушатся через 8 секунд и пересобираются на GitHub Pages.

**Не повторять:** Не использовать десктоп-виджет WinForms поверх `run_command` (скрытая оболочка скрывает окно); не пушить `.github/workflows/*.yml` через HTTPS-токен без `workflow` scope (для workflow использовать SSH или GitHub Desktop).

<!-- stages -->
## Этапы

| Этап | Статус | Итог |
|---|---|---|
| Дизайн и архитектура | ✅ сделано | изучены PinVideoBoard и PinFilmBoard, спроектирован монохромный сайт на GitHub Pages из папки media/ |
| Фронтенд и коллекции | ✅ сделано | реализована masonry-сетка, фильтры, просмотр видео, модальные окна папок-коллекций и автообновление |
| Авто-синхронизация и CI | ✅ сделано | настроен наблюдатель с 8-секундной задержкой, GitHub Actions workflow и загрузка 30 медиафайлов |
| Очистка и отчёт | ✅ сделано | удалён десктоп-виджет по запросу пользователя и зафиксирован отчёт в .work-report/ |

<!-- howto -->
## Как продолжить

**Окружение:** Windows, Git, Node.js 22+, PowerShell 5.1, GitHub Pages (Source: GitHub Actions).

**Команды:**
- `node tools/build-manifest.mjs` — пересобрать `data/manifest.json` из `media/`
- `node tools/dev-server.mjs` — локальный сервер предпросмотра (`http://127.0.0.1:8942/`)
- `wscript.exe tools\Start-DevCuts-Watch.vbs` — тихий запуск фонового наблюдателя (также в автозагрузке Windows через `DevCuts-Watch.lnk`)

**Точки входа:** `index.html` → `js/app.js` + `css/style.css`; генератор манифеста `tools/build-manifest.mjs`; CI `.github/workflows/pages.yml`; авто-пуш `tools/watch-and-push.ps1`.

<!-- task:1 -->
## Задача 1 — Монохромная витрина DevCuts, авто-синхронизация папки media/ и удаление виджета — 2026-12-09

**Агент:** Gemini 4 Hydrogen (Medium)

### Запрос пользователя
> Создать монохромный сайт на GitHub Pages (`D:\GitHub\DevCuts`) в стиле `PinVideoBoard` и `PinFilmBoard` с Pinterest-сеткой, фильтрацией, короткими видео, папками-коллекциями в модальном окне, авто-коммитом и авто-пушем из локальной папки `media/` (с задержкой 5–10 секунд для пачек файлов) и автообновлением на сайте. Затем — убрать экспериментальный десктоп-виджет, оставить только синхронизацию папки и оформить отчёт по скиллу `work-report`.

### Что сделано
- Сверстан статический монохромный сайт в стиле `PinVideoBoard` / `PinFilmBoard`: masonry-раскладка, переключение монохром/цвет, вкладки (`Все`, `Скриншоты`, `Видео`, `Коллекции`), поиск (`/`), сортировка, лайтбокс/видеоплеер (`50% / 80% / ⤢`, `← / →`, `Esc`) и фоновый опрос `data/manifest.json` каждые 25 секунд.
- Реализован генератор манифеста `tools/build-manifest.mjs`: сканирует `media/`, считывает размеры изображений и даты коммитов из `git log`, собирает подпапки в карточки-коллекции с мозаикой и счётчиком.
- Настроен локальный наблюдатель `tools/watch-and-push.ps1` (запуск через `tools/Start-DevCuts-Watch.vbs` и ярлык `DevCuts-Watch.lnk` в автозагрузке Windows): задержка 8 секунд после последнего события, проверка блокировки файлов и `.git/index.lock`, `http.postBuffer=524288000`, авто-коммит и `git push` в `main`.
- Настроен workflow `.github/workflows/pages.yml` и переключён GitHub Pages репозитория `Mmitekk/DevCuts` на `build_type: workflow`.
- Стартовый пакет из 30 медиафайлов (`285.6 МБ`) автоматически закоммичен (`97b942d`), запушен и успешно опубликован на `https://mmitekk.github.io/DevCuts/`.
- По запросу пользователя полностью удалён функционал десктоп-виджета (`tools/drop-widget.ps1`, `tools/Start-DevCuts-DropWidget.vbs`, ярлык на рабочем столе, временные файлы и блок уведомлений в `watch-and-push.ps1`).

### Изменённые файлы
- `index.html`, `css/style.css`, `js/app.js` — монохромный интерфейс, masonry-сетка, фильтры, модалки просмотра и коллекций.
- `tools/build-manifest.mjs`, `tools/dev-server.mjs` — сборка `data/manifest.json` и локальный сервер.
- `tools/watch-and-push.ps1`, `tools/Start-DevCuts-Watch.vbs` — фоновый наблюдатель папки `media/` (8s debounce).
- `.github/workflows/pages.yml` — сборка и деплой на GitHub Pages.
- `.gitignore`, `media/.gitkeep`, `README.md` — игнорирование генерируемого манифеста/логов, документация.
- `.work-report/REPORT.md`, `.work-report/REPORT.html` — общий отчёт по проекту.

### Как проверить
- `node tools/build-manifest.mjs` — собирает `data/manifest.json` без ошибок.
- `node tools/dev-server.mjs` — открывает локальную версию на `http://127.0.0.1:8942/`.
- Открыть `https://mmitekk.github.io/DevCuts/` — отображаются загруженные видео и скриншоты.

### Решения и допущения
- `data/manifest.json` исключён из Git (`.gitignore`) и собирается в CI при каждом деплое, чтобы наблюдатель коммитил только `media/` без конфликтов слияния.
- Для точной хронологии при сортировке «Сначала новые» в CI используется `git log` по пути файла в `media/`.

### Открытые вопросы и риски
- Файлы в `media/` не должны превышать лимит GitHub в 100 МБ на файл (наблюдатель пишет предупреждение в `tools/watch.log` при размере > 95 МБ).

### Ответ пользователю
> Десктоп-виджет полностью удалён, оставлена только автоматическая синхронизация папки `D:\GitHub\DevCuts\media\`. Отчёт по работе создан и сохранён в `D:\GitHub\DevCuts\.work-report\REPORT.md` и `D:\GitHub\DevCuts\.work-report\REPORT.html`, все изменения закоммичены и отправлены на GitHub.
