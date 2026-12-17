# Куми-Кандзи

PWA для изучения кандзи уровней JLPT N5–N4: разбор на радикалы, слова с фуриганой, примеры предложений, тренажёры (подстановка в слово, дорисовка черт, сборка из радикалов, похожие кандзи) и интервальные повторения на FSRS. Прогресс хранится локально (IndexedDB).

## Запуск

```
npm install
npm run dev        # разработка
npm run build      # продакшен-сборка в dist/
npm run typecheck
```

Готовые данные лежат в `public/data/`. Пересобрать их из исходных словарей: `npm run data`
(скачивает источники в `data/raw`, русские переводы правятся в `data/ru.json` и `data/ru.overrides.json`).

## Источники данных и лицензии

- [KanjiVG](https://kanjivg.tagaini.net/) — контуры и компоненты, CC BY-SA 3.0
- [KANJIDIC2, KRADFILE, JMdict](https://www.edrdg.org/) — EDRDG License
- [jmdict-simplified](https://github.com/scriptin/jmdict-simplified), [kanji-data](https://github.com/davidluzgouveia/kanji-data), [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks)
- [Tatoeba](https://tatoeba.org/) — примеры предложений, CC BY 2.0 FR
