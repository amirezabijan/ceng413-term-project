-- The whole database. Safe to run again and again: it only creates what is missing.
-- The chain: project -> epic -> requirement -> test case -> step -> result.
-- There is no "status" column on requirements or tests: status is calculated (src/status.js).

CREATE TABLE IF NOT EXISTS projects (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  archived    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS epics (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES projects(id),
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority    TEXT NOT NULL CHECK (priority IN ('high', 'medium', 'low'))
);

-- epic_id has no CASCADE on purpose: an epic that still has requirements cannot be deleted.
CREATE TABLE IF NOT EXISTS requirements (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  epic_id             INTEGER NOT NULL REFERENCES epics(id),
  title               TEXT NOT NULL,
  description         TEXT NOT NULL DEFAULT '',
  acceptance_criteria TEXT NOT NULL DEFAULT '',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- steps_version goes up when the steps change. A run only counts if it has the same version.
CREATE TABLE IF NOT EXISTS test_cases (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  steps_version  INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS test_steps (
  test_case_id INTEGER NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
  position     INTEGER NOT NULL,
  action       TEXT NOT NULL,
  expected     TEXT NOT NULL,
  PRIMARY KEY (test_case_id, position)
);

CREATE TABLE IF NOT EXISTS sprints (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  name       TEXT NOT NULL,
  goal       TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date   DATE NOT NULL,
  state      TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'active', 'completed')),
  CHECK (end_date >= start_date)
);

-- final_status is filled once, when the sprint is completed: a photo for the history.
-- requirement_id has no CASCADE, so a requirement in a sprint is not deleted by accident.
CREATE TABLE IF NOT EXISTS sprint_requirements (
  sprint_id      INTEGER NOT NULL REFERENCES sprints(id),
  requirement_id INTEGER NOT NULL REFERENCES requirements(id),
  final_status   TEXT CHECK (final_status IN ('verified', 'failed', 'waiting')),
  PRIMARY KEY (sprint_id, requirement_id)
);

CREATE TABLE IF NOT EXISTS test_runs (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  test_case_id  INTEGER NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
  steps_version INTEGER NOT NULL,
  tester        TEXT NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  evidence_url  TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- action is copied here, so an old run can still be read after the test is edited.
CREATE TABLE IF NOT EXISTS step_results (
  run_id   INTEGER NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  action   TEXT NOT NULL,
  result   TEXT NOT NULL CHECK (result IN ('pass', 'fail', 'not_run')),
  PRIMARY KEY (run_id, position)
);

-- PostgreSQL does not index foreign keys by itself. These are the ones we search by.
CREATE INDEX IF NOT EXISTS epics_project         ON epics (project_id);
CREATE INDEX IF NOT EXISTS requirements_epic     ON requirements (epic_id);
CREATE INDEX IF NOT EXISTS test_cases_req        ON test_cases (requirement_id);
CREATE INDEX IF NOT EXISTS sprints_project       ON sprints (project_id);
CREATE INDEX IF NOT EXISTS sprint_reqs_req       ON sprint_requirements (requirement_id);
CREATE INDEX IF NOT EXISTS test_runs_case        ON test_runs (test_case_id, id DESC);
