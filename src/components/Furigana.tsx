import type { Seg, Word } from '../data/types'

interface Props {
  word: Word
  /** kanji to highlight */
  highlight?: string
  /** replace this kanji with a blank */
  blank?: string
  /** content of the blank */
  blankContent?: React.ReactNode
  showReading?: boolean
  /** show reading above the blank too */
  revealBlankReading?: boolean
}

export function Furigana({ word, highlight, blank, blankContent, showReading = true, revealBlankReading }: Props) {
  return (
    <span className="word jp">
      {word.segs.map((s, i) => (
        <SegView
          key={i}
          seg={s}
          highlight={highlight}
          blank={blank}
          blankContent={blankContent}
          showReading={showReading}
          revealBlankReading={revealBlankReading}
        />
      ))}
    </span>
  )
}

function SegView({ seg, highlight, blank, blankContent, showReading, revealBlankReading }: { seg: Seg } & Omit<Props, 'word'>) {
  if (!seg.r) return <span>{seg.t}</span>
  const isBlank = blank != null && seg.t.includes(blank)
  const isHl = highlight != null && seg.t.includes(highlight)
  const showRt = isBlank ? revealBlankReading : showReading
  const text = isBlank
    ? [...seg.t].map((c, i) => (c === blank ? <span key={i} className="blank">{blankContent ?? '？'}</span> : c))
    : seg.t
  return (
    <ruby className={isHl ? 'hl' : undefined}>
      {text}
      <rt>{showRt ? seg.r : '\u00a0'}</rt>
    </ruby>
  )
}

/** "やす.む" → "やす(む)"; on-readings stay in katakana. */
export const formatKun = (r: string) => r.replace(/^(.*?)\.(.*)$/, '$1($2)')

export function Readings({ on, kun, max = 4 }: { on: string[]; kun: string[]; max?: number }) {
  return (
    <div className="readings">
      {on.length > 0 && (
        <div>
          <span className="tag on">он</span> <span className="jp">{on.slice(0, max).join('、')}</span>
        </div>
      )}
      {kun.length > 0 && (
        <div>
          <span className="tag kun">кун</span> <span className="jp">{kun.slice(0, max).map(formatKun).join('、')}</span>
        </div>
      )}
    </div>
  )
}
