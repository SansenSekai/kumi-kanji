/** Types shared by the browser client and the server. */

export const PROTOCOL_VERSION = 1

export type Role = 'user' | 'admin'

export interface PublicUser {
  id: number
  username: string
  role: Role
  /** optional; clients may hold an older cached user without it */
  email?: string | null
}

export type RecordKind = 'card' | 'confusion' | 'setting'

/** A mutable synced row (card, confusion, setting). Last write wins by `updatedAt`. */
export interface SyncRecord {
  kind: RecordKind
  key: string
  data: unknown
  updatedAt: number
}

/** An append-only answer log entry, identified by a client generated uid. */
export interface SyncLog {
  uid: string
  ts: number
  data: unknown
}

export interface PushRequest {
  epoch: number | null
  records: SyncRecord[]
  logs: SyncLog[]
}

export interface PushResponse {
  epoch: number
  rev: number
}

export interface PullResponse {
  epoch: number
  /** the server's latest revision */
  rev: number
  /** pass as `since` to get the next page */
  cursor: number
  more: boolean
  records: SyncRecord[]
  logs: SyncLog[]
}

export interface ReplaceRequest {
  records: SyncRecord[]
  logs: SyncLog[]
}

export interface ApiError {
  error: string
  message: string
}

/* ---- admin ---- */

export interface AdminUser {
  id: number
  username: string
  role: Role
  createdAt: number
  lastSeenAt: number | null
  disabledAt: number | null
  cards: number
  logs: number
}

export interface AdminInvite {
  id: number
  code: string
  note: string
  maxUses: number
  usedCount: number
  expiresAt: number | null
  revokedAt: number | null
  createdAt: number
}

export interface AdminOverview {
  users: number
  activeWeek: number
  cards: number
  logs: number
  registrationOpen: boolean
  maxUsers: number
  openReports: number
  version: string
}

/* ---- admin: learner progress (read only) ---- */

/** Compact view of a synced card: just what the metrics need. `state` is the ts-fsrs State (0 new … 3 relearning). */
export interface AdminProgressCard {
  id: string
  state: number
  stability: number
  difficulty: number
  reps: number
  lapses: number
  /** ms timestamp of the next review, null if unknown */
  due: number | null
  learnedAt: number
}

export interface AdminProgressLog {
  ts: number
  item: string
  exercise: string
  correct: boolean
  rating: number
}

export interface AdminProgressConfusion {
  target: string
  chosen: string
  count: number
  last: number
}

export interface AdminUserProgress {
  user: { id: number; username: string; role: Role; createdAt: number; lastSeenAt: number | null }
  /** the level the learner started from (settings), 5 when unknown */
  startLevel: 5 | 4 | 3
  cards: AdminProgressCard[]
  /** the newest answers, within `logsFrom` (ms) and capped, oldest first */
  logs: AdminProgressLog[]
  logsFrom: number
  /** all answers ever stored, also those older than `logsFrom` */
  logsTotal: number
  firstLogAt: number | null
  confusions: AdminProgressConfusion[]
}

/* ---- error reports ---- */

export const REPORT_KINDS = ['translation', 'reading', 'example', 'mnemonic', 'other'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  translation: 'Неверный перевод',
  reading: 'Неверное чтение',
  example: 'Ошибка в слове или примере',
  mnemonic: 'Мнемоника или разбор на радикалы',
  other: 'Другое',
}

export interface ReportRequest {
  /** what the report is about, e.g. `k:日` or `r:亻` */
  subject: string
  kind: ReportKind
  message: string
}

export interface AdminReport {
  id: number
  username: string
  subject: string
  kind: ReportKind
  message: string
  status: 'open' | 'resolved'
  createdAt: number
  resolvedAt: number | null
}
