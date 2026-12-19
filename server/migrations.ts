/** Ordered, append-only list of schema migrations. Never edit a released entry, add a new one. */
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
CREATE TABLE invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  disabled_at INTEGER,
  invite_id INTEGER REFERENCES invites(id),
  sync_rev INTEGER NOT NULL DEFAULT 0,
  sync_epoch INTEGER NOT NULL DEFAULT 0
);
-- at most one admin account can ever exist
CREATE UNIQUE INDEX users_single_admin ON users(role) WHERE role = 'admin';

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE records (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, key)
) WITHOUT ROWID;
CREATE INDEX records_rev ON records(user_id, rev);

CREATE TABLE logs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  ts INTEGER NOT NULL,
  data TEXT NOT NULL,
  rev INTEGER NOT NULL,
  PRIMARY KEY (user_id, uid)
) WITHOUT ROWID;
CREATE INDEX logs_rev ON logs(user_id, rev);
`,
  },
  {
    version: 2,
    sql: `
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL,
  subject TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX reports_status ON reports(status, created_at);
`,
  },
  {
    version: 3,
    sql: `
-- optional contact address, for a future password recovery; not required and not used yet
ALTER TABLE users ADD COLUMN email TEXT;
`,
  },
  {
    version: 4,
    sql: `
-- every new account starts from its own random sync epoch. A browser that kept progress from another
-- server (or from a database that was recreated) then sees a different epoch and takes the server's
-- version, instead of silently merging that progress into a brand-new account with the same user id.
CREATE TRIGGER users_random_epoch AFTER INSERT ON users
BEGIN
  UPDATE users SET sync_epoch = 1 + abs(random()) % 2000000000 WHERE id = NEW.id;
END;
`,
  },
]
