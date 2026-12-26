CREATE TABLE IF NOT EXISTS commentary_templates (
  situation TEXT NOT NULL, template TEXT NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY(situation,template)
);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY, value JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id),
  p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  until_match INTEGER,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subscriptions_page ON push_subscriptions(match_id,endpoint);
CREATE TABLE IF NOT EXISTS push_events (
  match_id TEXT NOT NULL, seq INTEGER NOT NULL, body JSONB NOT NULL,
  created_at BIGINT NOT NULL, claimed_at BIGINT,
  PRIMARY KEY(match_id,seq),
  FOREIGN KEY(match_id,seq) REFERENCES balls(match_id,seq) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS push_events_ready ON push_events(created_at) WHERE claimed_at IS NULL;
CREATE INDEX IF NOT EXISTS predictions_standings ON predictions(match_id,user_id);
