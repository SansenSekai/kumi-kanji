import { useEffect, useState } from 'react'
import { useStore } from '../data/store'
import { useLearned } from '../data/hooks'
import { setStartLevel } from '../db/backup'
import { itemsBeforeLevel, type StartLevel } from '../learning/curriculum'
import { useSettings } from '../learning/settings'

const LEVELS: StartLevel[] = [5, 4, 3]
const DELAY = 5

/** Choosing the level to start from. This wipes the progress, so it takes two confirmations and a short wait. */
export function LevelSection() {
  const store = useStore()
  const { startLevel } = useSettings()
  const learned = useLearned()
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [level, setLevel] = useState<StartLevel>(startLevel)
  const [understood, setUnderstood] = useState(false)
  const [left, setLeft] = useState(DELAY)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (step !== 2) return
    setLeft(DELAY)
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(t)
  }, [step])

  const counts = (l: StartLevel) => {
    const ids = itemsBeforeLevel(store, l)
    const kanji = ids.filter((id) => id.startsWith('k:')).length
    return { kanji, radicals: ids.length - kanji }
  }
  const chosen = counts(level)
  const learnedKanji = learned ? [...learned].filter((id) => id.startsWith('k:')).length : 0
  const learnedRadicals = learned ? learned.size - learnedKanji : 0

  const open = () => {
    setLevel(startLevel)
    setUnderstood(false)
    setMessage(null)
    setStep(1)
  }
  const close = () => {
    setStep(0)
    setUnderstood(false)
  }

  const apply = async () => {
    setBusy(true)
    try {
      await setStartLevel(store, level)
      setMessage({ ok: true, text: `Готово: вы начинаете с уровня N${level}.` })
      close()
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message })
      close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h2>Уровень обучения</h2>
      <div className="setting">
        <span>
          Вы начали с уровня
          <br />
          <strong>N{startLevel}</strong>
        </span>
        {step === 0 && (
          <button className="btn small" onClick={open}>
            Изменить…
          </button>
        )}
      </div>
      {message && <p className={message.ok ? '' : 'form-error'}>{message.text}</p>}

      {step === 1 && (
        <div className="level-panel">
          <p>
            Выберите уровень, с которого хотите учиться. Всё, что ниже него, будет считаться уже изученным.
          </p>
          <div className="level-options">
            {LEVELS.map((l) => {
              const c = counts(l)
              return (
                <label key={l} className={`level-option ${level === l ? 'active' : ''}`}>
                  <input type="radio" name="start-level" checked={level === l} onChange={() => setLevel(l)} />
                  <span>
                    <strong>N{l}</strong>
                    <span className="muted small">
                      {c.kanji === 0 ? ' — с самого начала' : ` — изученными считаются кандзи: ${c.kanji}, радикалы: ${c.radicals}`}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
          <div className="level-warning">
            <strong>Внимание.</strong> Весь текущий прогресс будет удалён на этом и на всех ваших устройствах: карточки, история ответов и статистика. Сейчас изучено{' '}
            {learnedKanji} кандзи и {learnedRadicals} радикалов. Отменить это нельзя; сначала можно сохранить прогресс в файл (раздел «Данные» ниже).
          </div>
          <label className="check">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>Я понимаю, что мой текущий прогресс будет удалён</span>
          </label>
          <div className="row">
            <button className="btn" onClick={close}>
              Отмена
            </button>
            <button className="btn danger" disabled={!understood} onClick={() => setStep(2)}>
              Далее
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="level-panel">
          <p>
            <strong>Последнее подтверждение.</strong> Весь ваш прогресс будет удалён, и вы начнёте с уровня N{level}. Изученными будут отмечены: кандзи — {chosen.kanji}, радикалов — {chosen.radicals}. Они
            будут появляться в повторении постепенно в течение месяца, чтобы проверить, что вы их помните.
          </p>
          <div className="row">
            <button className="btn" onClick={close} disabled={busy}>
              Отмена
            </button>
            <button className="btn danger" disabled={left > 0 || busy} onClick={apply}>
              {busy ? 'Сохраняю…' : left > 0 ? `Да, сбросить и начать с N${level} (${left})` : `Да, сбросить и начать с N${level}`}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
