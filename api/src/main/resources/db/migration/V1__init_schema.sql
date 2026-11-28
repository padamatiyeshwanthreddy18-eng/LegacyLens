CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE repositories (
    id                 BIGSERIAL PRIMARY KEY,
    url                TEXT NOT NULL UNIQUE,
    name               TEXT NOT NULL,
    default_branch     TEXT NOT NULL DEFAULT 'main',
    status             TEXT NOT NULL DEFAULT 'PENDING',
    last_analyzed_sha  TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE authors (
    id       BIGSERIAL PRIMARY KEY,
    repo_id  BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    name     TEXT NOT NULL,
    email    TEXT NOT NULL,
    UNIQUE (repo_id, email)
);

CREATE TABLE commits (
    id            BIGSERIAL PRIMARY KEY,
    repo_id       BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    sha           TEXT NOT NULL UNIQUE,
    author_id     BIGINT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
    committed_at  TIMESTAMPTZ NOT NULL,
    message       TEXT NOT NULL,
    is_bugfix     BOOLEAN NOT NULL DEFAULT FALSE,
    embedding     vector(384)
);

CREATE TABLE files (
    id           BIGSERIAL PRIMARY KEY,
    repo_id      BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    path         TEXT NOT NULL,
    language     TEXT NOT NULL DEFAULT 'Unknown',
    current_loc  INTEGER NOT NULL DEFAULT 0,
    complexity   DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    module       TEXT NOT NULL DEFAULT 'root',
    UNIQUE (repo_id, path)
);

CREATE TABLE file_changes (
    id             BIGSERIAL PRIMARY KEY,
    commit_id      BIGINT NOT NULL REFERENCES commits(id) ON DELETE CASCADE,
    file_id        BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    lines_added    INTEGER NOT NULL DEFAULT 0,
    lines_deleted  INTEGER NOT NULL DEFAULT 0,
    change_type    TEXT NOT NULL DEFAULT 'MODIFY'
);

-- Precomputed analysis results (so the UI is fast)
CREATE TABLE file_metrics (
    file_id          BIGINT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
    churn            INTEGER NOT NULL DEFAULT 0,
    commit_count     INTEGER NOT NULL DEFAULT 0,
    hotspot_score    DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    author_count     INTEGER NOT NULL DEFAULT 0,
    bus_factor       INTEGER NOT NULL DEFAULT 0,
    top_owner_id     BIGINT REFERENCES authors(id) ON DELETE SET NULL,
    top_owner_share  DOUBLE PRECISION NOT NULL DEFAULT 0.0
);

CREATE TABLE coupling_pairs (
    repo_id          BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    file_a_id        BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    file_b_id        BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    co_changes       INTEGER NOT NULL DEFAULT 0,
    support          DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    confidence       DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    has_import_link  BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (repo_id, file_a_id, file_b_id),
    CHECK (file_a_id < file_b_id)
);

CREATE TABLE jobs (
    id           BIGSERIAL PRIMARY KEY,
    repo_id      BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    type         TEXT NOT NULL DEFAULT 'FULL_ANALYSIS',
    status       TEXT NOT NULL DEFAULT 'QUEUED',
    progress     INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
    error        TEXT,
    started_at   TIMESTAMPTZ,
    finished_at  TIMESTAMPTZ
);
