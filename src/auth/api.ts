export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** The server could not be reached (offline, server down). */
export class NetworkError extends Error {
  constructor() {
    super('Нет соединения с сервером')
  }
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    })
  } catch {
    throw new NetworkError()
  }
  let json: unknown = null
  try {
    json = await res.json()
  } catch {
    /* non-JSON response (e.g. proxy error page) */
  }
  if (!res.ok) {
    const e = (json ?? {}) as { error?: string; message?: string }
    if (res.status >= 502 && res.status <= 504 && !e.error) throw new NetworkError()
    throw new ApiError(res.status, e.error ?? 'error', e.message ?? `Ошибка ${res.status}`)
  }
  return json as T
}
