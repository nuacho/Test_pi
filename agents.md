# agents.md — Todo List (todo-list-vue, monorepo apps/backend + apps/frontend)

## Что это

Приложение «Список задач»: **Vue 3** (Composition API) + **Vite** + **Tailwind CSS 4**
на фронтенде и **Node.js-бэкенд без внешних зависимостей** со встроенным
**SQLite** (`node:sqlite`, требуется Node ≥ 22.13) на бэкенде.
Интерфейс на русском. Задачи хранятся в **общей таблице БД на всех**
(без аутентификации и привязки к пользователю), фронтенд забирает их через API.

## Текущий статус

- Monorepo-рефакторинг закоммичен и запушен: `31de722` в `origin/main`
  (репозиторий `git@github.com:nuacho/Test_pi.git`).
- Прод задеплоен и проверен (2026-11-30): API и статика отвечают на
  https://nuacho.hopto.org, CRUD через прод-API работает (UTF-8 корректен),
  volume с SQLite переживает перезапуск контейнера.

## Структура проекта (monorepo, npm workspaces)

```
package.json                — корневой: workspaces apps/*, скрипты dev:backend / dev:frontend / build / start
package-lock.json
Dockerfile                  — multi-stage: сборка фронтенда → рантайм с backend + dist
docker-compose.yml          — прод: образ, volume todo-data для SQLite, nginx-proxy
deploy.sh                   — деплой на удалённый сервер по SSH
apps/
  backend/                  — бэкенд (отдельная кодовая база, без зависимостей в package.json)
    package.json            — @todo/backend, скрипты start/dev → node src/server.js
    src/
      server.js             — HTTP-сервер: API /api/* + раздача статики dist (SPA-fallback),
                              защита от path traversal, лимит тела запроса 10 КБ
      db.js                 — SQLite (node:sqlite), таблица todos, CRUD-функции
    data/                   — файл БД todos.db (создаётся автоматически, в .gitignore)
  frontend/                 — фронтенд
    package.json            — @todo/frontend (vue, vite, tailwindcss)
    index.html              — точка входа SPA
    vite.config.js          — Vite + vue + tailwind; dev-прокси /api → http://localhost:3001
    src/
      main.js, App.vue, style.css
      components/           — TodoHeader, TodoForm, TodoList, TodoItem, TodoFooter
      composables/useTodos.js — вся логика: загрузка из API, оптимистичные обновления,
                                фильтры, обработка ошибок (без localStorage)
      utils/plural.js       — плюрализация («1 задача / 2 задачи / 5 задач»)
```

## API бэкенда (порт 3001 локально, 3000 в проде)

Аутентификация — сессии в SQLite, токен в HttpOnly-куке `todo_session`
(дизайн и решения — см. спек `docs/tasks/2026-11-30-user-auth.md`):

| Метод | Путь | Действие |
|---|---|---|
| POST | `/api/auth/register` | регистрация `{username, password}` (логин 3–32 `[a-zA-Z0-9_.-]`, пароль ≥ 8); 409 если занят; первый пользователь получает старые безличные задачи |
| POST | `/api/auth/login` | вход; 401 при неверных данных |
| POST | `/api/auth/logout` | выход (удаление сессии) |
| GET | `/api/auth/me` | `{id, username}` текущего пользователя или 401 |

Все `/api/todos*` требуют сессию (иначе 401) и работают только с задачами
tекущего пользователя. Пароли — scrypt (`node:crypto`), в БД только хеши;
в sessions хранится sha256 токена. TTL сессии 7 дней (скользящий).

Задачи:

| Метод | Путь | Действие |
|---|---|---|
| GET | `/api/todos` | список всех задач |
| POST | `/api/todos` | создать `{ text }` (пустые/длиннее 200 символов → 400) |
| PATCH | `/api/todos/:id` | обновить `{ text?, done? }` (пустой text удаляет задачу) |
| DELETE | `/api/todos/:id` | удалить задачу |
| DELETE | `/api/todos/done` | очистить выполненные |
| DELETE | `/api/todos` | очистить всё |

Формат задачи: `{ id, text, done, created_at }`. Таблица SQLite:

