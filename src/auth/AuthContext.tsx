import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PublicUser } from '../../shared/protocol'
import { bindAccount, countUnsynced, setUnauthorizedHandler, startSync, stopSync, syncNow, wipeAll } from '../sync/engine'
import { api, ApiError } from './api'

const CACHE_KEY = 'kk.user'

type Status = 'loading' | 'in' | 'out'

interface AuthValue {
  status: Status
  user: PublicUser | null
  login(username: string, password: string): Promise<void>
  register(username: string, password: string, inviteCode: string): Promise<void>
  logout(): Promise<boolean>
  changePassword(currentPassword: string, newPassword: string): Promise<void>
  changeUsername(username: string, password: string): Promise<void>
  /** an empty string removes the address */
  setEmail(email: string): Promise<void>
  /** Deletes the account and all its data on the server and wipes this device. */
  deleteAccount(password: string): Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

function readCache(): PublicUser | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as PublicUser | null
  } catch {
    return null
  }
}

function writeCache(user: PublicUser | null) {
  if (user) localStorage.setItem(CACHE_KEY, JSON.stringify(user))
  else localStorage.removeItem(CACHE_KEY)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // A cached user lets the app open offline; the server confirms in the background.
  const cached = useMemo(readCache, [])
  const [user, setUser] = useState<PublicUser | null>(cached)
  const [status, setStatus] = useState<Status>(cached ? 'in' : 'loading')

  const enter = useCallback(async (u: PublicUser) => {
    await bindAccount(u)
    writeCache(u)
    setUser(u)
    setStatus('in')
    startSync()
  }, [])

  const leave = useCallback(() => {
    stopSync()
    writeCache(null)
    setUser(null)
    setStatus('out')
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(leave)
    return () => setUnauthorizedHandler(undefined)
  }, [leave])

  useEffect(() => {
    let cancelled = false
    api<{ user: PublicUser | null }>('GET', '/auth/me').then(
      async ({ user: u }) => {
        if (cancelled) return
        if (u) await enter(u)
        else leave()
      },
      () => {
        if (cancelled) return
        // server unreachable: stay signed in offline if we were, syncing resumes when it is back
        if (cached) startSync()
        else setStatus('out')
      },
    )
    return () => {
      cancelled = true
    }
  }, [enter, leave, cached])

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      async login(username, password) {
        const res = await api<{ user: PublicUser }>('POST', '/auth/login', { username, password })
        await enter(res.user)
      },
      async register(username, password, inviteCode) {
        const res = await api<{ user: PublicUser }>('POST', '/auth/register', { username, password, inviteCode })
        await enter(res.user)
      },
      async logout() {
        await syncNow()
        if ((await countUnsynced()) > 0 && !confirm('Часть прогресса ещё не отправлена на сервер и будет потеряна при выходе. Выйти всё равно?')) return false
        try {
          await api('POST', '/auth/logout')
        } catch (e) {
          // offline: the session cookie cannot be cleared, so signing out has to wait for a connection
          if (!(e instanceof ApiError && e.status === 401)) throw e
        }
        await wipeAll()
        leave()
        return true
      },
      async changePassword(currentPassword, newPassword) {
        await api('POST', '/auth/change-password', { currentPassword, newPassword })
      },
      async changeUsername(username, password) {
        const res = await api<{ user: PublicUser }>('POST', '/auth/change-username', { username, password })
        writeCache(res.user)
        setUser(res.user)
      },
      async setEmail(email) {
        const res = await api<{ user: PublicUser }>('POST', '/auth/email', { email })
        writeCache(res.user)
        setUser(res.user)
      },
      async deleteAccount(password) {
        await api('POST', '/auth/delete-account', { password })
        await wipeAll()
        leave()
      },
    }),
    [status, user, enter, leave],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext)
  if (!v) throw new Error('AuthProvider is missing')
  return v
}
