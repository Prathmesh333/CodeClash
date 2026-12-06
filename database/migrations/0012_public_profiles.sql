ALTER TABLE users ADD COLUMN public_profile INTEGER NOT NULL DEFAULT 0 CHECK(public_profile IN (0,1));

CREATE INDEX users_public_username ON users(username COLLATE NOCASE)
  WHERE public_profile=1 AND profile_complete=1;

CREATE INDEX practice_attempt_activity ON practice_attempts(user_id,created_at DESC);

CREATE TABLE practice_activity_days (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts > 0),
  PRIMARY KEY(user_id,day)
);

INSERT INTO practice_activity_days(user_id,day,attempts)
SELECT user_id,created_at / 86400000,count(*) FROM practice_attempts GROUP BY 1,2;

CREATE TRIGGER record_practice_activity AFTER INSERT ON practice_attempts BEGIN
  INSERT INTO practice_activity_days(user_id,day,attempts)
  VALUES(NEW.user_id,NEW.created_at / 86400000,1)
  ON CONFLICT(user_id,day) DO UPDATE SET attempts=attempts+1;
END;