```sql
CREATE TABLE todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)
```

Путь к БД: переменная окружения `DB_PATH` (по умолчанию `apps/backend/data/todos.db`).
Каталог `apps/backend/data/` и `*.db` — в `.gitignore`; в docker-compose
к файлу подключён volume `todo-data:/app/apps/backend/data` (данные переживают
пересоздание контейнера; фактическое имя volume на сервере с префиксом
проекта — `todo-app_todo-data`). Путь к раздаваемой статике — `STATIC_DIR`
(по умолчанию `apps/frontend/dist`).

## Функционал фронтенда

- **Загрузка** — при старте `GET /api/todos`, показ ошибки при недоступном API.
- **Добавление** — `TodoForm.vue`, `POST /api/todos`, пустые значения игнорируются.
- **Отметка выполнения** — чекбокс, оптимистичный `PATCH { done }`.
- **Редактирование** — инлайн, оптимистичный `PATCH { text }`.
- **Удаление** — `DELETE /api/todos/:id`, оптимистично с откатом при ошибке.
- **Фильтры** — «Все / Активные / Готовые» (чисто клиентские, `filter: all | active | done`).
- **Счётчики** — активные/готовые/всего, русская плюрализация (`plural.js`).
- **Массовые действия** — «Очистить готовые», «Очистить всё» через DELETE.
- Всё работает через относительный `/api`: в dev проксируется Vite,
  в проде backend и фронтенд на одном origin — CORS не нужен.

## Локальная разработка (нативный запуск JS, без Docker)

**Текущее состояние:**
- backend запущен: `node apps/backend/src/server.js` (порт **3001**, лог `backend.log`)
- dev-сервер Vite запущен на **http://localhost:5173/** из `apps/frontend`
  (лог `vite.log` в корне)
- БД: `apps/backend/data/todos.db`
- Браузер Chrome с remote-debugging на порту 9222, профиль `.chrome-debug/`,
  страница приложения открыта.

Команды (из корня `C:/Users/Sergey/TestPi`):

| Команда | Что делает |
|---|---|
| `npm install` | установка зависимостей (workspaces: frontend; backend без зависимостей) |
| `npm run dev:backend` | backend на порту 3001 (SQLite в `apps/backend/data/`) |
| `npm run dev:frontend` | Vite dev-сервер (по умолчанию 5173), проксирует `/api` на 3001 |
| `npm run build` | сборка фронтенда в `apps/frontend/dist/` |
| `npm start` | backend в production-режиме: API + раздача `apps/frontend/dist` на порту 3001 |

Порядок запуска локально: сначала `dev:backend`, потом `dev:frontend`.

**Как перезапустить dev-серверы** (если упали или висят старые инстансы):

```bash
# найти и убить процессы на портах 5173 и 3001
netstat -ano | grep -E ":(5173|3001)" | grep LISTEN
taskkill //PID <PID> //F

# backend
cd C:/Users/Sergey/TestPi && (node apps/backend/src/server.js > backend.log 2>&1 &)

# frontend (ВАЖНО: из apps/frontend, иначе не подхватится vite.config.js с прокси)
cd C:/Users/Sergey/TestPi/apps/frontend && (npx vite --port 5173 > ../../vite.log 2>&1 &)
```

**Как открыть в браузере агента:** Chrome должен слушать `127.0.0.1:9222`. Если не запущен:

```bash
"C:/Program Files/Google/Chrome/Application/chrome.exe" \
  --remote-debugging-port=9222 \
  --user-data-dir="C:/Users/Sergey/TestPi/.chrome-debug" \
  --no-first-run --no-default-browser-check "about:blank"
```

## Продакшн-сборка (один образ)

В Docker-образе всё в одном контейнере: backend на `/api/*`, фронтенд на `/`
и остальных путях (SPA-fallback на `index.html`). База данных — SQLite в volume.

```bash
docker compose build
docker compose up -d
# приложение: http://IP:3000 ; через nginx-proxy: https://nuacho.hopto.org
# данные БД: docker volume todo-data
```

Локально Docker **не запускать** — локально работаем только через нативный
запуск JS (см. «Локальная разработка»).

