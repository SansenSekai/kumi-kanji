# Куми-Кандзи

PWA для изучения кандзи уровней JLPT N5–N4: разбор на радикалы, слова с фуриганой, примеры предложений, тренажёры (подстановка в слово, дорисовка черт, сборка из радикалов, похожие кандзи) и интервальные повторения на FSRS.

Приложение работает офлайн: прогресс пишется в IndexedDB и в фоне синхронизируется с сервером. Вход обязателен, регистрация только по инвайт-кодам, есть панель администратора (единственный админ-аккаунт).

## Локальная разработка

```
npm install
npm run admin:create   # один раз: создаёт администратора (пароль вводится в терминале)
npm run dev:server     # API и база (storage/app.sqlite) на http://127.0.0.1:3000
npm run dev            # клиент на http://localhost:5173, /api проксируется на сервер
npm test               # тесты (vitest)
npm run typecheck
```

Инвайт-коды создаются в админ-панели (`#/admin`). Ссылка-приглашение: `https://<домен>/#/register?code=XXXXX-XXXXX`.

Готовые данные словарей лежат в `public/data/`. Пересобрать их из исходников: `npm run data`
(скачивает источники в `data/raw`, русские переводы правятся в `data/ru.json` и `data/ru.overrides.json`).

Состав и порядок кандзи задаёт `data/order.json` (625 кандзи: «Nihongo Challenge N4-5» — 310, «Nihongo So-matome N3 Kanji» — ещё 315 без повторов; один ряд = один урок/день книги). Уровней два, по курсу школы: N5 — первые 235 кандзи, N4 — остальные 390 (N3 в курсе нет). Сами PDF в репозиторий не кладём (папка `kanji sources/` в `.gitignore`).

## Запуск на сервере (Docker)

```
cp .env.example .env     # DOMAIN, PUBLIC_URL, порты, MAX_USERS
docker compose up -d --build
docker compose exec app npx tsx server/cli.ts admin:create
```

- Caddy сам получает HTTPS-сертификат для `DOMAIN` (нужны открытые порты 80 и HTTPS_PORT, A-запись домена на сервер).
- Если порт 443 занят (например, VPN), задайте `HTTPS_PORT=8443` и `PUBLIC_URL=https://домен:8443`.
- База лежит в томе `appdata` (`/data/app.sqlite`). Резервная копия: `sh deploy/backup.sh` (храним 14 последних, удобно повесить на cron).
- Сброс пароля администратора: `docker compose exec app npx tsx server/cli.ts admin:reset`.

### Без сборки на сервере (образ из GHCR)

Для небольших серверов: `docker-compose.prod.yml` берёт готовый образ `ghcr.io/sansensekai/kumi-kanji`. На сервере нужны только `docker-compose.prod.yml`, `deploy/Caddyfile`, `deploy/backup.sh` и `.env` (с `COMPOSE_FILE=docker-compose.prod.yml` и `APP_TAG=0.4.1`). Обновление: поменять `APP_TAG`, затем `docker compose pull && docker compose up -d`.

### Обновление

```
git pull
docker compose up -d --build
```

Миграции базы применяются автоматически при старте (перед этим рядом кладётся копия `app.sqlite.pre-vN.bak`). Откат: `git checkout <тег>` и повторная сборка. У пользователей появится плашка «Доступна новая версия». Версии и изменения: [CHANGELOG.md](CHANGELOG.md).

Иконки приложения генерируются командой `npm run icons` (контур 組 из KanjiVG, CC BY-SA 3.0). CI (`.github/workflows/ci.yml`) проверяет типы, тесты и сборку, а по тегу `v*` публикует Docker-образ `ghcr.io/<owner>/<repo>`.

## Источники данных и лицензии

- [KanjiVG](https://kanjivg.tagaini.net/) — контуры и компоненты, CC BY-SA 3.0
- [KANJIDIC2, KRADFILE, JMdict](https://www.edrdg.org/) — EDRDG License
- [jmdict-simplified](https://github.com/scriptin/jmdict-simplified), [kanji-data](https://github.com/davidluzgouveia/kanji-data), [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks)
- [Tatoeba](https://tatoeba.org/) — примеры предложений, CC BY 2.0 FR
