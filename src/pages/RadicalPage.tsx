import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { componentHref, useStore } from '../data/store'
import type { Radical } from '../data/types'
import { useLearned } from '../data/hooks'
import { KanjiSvg } from '../strokes/KanjiSvg'
import { Glyph } from '../components/Glyph'
import { radicalId } from '../learning/curriculum'
import { ReportButton } from '../components/ReportButton'

export function RadicalPage() {
  const { ch = '' } = useParams()
  const store = useStore()
  const r = store.radicalBy.get(ch)
  if (!r) return <div className="empty">Радикал {ch} не найден.</div>
  return <RadicalDetails key={r.ch} r={r} />
}

export function RadicalDetails({ r }: { r: Radical }) {
  const store = useStore()
  const learned = useLearned()
  const [anim, setAnim] = useState(0)
  const origHref = r.orig ? componentHref(store, r.orig) : null

  return (
    <div className="kanji-page">
      <section className="kanji-head">
        <div className="kanji-figure">
          <div className="radical-figure">
            <Glyph ch={r.ch} animateKey={anim} className="glyph-xl" />
          </div>
          <button className="btn small" onClick={() => setAnim((a) => a + 1)}>
            ▶ Порядок черт
          </button>
        </div>
        <div className="kanji-info">
          <div className="row">
            <span className="tag">радикал</span>
            <span className="muted">{r.strokeCount} черт</span>
            {learned?.has(radicalId(r.ch)) && <span className="tag ok">изучен</span>}
          </div>
          <h1 className="meaning">{r.meaning}</h1>
          {r.orig && (
            <p>
              Это форма компонента{' '}
              {origHref ? (
                <Link to={origHref} className="jp">
                  {r.orig}
                </Link>
              ) : (
                <span className="jp">{r.orig}</span>
              )}
              , которую он принимает внутри кандзи.
            </p>
          )}
          {r.mnemonic && <div className="mnemonic">{r.mnemonic}</div>}
        </div>
      </section>

      <section>
        <h2>Встречается в кандзи N5–N4</h2>
        <div className="host-grid">
          {r.usedIn.map((c) => {
            const k = store.kanjiBy.get(c)!
            const part = k.parts.find((p) => p.el === r.ch)
            return (
              <Link key={c} to={`/kanji/${encodeURIComponent(c)}`} className="host">
                <KanjiSvg paths={k.paths} look={(i) => (part?.strokes.includes(i) ? 'hl' : 'normal')} grid={false} />
                <span>{k.meanings[0]}</span>
              </Link>
            )
          })}
        </div>
      </section>
      <ReportButton subject={`r:${r.ch}`} />
    </div>
  )
}
