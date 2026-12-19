import { useState, type FormEvent } from 'react'
import { useAuth } from './AuthContext'
import { PasswordInput } from './PasswordInput'

/** Username and optional e-mail address. */
export function ProfileSection() {
  const { user, changeUsername, setEmail } = useAuth()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [nameMessage, setNameMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [mail, setMail] = useState<string | null>(null)
  const [mailMessage, setMailMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [renaming, setRenaming] = useState(false)

  if (!user) return null
  const currentMail = user.email ?? ''

  const rename = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await changeUsername(name.trim(), password)
      setNameMessage({ ok: true, text: 'Имя изменено. Входить теперь нужно под новым именем.' })
      setRenaming(false)
      setName('')
      setPassword('')
    } catch (err) {
      const text = (err as Error).message
      setNameMessage({ ok: false, text: text.startsWith('Некорректные данные') ? 'Имя: 3–32 символа, буквы, цифры, «_», «.» или «-», без пробелов' : text })
    }
  }

  const saveMail = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await setEmail((mail ?? currentMail).trim())
      setMail(null)
      setMailMessage({ ok: true, text: (mail ?? currentMail).trim() ? 'Адрес сохранён.' : 'Адрес удалён.' })
    } catch (err) {
      const text = (err as Error).message
      setMailMessage({ ok: false, text: text.startsWith('Некорректные данные') ? 'Похоже, это не адрес электронной почты' : text })
    }
  }

  return (
    <section>
      <h2>Профиль</h2>
      <div className="setting">
        <span>
          Имя пользователя
          <br />
          <strong>{user.username}</strong>
        </span>
        <button className="btn small" onClick={() => setRenaming((v) => !v)}>
          Изменить
        </button>
      </div>
      {renaming && (
        <form onSubmit={rename} className="auth-form inline">
          <label>
            Новое имя
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" minLength={3} maxLength={32} required />
          </label>
          <label>
            Пароль для подтверждения
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <button className="btn primary">Сохранить</button>
        </form>
      )}
      {nameMessage && <p className={nameMessage.ok ? '' : 'form-error'}>{nameMessage.text}</p>}

      <form onSubmit={saveMail} className="auth-form inline" style={{ marginTop: '1.2rem' }}>
        <label>
          Электронная почта (необязательно)
          <input type="email" value={mail ?? currentMail} onChange={(e) => setMail(e.target.value)} autoComplete="email" maxLength={120} placeholder="name@example.com" />
        </label>
        <p className="muted small" style={{ margin: 0 }}>
          Нужна только для будущего восстановления пароля. Пока приложение ничего на неё не отправляет и никому её не показывает.
        </p>
        <button className="btn" disabled={mail === null || mail.trim() === currentMail}>
          Сохранить адрес
        </button>
      </form>
      {mailMessage && <p className={mailMessage.ok ? '' : 'form-error'}>{mailMessage.text}</p>}
    </section>
  )
}
