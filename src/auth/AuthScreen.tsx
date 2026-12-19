import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { NetworkError } from './api'
import { useAuth } from './AuthContext'
import { PasswordInput } from './PasswordInput'

export function AuthScreen() {
  const { login, register } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const initialCode = params.get('code') ?? ''
  const mode: 'login' | 'register' = pathname === '/register' || initialCode ? 'register' : 'login'

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // opening an invite link while this screen is already shown only changes the URL
  useEffect(() => {
    if (initialCode) setCode(initialCode)
  }, [initialCode])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (mode === 'register' && password !== password2) {
      setError('Пароли не совпадают. Восстановить пароль можно только через администратора, поэтому проверьте внимательно.')
      return
    }
    setBusy(true)
    try {
      if (mode === 'login') await login(username, password)
      else await register(username, password, code)
      navigate('/', { replace: true })
    } catch (err) {
      if (err instanceof NetworkError) setError('Нет соединения с сервером. Для входа нужен интернет.')
      else setError(err instanceof Error ? err.message : 'Не удалось выполнить запрос')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth">
      <div className="auth-brand jp">組</div>
      <h1>Куми-Кандзи</h1>
      <p className="muted">Кандзи N5–N4: радикалы, слова и тренажёры</p>

      <div className="tabs">
        <button type="button" className={`tab ${mode === 'login' ? 'active' : ''}`} onClick={() => navigate('/login')}>
          Вход
        </button>
        <button type="button" className={`tab ${mode === 'register' ? 'active' : ''}`} onClick={() => navigate('/register')}>
          Регистрация
        </button>
      </div>

      {/* keyed by mode: login and sign-up are different forms, so the browser must not reuse its sign-up classification (generate-password offer) for login */}
      <form key={mode} onSubmit={submit} className="auth-form" id={`${mode}-form`}>
        {mode === 'register' && (
          <label>
            Код приглашения
            <input name="invite" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX" required />
          </label>
        )}
        <label>
          Имя пользователя
          <input id={`${mode}-username`} name="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required minLength={mode === 'register' ? 3 : 1} maxLength={64} />
        </label>
        <label>
          Пароль
          <PasswordInput
            id={`${mode}-password`}
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'register' ? 8 : 1}
            maxLength={128}
          />
        </label>
        {mode === 'register' && (
          <label>
            Повторите пароль
            <PasswordInput id="register-password2" name="password2" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" required maxLength={128} />
          </label>
        )}
        {mode === 'register' && <p className="muted small">Имя: 3–32 символа (буквы, цифры, _ . -). Пароль: от 8 символов.</p>}
        {error && <p className="form-error">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? '…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
        </button>
      </form>
      <p className="muted small auth-about">
        <Link to="/about">О проекте и правила</Link>
      </p>
    </div>
  )
}
