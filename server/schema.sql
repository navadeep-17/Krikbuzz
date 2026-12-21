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
