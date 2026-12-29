ALTER TABLE users ADD COLUMN notify_posts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify_comments INTEGER NOT NULL DEFAULT 1;

-- One row per device. Tied to its sign-in, so signing out or being removed also ends its notifications.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_session ON push_subscriptions(session_hash);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

-- The key pair that identifies this app to push services, made on first use. Replacing it ends every subscription.
CREATE TABLE push_keys (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_jwk TEXT NOT NULL
);
