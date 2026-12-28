-- Unix ms of the last upload, used in image URLs. NULL means no image.
ALTER TABLE users ADD COLUMN avatar_at INTEGER;

CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL DEFAULT '{}', -- ProfileData as JSON
  background_at INTEGER
);

-- Reactions can now be on a photo or a post, and comments on a photo, post or profile.
CREATE TABLE reactions_new (
  photo_id TEXT REFERENCES photos(id) ON DELETE CASCADE,
  post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  CHECK ((photo_id IS NOT NULL) + (post_id IS NOT NULL) = 1)
);
INSERT INTO reactions_new (photo_id, user_id, emoji) SELECT photo_id, user_id, emoji FROM reactions;
DROP TABLE reactions;
ALTER TABLE reactions_new RENAME TO reactions;
CREATE UNIQUE INDEX reactions_photo ON reactions(photo_id, user_id);
CREATE UNIQUE INDEX reactions_post ON reactions(post_id, user_id);

CREATE TABLE comments_new (
  id TEXT PRIMARY KEY,
  photo_id TEXT REFERENCES photos(id) ON DELETE CASCADE,
  post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
  profile_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  CHECK ((photo_id IS NOT NULL) + (post_id IS NOT NULL) + (profile_id IS NOT NULL) = 1)
);
INSERT INTO comments_new (id, photo_id, user_id, body, created_at) SELECT id, photo_id, user_id, body, created_at FROM comments;
DROP TABLE comments;
ALTER TABLE comments_new RENAME TO comments;
CREATE INDEX comments_photo ON comments(photo_id, created_at);
CREATE INDEX comments_post ON comments(post_id, created_at);
CREATE INDEX comments_profile ON comments(profile_id, created_at);
CREATE INDEX posts_user ON posts(user_id, published_at);
