-- Rehearze schema, migration 001.
-- Plain SQL on purpose: you can read exactly what runs against the database.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

-- We store only a hash of the session token, so a database leak does not leak live sessions.
CREATE TABLE sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  user_agent text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE cvs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL,
  source      text NOT NULL CHECK (source IN ('upload', 'paste')),
  storage_key text,
  mime        text,
  size_bytes  integer NOT NULL DEFAULT 0,
  text        text,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  error       text,
  analysis    jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cvs_user_idx ON cvs (user_id, created_at DESC);

CREATE TABLE interviews (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cv_id           uuid REFERENCES cvs(id) ON DELETE SET NULL,
  cv_text         text NOT NULL,
  organisation    text NOT NULL,
  role            text NOT NULL DEFAULT '',
  round           text NOT NULL,
  persona         text NOT NULL,
  total_questions integer NOT NULL,
  focus           jsonb NOT NULL DEFAULT '[]',
  notes           text NOT NULL DEFAULT '',
  job_description text NOT NULL DEFAULT '',
  status          text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'finished')),
  questions_asked integer NOT NULL DEFAULT 0,
  followups_used  integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);
CREATE INDEX interviews_user_idx ON interviews (user_id, created_at DESC);

CREATE TABLE turns (
  id           bigserial PRIMARY KEY,
  interview_id uuid NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  idx          integer NOT NULL,
  role         text NOT NULL CHECK (role IN ('interviewer', 'candidate')),
  text         text NOT NULL,
  move         text CHECK (move IN ('followup', 'next', 'wrap')),
  quote        text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (interview_id, idx)
);

CREATE TABLE debriefs (
  interview_id uuid PRIMARY KEY REFERENCES interviews(id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  content      jsonb,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- A job queue inside Postgres. The worker claims rows with FOR UPDATE SKIP LOCKED,
-- so several workers can run at once without taking the same job.
CREATE TABLE jobs (
  id           bigserial PRIMARY KEY,
  type         text NOT NULL,
  payload      jsonb NOT NULL DEFAULT '{}',
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts     integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  run_at       timestamptz NOT NULL DEFAULT now(),
  locked_at    timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_claim_idx ON jobs (status, run_at);

-- One row per AI call, used to cap how much any one user can spend per day.
CREATE TABLE ai_usage (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL,
  tokens_in  integer NOT NULL DEFAULT 0,
  tokens_out integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_usage_user_day_idx ON ai_usage (user_id, created_at);