Сеть `nginx-proxy` должна существовать: `docker network create nginx-proxy`.
TLS/маршрутизация — через внешний nginx-proxy + acme-companion (настраивается
через `VIRTUAL_HOST` / `LETSENCRYPT_*` в `docker-compose.yml`).

## Деплой на удалённый сервер (обновление прод-версии)

### Конфигурация сервера

| Параметр | Значение |
|---|---|
| IP сервера | **104.253.134.74** |
| SSH | `root@104.253.134.74`, порт 22, ключ `~/.ssh/id_ed25519` |
| Домен | **nuacho.hopto.org** (HTTPS через Let's Encrypt) |
| Let's Encrypt email | svborisov@gmail.com |
| Терминация TLS | внешний nginx-proxy + acme-companion (общая docker-сеть `nginx-proxy`) |
| Каталог приложения на сервере | `/opt/todo-app` |
| systemd-сервис | `todo-app` (`systemctl status todo-app`, логи: `journalctl -u todo-app`) |
| Порт приложения | 3000 (прямой доступ: `http://104.253.134.74:3000`) |
| Публичный URL | https://nuacho.hopto.org |
| Volume БД | docker volume `todo-data` (на сервере — `todo-app_todo-data`) → `/app/apps/backend/data` в контейнере |

Значения из `docker-compose.yml`: `VIRTUAL_HOST=nuacho.hopto.org`,
`LETSENCRYPT_HOST=nuacho.hopto.org`, `LETSENCRYPT_EMAIL=svborisov@gmail.com`.

### Как задеплоить

Скрипт `deploy.sh` (bash, требует SSH-ключ `~/.ssh/id_ed25519`):

```bash
bash deploy.sh
```

Параметры переопределяются переменными окружения:
`DEPLOY_HOST` (по умолчанию 104.253.134.74), `DEPLOY_USER` (root),
`DEPLOY_SSH_PORT` (22), `DEPLOY_KEY` (`~/.ssh/id_ed25519`),
`DEPLOY_APP_DIR` (`/opt/todo-app`), `DEPLOY_SERVICE` (`todo-app`),
`DEPLOY_HTTP_PORT` (3000).

Что делает скрипт:
1. Упаковывает исходники (Dockerfile, compose, `apps/backend`, `apps/frontend`,
   корневые package.json/package-lock.json — без node_modules/dist/данных БД) в tar.gz.
2. Заливает по SCP на сервер в `/tmp`.
3. На сервере: при отсутствии ставит Docker, распаковывает в `/opt/todo-app`,
   создаёт systemd-сервис `todo-app` (docker compose up --build), перезапускает его.
4. Ждёт HTTP 200 на `http://127.0.0.1:3000/api/health` (открытый health-check,
   не требующий сессии), иначе показывает `journalctl -u todo-app`.

**Итоговый порядок обновления прод-версии:** внести правки → закоммитить →
запушить в `origin/main` → `bash deploy.sh` → проверить
`https://nuacho.hopto.org/api/todos`.

## Полезные проверки

- **Тесты** — как запускать и как писать: см. `docs/testing.md`
  (`npm test` — все, `npm run test:e2e` — только e2e). После каждого нового
  функционала запускать e2e, перед коммитом — весь набор.

- Лог backend: `backend.log` в корне; лог Vite: `vite.log`.
- Ошибки в браузере: `list_console_messages` (chrome-devtools).
- Проверка API: `curl http://localhost:3001/api/health` (без сессии),
  `http://localhost:5173/api/todos` (через прокси Vite, нужна сессия),
  `https://nuacho.hopto.org/api/health` (прод). Сценарий аутентификации:
  register → cookie jar → todos → logout (см. спек `docs/tasks/2026-11-30-user-auth.md`).
- Посмотреть содержимое локальной БД: `node -e "..."` с `node:sqlite` или любой
  SQLite-клиент по пути `apps/backend/data/todos.db`. БД прода — на сервере
  в volume `todo-app_todo-data` (`docker exec todo-app ls -la /app/apps/backend/data`).
- Данные общие для всех клиентов (одна таблица в SQLite, без пользователей).
