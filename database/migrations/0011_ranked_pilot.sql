CREATE TABLE ranked_suites (
  problem_id TEXT NOT NULL REFERENCES problems(id),
  problem_version INTEGER NOT NULL,
  scoring_version INTEGER NOT NULL CHECK (scoring_version = 1),
  groups_json TEXT NOT NULL CHECK (json_valid(groups_json)),
  PRIMARY KEY (problem_id, problem_version, scoring_version)
);

CREATE TABLE ranked_beta_invites (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
