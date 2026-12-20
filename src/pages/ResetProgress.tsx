import { useEffect, useState } from 'react'
import { useStore } from '../data/store'
import { useLearned } from '../data/hooks'
import { resetProgress } from '../db/backup'

const DELAY = 5

/** Full progress reset: two confirmations and a short wait, like changing the start level. */
export function ResetProgress({ onDone }: { onDone: (message: { ok: boolean; text: string }) => void }) {
  const store = useStore()
  const learned = useLearned()
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [understood, setUnderstood] = useState(false)
  const [left, setLeft] = useState(DELAY)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (step !== 2) return
    setLeft(DELAY)
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(t)
  }, [step])

  const learnedKanji = learned ? [...learned].filter((id) => id.startsWith('k:')).length : 0
  const learnedRadicals = learned ? learned.size - learnedKanji : 0

  const close = () => {
    setStep(0)
    setUnderstood(false)
  }

  const apply = async () => {
    setBusy(true)
    try {
      await resetProgress(store)
      onDone({ ok: true, text: 'Прогресс сброшен, уровень обучения: N5.' })
    } catch (e) {
      onDone({ ok: false, text: `Ошибка: ${(e as Error).message}` })
    } finally {
      setBusy(false)
      close()
    }
  }

  return (
    <>
      {step === 0 && (
        <button
          className="btn danger"
          onClick={() => {
            onDone({ ok: true, text: '' })
            setStep(1)
          }}
        >
          Сбросить прогресс
        </button>
      )}

      {step === 1 && (
        <div className="level-panel reset-panel">
          <div className="level-warning">
            <strong>Внимание.</strong> Весь прогресс будет удалён на этом и на всех ваших устройствах: карточки, история ответов и статистика. Сейчас изучено {learnedKanji} кандзи и {learnedRadicals}{' '}
            радикалов. Уровень обучения вернётся на N5. Отменить это нельзя; сначала можно сохранить прогресс в файл.
          </div>
          <label className="check">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            <span>Я понимаю, что мой прогресс будет удалён без возможности восстановления</span>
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
        <div className="level-panel reset-panel">
          <p>
            <strong>Последнее подтверждение.</strong> Весь ваш прогресс будет удалён, обучение начнётся с самого начала (уровень N5).
          </p>
          <div className="row">
            <button className="btn" onClick={close} disabled={busy}>
              Отмена
            </button>
            <button className="btn danger" disabled={left > 0 || busy} onClick={apply}>
              {busy ? 'Сбрасываю…' : left > 0 ? `Да, удалить весь прогресс (${left})` : 'Да, удалить весь прогресс'}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
