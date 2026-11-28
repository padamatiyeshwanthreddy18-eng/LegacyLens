from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable, Optional

import psycopg
from pgvector.psycopg import register_vector

from .analyzers.bus_factor import OwnershipMetrics
from .analyzers.coupling import CouplingPairResult
from .analyzers.hotspot import HotspotResult
from .extractor import ExtractedCommit, FileStaticMetrics


class WorkerRepository:
    def __init__(self, database_url: str) -> None:
        self.database_url = database_url

    def _connect(self) -> psycopg.Connection:
        conn = psycopg.connect(self.database_url)
        register_vector(conn)
        return conn

    def update_job(
        self,
        job_id: int,
        status: str,
        progress: int,
        error: Optional[str] = None,
        started: bool = False,
        finished: bool = False,
    ) -> None:
        now = datetime.now(timezone.utc)
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE jobs
                    SET status = %s,
                        progress = %s,
                        error = %s,
                        started_at = CASE WHEN %s THEN COALESCE(started_at, %s) ELSE started_at END,
                        finished_at = CASE WHEN %s THEN %s ELSE finished_at END
                    WHERE id = %s
                    """,
                    (status, progress, error, started, now, finished, now, job_id),
                )
            conn.commit()

    def update_repo_status(
        self, repo_id: int, status: str, last_analyzed_sha: Optional[str] = None
    ) -> None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE repositories
                    SET status = %s,
                        last_analyzed_sha = COALESCE(%s, last_analyzed_sha)
                    WHERE id = %s
                    """,
                    (status, last_analyzed_sha, repo_id),
                )
            conn.commit()

    def persist_analysis(
        self,
        repo_id: int,
        commits: list[ExtractedCommit],
        embeddings: list[list[float]],
        static_files: dict[str, FileStaticMetrics],
        hotspots: dict[int, HotspotResult],
        file_ownership: dict[int, OwnershipMetrics],
        file_commit_counts: dict[int, int],
        coupling_pairs: list[CouplingPairResult],
        path_to_id: dict[str, int],
        commit_id_by_sha: dict[str, int],
    ) -> None:
        raise NotImplementedError("Use persist_extracted_entities + persist_computed_metrics")

    def persist_extracted_entities(
        self,
        repo_id: int,
        commits: list[ExtractedCommit],
        embeddings: list[list[float]],
        static_files: dict[str, FileStaticMetrics],
    ) -> tuple[dict[str, int], dict[str, int], dict[str, int], list[tuple[int, int, str, int, int, datetime]]]:
        """
        Upsert authors, files, commits (with embeddings), and file_changes.
        Returns (path_to_file_id, email_to_author_id, sha_to_commit_id, raw_change_rows).
        """
        with self._connect() as conn:
            with conn.cursor() as cur:
                # Reset derived metrics for clean re-analysis
                cur.execute("DELETE FROM coupling_pairs WHERE repo_id = %s", (repo_id,))
                cur.execute(
                    "DELETE FROM file_metrics WHERE file_id IN (SELECT id FROM files WHERE repo_id = %s)",
                    (repo_id,),
                )

                # Upsert authors
                email_to_author_id: dict[str, int] = {}
                for c in commits:
                    if c.author_email not in email_to_author_id:
                        cur.execute(
                            """
                            INSERT INTO authors (repo_id, name, email)
                            VALUES (%s, %s, %s)
                            ON CONFLICT (repo_id, email)
                            DO UPDATE SET name = EXCLUDED.name
                            RETURNING id
                            """,
                            (repo_id, c.author_name, c.author_email),
                        )
                        email_to_author_id[c.author_email] = cur.fetchone()[0]

                # Upsert files (include historical paths and HEAD files)
                all_paths = set(static_files.keys())
                for c in commits:
                    for ch in c.changes:
                        all_paths.add(ch.path)

                path_to_file_id: dict[str, int] = {}
                for p in sorted(all_paths):
                    sf = static_files.get(p)
                    lang = sf.language if sf else "Other"
                    loc = sf.current_loc if sf else 0
                    comp = sf.complexity if sf else 1.0
                    mod = sf.module if sf else (p.split("/")[0] if "/" in p else "root")
                    cur.execute(
                        """
                        INSERT INTO files (repo_id, path, language, current_loc, complexity, module)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (repo_id, path)
                        DO UPDATE SET language = EXCLUDED.language,
                                      current_loc = EXCLUDED.current_loc,
                                      complexity = EXCLUDED.complexity,
                                      module = EXCLUDED.module
                        RETURNING id
                        """,
                        (repo_id, p, lang, loc, comp, mod),
                    )
                    path_to_file_id[p] = cur.fetchone()[0]

                sha_to_commit_id: dict[str, int] = {}
                raw_changes: list[tuple[int, int, str, int, int, datetime]] = []

                for idx, c in enumerate(commits):
                    emb = embeddings[idx] if idx < len(embeddings) else None
                    author_id = email_to_author_id[c.author_email]
                    cur.execute(
                        """
                        INSERT INTO commits (repo_id, sha, author_id, committed_at, message, is_bugfix, embedding)
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (sha)
                        DO UPDATE SET message = EXCLUDED.message,
                                      is_bugfix = EXCLUDED.is_bugfix,
                                      embedding = COALESCE(EXCLUDED.embedding, commits.embedding)
                        RETURNING id
                        """,
                        (repo_id, c.sha, author_id, c.committed_at, c.message, c.is_bugfix, emb),
                    )
                    commit_id = cur.fetchone()[0]
                    sha_to_commit_id[c.sha] = commit_id

                    cur.execute("DELETE FROM file_changes WHERE commit_id = %s", (commit_id,))
                    for ch in c.changes:
                        fid = path_to_file_id[ch.path]
                        cur.execute(
                            """
                            INSERT INTO file_changes (commit_id, file_id, lines_added, lines_deleted, change_type)
                            VALUES (%s, %s, %s, %s, %s)
                            """,
                            (commit_id, fid, ch.lines_added, ch.lines_deleted, ch.change_type),
                        )
                        raw_changes.append(
                            (commit_id, fid, ch.path, ch.lines_added, ch.lines_deleted, c.committed_at)
                        )
            conn.commit()
        return path_to_file_id, email_to_author_id, sha_to_commit_id, raw_changes

    def persist_computed_metrics(
        self,
        repo_id: int,
        hotspots: dict[int, HotspotResult],
        ownership: dict[int, OwnershipMetrics],
        file_commit_counts: dict[int, int],
        coupling_pairs: Iterable[CouplingPairResult],
    ) -> None:
        with self._connect() as conn:
            with conn.cursor() as cur:
                for fid, hs in hotspots.items():
                    own = ownership.get(
                        fid,
                        OwnershipMetrics(author_count=0, bus_factor=0, top_owner_id=None, top_owner_share=0.0),
                    )
                    cur.execute(
                        """
                        INSERT INTO file_metrics (
                            file_id, churn, commit_count, hotspot_score,
                            author_count, bus_factor, top_owner_id, top_owner_share
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (file_id)
                        DO UPDATE SET churn = EXCLUDED.churn,
                                      commit_count = EXCLUDED.commit_count,
                                      hotspot_score = EXCLUDED.hotspot_score,
                                      author_count = EXCLUDED.author_count,
                                      bus_factor = EXCLUDED.bus_factor,
                                      top_owner_id = EXCLUDED.top_owner_id,
                                      top_owner_share = EXCLUDED.top_owner_share
                        """,
                        (
                            fid,
                            hs.raw_churn,
                            file_commit_counts.get(fid, 0),
                            hs.hotspot_score,
                            own.author_count,
                            own.bus_factor,
                            own.top_owner_id,
                            own.top_owner_share,
                        ),
                    )

                for pair in coupling_pairs:
                    cur.execute(
                        """
                        INSERT INTO coupling_pairs (
                            repo_id, file_a_id, file_b_id, co_changes,
                            support, confidence, has_import_link
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (repo_id, file_a_id, file_b_id)
                        DO UPDATE SET co_changes = EXCLUDED.co_changes,
                                      support = EXCLUDED.support,
                                      confidence = EXCLUDED.confidence,
                                      has_import_link = EXCLUDED.has_import_link
                        """,
                        (
                            repo_id,
                            pair.file_a_id,
                            pair.file_b_id,
                            pair.co_changes,
                            pair.support,
                            pair.confidence,
                            pair.has_import_link,
                        ),
                    )
            conn.commit()
