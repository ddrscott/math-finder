-- Accounts. Sign-in is passwordless: an emailed 6-digit code, or Google. Only
-- hashes of codes and session tokens are stored (src/auth.js).
CREATE TABLE login_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX sessions_expires ON sessions (expires_at);

-- Fixed-window counters: code guesses per email and IP, and codes sent per IP.
CREATE TABLE login_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  guesses INTEGER NOT NULL
);
CREATE INDEX login_limits_window ON login_limits (window_start);

-- One row per account: the progress blob (public/math-finder/js/game/progress.js
-- has its shape and the merge rules).
CREATE TABLE progress (
  email TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
