import { useState, type FormEvent } from 'react'
import { REPORT_KINDS, REPORT_KIND_LABELS, type ReportKind } from '../../shared/protocol'
import { api } from '../auth/api'

/** "Report a mistake" form for a kanji or radical page; reports go to the admin panel. */
export function ReportButton({ subject }: { subject: string }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ReportKind>('translation')
  const [message, setMessage] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setState('sending')
    setError(null)
    try {
      await api('POST', '/reports', { subject, kind, message })
      setState('sent')
      setMessage('')
    } catch (err) {
      setError((err as Error).message)
      setState('idle')
    }
  }

  if (state === 'sent') return <p className="muted small">Спасибо! Сообщение отправлено администратору.</p>

  if (!open) {
    return (
      <p>
        <button className="btn small" onClick={() => setOpen(true)}>
          Сообщить об ошибке
        </button>
      </p>
    )
  }

  return (
    <form onSubmit={submit} className="auth-form inline report-form">
      <label>
        Что не так
        <select value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>
          {REPORT_KINDS.map((k) => (
            <option key={k} value={k}>
              {REPORT_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Описание
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} minLength={3} maxLength={1000} required placeholder="Например: правильное значение — …" />
      </label>
      {error && <p className="form-error">{error}</p>}
      <div className="row">
        <button className="btn primary" disabled={state === 'sending'}>
          Отправить
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Отмена
        </button>
      </div>
    </form>
  )
}
