import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { componentHref, componentMeaning, useStore } from '../data/store'
import type { Kanji, TreeNode } from '../data/types'
import { useLearned } from '../data/hooks'
import { KanjiSvg, partColor, type StrokeLook } from '../strokes/KanjiSvg'
import { Glyph } from '../components/Glyph'
import { Furigana, Readings } from '../components/Furigana'
import { TRAINERS, canBuild } from '../learning/exercises'
import { kanjiId } from '../learning/curriculum'
import { ReportButton } from '../components/ReportButton'

export function KanjiPage() {
  const { ch = '' } = useParams()
  const store = useStore()
  const k = store.kanjiBy.get(ch)
  if (!k) return <div className="empty">Кандзи {ch} нет в наборе N5–N4.</div>
  return <KanjiDetails key={k.ch} k={k} />
}

export function KanjiDetails({ k, compact }: { k: Kanji; compact?: boolean }) {
  const store = useStore()
  const learned = useLearned()
  const [anim, setAnim] = useState(0)
  const [numbers, setNumbers] = useState(false)
  const [hl, setHl] = useState<number[] | null>(null)

  const partIndex = (i: number) => k.parts.findIndex((p) => p.strokes.includes(i))
  const look = (i: number): StrokeLook => (hl ? (hl.includes(i) ? 'hl' : 'dim') : 'normal')
  const known = { store, known: knownKanji(learned) }
  const words = k.words.map((id) => store.wordBy.get(id)!).filter(Boolean)
  const sentences = k.sentences.map((id) => store.sentenceBy.get(id)!).filter(Boolean)

  return (
    <div className="kanji-page">
      <section className="kanji-head">
        <div className="kanji-figure">
          <KanjiSvg
            paths={k.paths}
            look={look}
            animateKey={anim || null}
            numbers={numbers}
            color={(i) => (!hl && partIndex(i) >= 0 && k.parts.length > 1 ? partColor(partIndex(i)) : undefined)}
          />
          <div className="row">
            <button className="btn small" onClick={() => setAnim((a) => a + 1)}>
              ▶ Порядок черт
            </button>
            <button className={`btn small ${numbers ? 'active' : ''}`} onClick={() => setNumbers((n) => !n)}>
              Номера
            </button>
          </div>
        </div>
        <div className="kanji-info">
          <div className="row">
            <span className="tag">N{k.jlpt}</span>
            <span className="muted">{k.paths.length} черт</span>
            {learned?.has(kanjiId(k.ch)) && <span className="tag ok">изучен</span>}
          </div>
          <h1 className="meaning">{k.meanings.join(', ')}</h1>
          <Readings on={k.on} kun={k.kun} max={6} />
          {k.mnemonic && <div className="mnemonic">{k.mnemonic}</div>}
        </div>
      </section>

      {k.tree.c.length > 0 && (
        <section>
          <h2>Из чего состоит</h2>
          <p className="muted small">Наведите или нажмите на компонент, чтобы увидеть его в кандзи.</p>
          <ul className="tree">
            {flatten(k.tree).map((n, i) => (
              <TreeItem key={i} node={n} k={k} depth={0} onHl={setHl} colorIndex={i} />
            ))}
          </ul>
        </section>
      )}

      {words.length > 0 && (
        <section>
          <h2>Слова</h2>
          <ul className="words">
            {words.map((w) => {
              const seg = w.segs.find((s) => s.t.includes(k.ch))
              return (
                <li key={w.id}>
                  <Furigana word={w} highlight={k.ch} />
                  {seg?.k && <span className={`tag ${seg.k}`}>{seg.k === 'on' ? 'он' : 'кун'}</span>}
                  {!seg?.k && seg?.r && <span className="tag">особое чтение</span>}
                  <span className="word-meaning">{w.meaning}</span>
                  {w.jlpt && <span className="muted small">N{w.jlpt}</span>}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {!compact && sentences.length > 0 && (
        <section>
          <h2>Примеры</h2>
          <ul className="sentences">
            {sentences.slice(0, 4).map((s) => (
              <li key={s.id}>
                <div className="jp">{highlightChar(s.jp, k.ch)}</div>
                <div className="muted">{s.ru}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {k.lookalikes.length > 0 && (
        <section>
          <h2>Не путать с</h2>
          <div className="chips">
            {k.lookalikes.map((c) => (
              <Link key={c} to={`/kanji/${encodeURIComponent(c)}`} className="chip">
                <span className="jp">{c}</span> {store.kanjiBy.get(c)?.meanings[0]}
              </Link>
            ))}
          </div>
        </section>
      )}

      {k.usedIn.length > 0 && (
        <section>
          <h2>Входит в кандзи</h2>
          <div className="chips">
            {k.usedIn.map((c) => (
              <Link key={c} to={`/kanji/${encodeURIComponent(c)}`} className="chip">
                <span className="jp">{c}</span> {store.kanjiBy.get(c)?.meanings[0]}
              </Link>
            ))}
          </div>
        </section>
      )}

      {!compact && (
        <section>
          <h2>Потренироваться</h2>
          <div className="chips">
            {TRAINERS.filter((t) => canBuild(t.kind, k, known)).map((t) => (
              <Link key={t.kind} to={`/practice/${t.kind}?k=${encodeURIComponent(k.ch)}`} className="chip">
                {t.title}
              </Link>
            ))}
          </div>
        </section>
      )}
      {!compact && <ReportButton subject={`k:${k.ch}`} />}
    </div>
  )
}

const knownKanji = (learned: Set<string> | undefined) => new Set([...(learned ?? [])].filter((id) => id.startsWith('k:')).map((id) => id.slice(2)))

const highlightChar = (text: string, ch: string) =>
  [...text].map((c, i) => (c === ch ? <b key={i} className="hl">{c}</b> : c))

/** Unnamed groups only add nesting; show their children in place. Split components are merged. */
function flatten(n: TreeNode): TreeNode[] {
  const out: TreeNode[] = []
  for (const c of n.c.flatMap((c) => (c.el ? [c] : flatten(c)))) {
    const same = c.p != null ? out.find((o) => o.el === c.el && o.p != null) : undefined
    if (same) {
      same.s = [...same.s, ...c.s].sort((a, b) => a - b)
      same.c = [...same.c, ...c.c]
    } else out.push({ ...c })
  }
  return out
}

function TreeItem({ node, k, depth, onHl, colorIndex }: { node: TreeNode; k: Kanji; depth: number; onHl: (s: number[] | null) => void; colorIndex: number }) {
  const store = useStore()
  const el = node.el!
  const href = componentHref(store, el)
  const origMeaning = node.orig && node.orig !== el ? componentMeaning(store, node.orig) : ''
  const meaning = origMeaning || componentMeaning(store, el)
  const children = flatten(node)
  const show = () => onHl(node.s)
  return (
    <li>
      <div className="tree-node" onPointerEnter={show} onPointerLeave={() => onHl(null)} onClick={show}>
        <span className="tree-glyph" style={depth === 0 && k.parts.length > 1 ? { borderColor: partColor(colorIndex) } : undefined}>
          <Glyph ch={el} paths={node.s.map((i) => k.paths[i])} className="glyph-sm" />
        </span>
        <span className="tree-text">
          {href ? <Link to={href}>{meaning || el}</Link> : <span>{meaning || el}</span>}
          {node.orig && node.orig !== el && <span className="muted small"> · форма {node.orig}</span>}
          {node.pos && <span className="muted small"> · {POSITION[node.pos] ?? node.pos}</span>}
        </span>
      </div>
      {children.length > 0 && (
        <ul>
          {children.map((c, i) => (
            <TreeItem key={i} node={c} k={k} depth={depth + 1} onHl={onHl} colorIndex={i} />
          ))}
        </ul>
      )}
    </li>
  )
}

const POSITION: Record<string, string> = {
  left: 'слева',
  right: 'справа',
  top: 'сверху',
  bottom: 'снизу',
  tare: 'навес',
  nyo: 'снизу слева',
  kamae: 'обрамление',
  nyoc: 'снизу слева',
  tarec: 'навес',
  kamaec: 'обрамление',
}
