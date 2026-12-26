CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan' CHECK(role IN ('fan','admin'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY, seq INTEGER NOT NULL DEFAULT 0, state JSONB NOT NULL, next_ball_at BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL REFERENCES matches(id), seq INTEGER NOT NULL,
  innings INTEGER NOT NULL, over_no INTEGER NOT NULL, payload JSONB NOT NULL,
  PRIMARY KEY(match_id,seq)
);
CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id), user_id TEXT NOT NULL REFERENCES users(id),
  innings INTEGER NOT NULL, over_no INTEGER NOT NULL,
  bucket TEXT NOT NULL CHECK(bucket IN ('0-5','6-10','11+')), points INTEGER, actual TEXT,
  UNIQUE(match_id,user_id,innings,over_no)
);
CREATE TABLE IF NOT EXISTS chat (
  id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id), user_id TEXT NOT NULL REFERENCES users(id),
  text TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_rate ON chat(user_id,created_at);
CREATE INDEX IF NOT EXISTS chat_history ON chat(match_id,created_at);
CREATE TABLE IF NOT EXISTS summaries (
  match_id TEXT NOT NULL REFERENCES matches(id), innings INTEGER NOT NULL,
  payload JSONB NOT NULL, PRIMARY KEY(match_id,innings)
);
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS cancelled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS actual_runs INTEGER;
CREATE TABLE IF NOT EXISTS ai_jobs (
  match_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('commentary','summary')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at BIGINT NOT NULL DEFAULT 0,
  lease_until BIGINT NOT NULL DEFAULT 0,
  owner TEXT,
  PRIMARY KEY(match_id,seq,kind),
  FOREIGN KEY(match_id,seq) REFERENCES balls(match_id,seq) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ai_jobs_ready ON ai_jobs(status,available_at,lease_until);
ALTER TABLE matches ADD COLUMN IF NOT EXISTS bootstrap_started BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS balls_innings_seq ON balls(match_id,innings,seq DESC);
CREATE INDEX IF NOT EXISTS predictions_settlement ON predictions(match_id,innings,over_no) WHERE points IS NULL AND NOT cancelled;
ALTER TABLE ai_jobs ADD COLUMN IF NOT EXISTS finished_at BIGINT;
CREATE INDEX IF NOT EXISTS ai_jobs_completed_retention ON ai_jobs(finished_at) WHERE status='done';
ALTER TABLE users ADD COLUMN IF NOT EXISTS name_approved BOOLEAN NOT NULL DEFAULT FALSE;
