import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useStore } from '../data/store'
import { useLearned } from '../data/hooks'
import { Glyph } from '../components/Glyph'
import { Furigana } from '../components/Furigana'

type Tab = 'n5' | 'n4' | 'n3' | 'radicals'

const kata2hira = (s: string) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const norm = (s: string) => kata2hira(s.toLowerCase().replace(/[.\-]/g, ''))

export function BrowsePage() {
  const store = useStore()
  const learned = useLearned()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const tab = (params.get('tab') as Tab) ?? 'n5'
  const query = norm(q.trim())

  const kanji = useMemo(() => {
    const list = store.kanji.filter((k) => (query ? true : k.jlpt === ({ n5: 5, n4: 4, n3: 3 }[tab as 'n5' | 'n4' | 'n3'] ?? 5)))
    if (!query) return list
    return list.filter(
      (k) =>
        k.ch === q.trim() ||
        k.meanings.some((m) => norm(m).includes(query)) ||
        [...k.on, ...k.kun].some((r) => norm(r).startsWith(query)),
    )
  }, [store, query, q, tab])

  const radicals = useMemo(
    () => store.radicals.filter((r) => !query || r.ch === q.trim() || norm(r.meaning).includes(query)),
    [store, query, q],
  )
  const words = useMemo(
    () =>
      query
        ? store.words.filter((w) => w.text.includes(q.trim()) || norm(w.reading).startsWith(query) || norm(w.meaning).includes(query)).slice(0, 60)
        : [],
    [store, query, q],
  )

  const setTab = (t: Tab) => setParams({ tab: t })
  const showKanji = query ? kanji.length > 0 : tab === 'n5' || tab === 'n4' || tab === 'n3'
  const showRadicals = query ? radicals.length > 0 : tab === 'radicals'

  return (
    <div className="browse">
      <input className="search" placeholder="Поиск: кандзи, значение, чтение (やす, きゅう), слово" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {!query && (
        <div className="tabs">
          {(['n5', 'n4', 'n3', 'radicals'] as Tab[]).map((t) => (
            <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
              {{ n5: 'Кандзи N5', n4: 'Кандзи N4', n3: 'Кандзи N3', radicals: 'Радикалы' }[t]}
            </button>
          ))}
        </div>
      )}

      {showKanji && (
        <section>
          {query && <h2>Кандзи</h2>}
          <div className="kanji-grid">
            {kanji.map((k) => (
              <Link key={k.ch} to={`/kanji/${encodeURIComponent(k.ch)}`} className={`kanji-cell ${learned?.has(`k:${k.ch}`) ? 'learned' : ''}`}>
                <span className="jp">{k.ch}</span>
                <small>{k.meanings[0]}</small>
              </Link>
            ))}
          </div>
        </section>
      )}

      {showRadicals && (
        <section>
          {query && <h2>Радикалы</h2>}
          <div className="kanji-grid">
            {radicals.map((r) => (
              <Link key={r.ch} to={`/radical/${encodeURIComponent(r.ch)}`} className={`kanji-cell ${learned?.has(`r:${r.ch}`) ? 'learned' : ''}`}>
                <Glyph ch={r.ch} className="glyph-md" />
                <small>{r.meaning}</small>
              </Link>
            ))}
          </div>
        </section>
      )}

      {words.length > 0 && (
        <section>
          <h2>Слова</h2>
          <ul className="words">
            {words.map((w) => (
              <li key={w.id}>
                <Furigana word={w} />
                <span className="word-meaning">{w.meaning}</span>
                <span className="chips inline">
                  {w.kanji.map((c) => (
                    <Link key={c} to={`/kanji/${encodeURIComponent(c)}`} className="chip jp">
                      {c}
                    </Link>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {query && !kanji.length && !radicals.length && !words.length && <div className="empty">Ничего не найдено.</div>}
    </div>
  )
}
