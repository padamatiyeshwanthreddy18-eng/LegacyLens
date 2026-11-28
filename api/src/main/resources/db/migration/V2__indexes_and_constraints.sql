CREATE INDEX idx_authors_repo_id ON authors(repo_id);

CREATE INDEX idx_commits_repo_committed_at ON commits(repo_id, committed_at DESC);
CREATE INDEX idx_commits_author_id ON commits(author_id);
CREATE INDEX idx_commits_embedding_cosine
    ON commits USING hnsw (embedding vector_cosine_ops)
    WHERE embedding IS NOT NULL;

CREATE INDEX idx_files_repo_module ON files(repo_id, module);

CREATE INDEX idx_file_changes_file_id ON file_changes(file_id);
CREATE INDEX idx_file_changes_commit_id ON file_changes(commit_id);

CREATE INDEX idx_file_metrics_hotspot ON file_metrics(hotspot_score DESC);

CREATE INDEX idx_coupling_pairs_repo_confidence
    ON coupling_pairs(repo_id, confidence DESC);

CREATE INDEX idx_jobs_repo_id ON jobs(repo_id, id DESC);
