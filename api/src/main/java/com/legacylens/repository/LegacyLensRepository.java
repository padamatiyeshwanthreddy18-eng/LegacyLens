package com.legacylens.repository;

import com.legacylens.dto.ApiDtos.*;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class LegacyLensRepository {
    private final JdbcTemplate jdbc;

    public LegacyLensRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static OffsetDateTime toOffsetDateTime(Timestamp ts) {
        return ts == null ? null : ts.toInstant().atOffset(ZoneOffset.UTC);
    }

    public long upsertRepository(String url, String name) {
        Long id = jdbc.queryForObject(
                """
                INSERT INTO repositories (url, name, status)
                VALUES (?, ?, 'QUEUED')
                ON CONFLICT (url)
                DO UPDATE SET name = EXCLUDED.name, status = 'QUEUED'
                RETURNING id
                """,
                Long.class,
                url,
                name
        );
        return id == null ? 0L : id;
    }

    public long createJob(long repoId, String type) {
        Long id = jdbc.queryForObject(
                """
                INSERT INTO jobs (repo_id, type, status, progress)
                VALUES (?, ?, 'QUEUED', 0)
                RETURNING id
                """,
                Long.class,
                repoId,
                type
        );
        return id == null ? 0L : id;
    }

    public Optional<RepoSummaryDto> findRepoSummary(long repoId) {
        List<RepoSummaryDto> rows = jdbc.query(
                """
                SELECT r.id, r.url, r.name, r.default_branch, r.status, r.last_analyzed_sha, r.created_at,
                       (SELECT COUNT(*) FROM files f WHERE f.repo_id = r.id) AS file_count,
                       (SELECT COUNT(*) FROM commits c WHERE c.repo_id = r.id) AS commit_count,
                       (SELECT COUNT(*) FROM authors a WHERE a.repo_id = r.id) AS author_count,
                       (SELECT COUNT(*) FROM coupling_pairs cp WHERE cp.repo_id = r.id) AS coupling_count,
                       (SELECT COUNT(*) FROM file_metrics fm
                          JOIN files f ON f.id = fm.file_id
                         WHERE f.repo_id = r.id AND fm.bus_factor = 1) AS critical_bf
                FROM repositories r
                WHERE r.id = ?
                """,
                (rs, rowNum) -> new RepoSummaryDto(
                        rs.getLong("id"),
                        rs.getString("url"),
                        rs.getString("name"),
                        rs.getString("default_branch"),
                        rs.getString("status"),
                        rs.getString("last_analyzed_sha"),
                        toOffsetDateTime(rs.getTimestamp("created_at")),
                        rs.getLong("file_count"),
                        rs.getLong("commit_count"),
                        rs.getLong("author_count"),
                        rs.getLong("coupling_count"),
                        rs.getLong("critical_bf")
                ),
                repoId
        );
        return rows.stream().findFirst();
    }

    public List<RepoSummaryDto> listRepos() {
        return jdbc.query(
                """
                SELECT r.id, r.url, r.name, r.default_branch, r.status, r.last_analyzed_sha, r.created_at,
                       (SELECT COUNT(*) FROM files f WHERE f.repo_id = r.id) AS file_count,
                       (SELECT COUNT(*) FROM commits c WHERE c.repo_id = r.id) AS commit_count,
                       (SELECT COUNT(*) FROM authors a WHERE a.repo_id = r.id) AS author_count,
                       (SELECT COUNT(*) FROM coupling_pairs cp WHERE cp.repo_id = r.id) AS coupling_count,
                       (SELECT COUNT(*) FROM file_metrics fm
                          JOIN files f ON f.id = fm.file_id
                         WHERE f.repo_id = r.id AND fm.bus_factor = 1) AS critical_bf
                FROM repositories r
                ORDER BY r.created_at DESC
                """,
                (rs, rowNum) -> new RepoSummaryDto(
                        rs.getLong("id"),
                        rs.getString("url"),
                        rs.getString("name"),
                        rs.getString("default_branch"),
                        rs.getString("status"),
                        rs.getString("last_analyzed_sha"),
                        toOffsetDateTime(rs.getTimestamp("created_at")),
                        rs.getLong("file_count"),
                        rs.getLong("commit_count"),
                        rs.getLong("author_count"),
                        rs.getLong("coupling_count"),
                        rs.getLong("critical_bf")
                )
        );
    }

    public List<HotspotItemDto> findHotspots(long repoId, int limit) {
        return jdbc.query(
                """
                SELECT f.id AS file_id, f.path, f.language, f.module, f.current_loc, f.complexity,
                       COALESCE(fm.churn, 0) AS churn,
                       COALESCE(fm.commit_count, 0) AS commit_count,
                       COALESCE(fm.hotspot_score, 0.0) AS hotspot_score,
                       COALESCE(fm.author_count, 0) AS author_count,
                       COALESCE(fm.bus_factor, 0) AS bus_factor,
                       COALESCE(a.name, 'Unassigned') AS top_owner_name,
                       COALESCE(fm.top_owner_share, 0.0) AS top_owner_share
                FROM files f
                LEFT JOIN file_metrics fm ON fm.file_id = f.id
                LEFT JOIN authors a ON a.id = fm.top_owner_id
                WHERE f.repo_id = ?
                ORDER BY COALESCE(fm.hotspot_score, 0.0) DESC, f.complexity DESC
                LIMIT ?
                """,
                (rs, rowNum) -> new HotspotItemDto(
                        rs.getLong("file_id"),
                        rs.getString("path"),
                        rs.getString("language"),
                        rs.getString("module"),
                        rs.getInt("current_loc"),
                        rs.getDouble("complexity"),
                        rs.getInt("churn"),
                        rs.getInt("commit_count"),
                        rs.getDouble("hotspot_score"),
                        rs.getInt("author_count"),
                        rs.getInt("bus_factor"),
                        rs.getString("top_owner_name"),
                        rs.getDouble("top_owner_share")
                ),
                repoId,
                limit
        );
    }

    public List<BusFactorGroupDto> findBusFactorByModule(long repoId) {
        return jdbc.query(
                """
                WITH module_authors AS (
                    SELECT f.module, a.id AS author_id, a.name AS author_name,
                           COUNT(fc.id) AS touches
                    FROM file_changes fc
                    JOIN files f ON f.id = fc.file_id
                    JOIN commits c ON c.id = fc.commit_id
                    JOIN authors a ON a.id = c.author_id
                    WHERE f.repo_id = ?
                    GROUP BY f.module, a.id, a.name
                ),
                module_totals AS (
                    SELECT module, SUM(touches) AS total_touches, COUNT(*) AS author_count
                    FROM module_authors
                    GROUP BY module
                ),
                ranked AS (
                    SELECT ma.*, mt.total_touches, mt.author_count,
                           SUM(ma.touches) OVER (PARTITION BY ma.module ORDER BY ma.touches DESC, ma.author_id) AS cum_touches,
                           ROW_NUMBER() OVER (PARTITION BY ma.module ORDER BY ma.touches DESC, ma.author_id) AS rn
                    FROM module_authors ma
                    JOIN module_totals mt ON mt.module = ma.module
                ),
                bf AS (
                    SELECT module,
                           MIN(CASE WHEN (cum_touches::double precision / NULLIF(total_touches, 0)) >= 0.5 THEN rn END) AS bus_factor,
                           MAX(CASE WHEN rn = 1 THEN author_name END) AS top_owner_name,
                           MAX(CASE WHEN rn = 1 THEN touches::double precision / NULLIF(total_touches, 0) END) AS top_owner_share,
                           MAX(author_count) AS author_count
                    FROM ranked
                    GROUP BY module
                ),
                mod_files AS (
                    SELECT f.module, COUNT(*) AS file_count, COALESCE(SUM(fm.churn), 0) AS total_churn
                    FROM files f
                    LEFT JOIN file_metrics fm ON fm.file_id = f.id
                    WHERE f.repo_id = ?
                    GROUP BY f.module
                )
                SELECT mf.module AS key,
                       mf.file_count,
                       COALESCE(bf.author_count, 0) AS author_count,
                       COALESCE(bf.bus_factor, 0) AS bus_factor,
                       COALESCE(bf.top_owner_name, 'Unassigned') AS top_owner_name,
                       COALESCE(bf.top_owner_share, 0.0) AS top_owner_share,
                       mf.total_churn
                FROM mod_files mf
                LEFT JOIN bf ON bf.module = mf.module
                ORDER BY COALESCE(bf.bus_factor, 0) ASC, mf.total_churn DESC
                """,
                (rs, rowNum) -> new BusFactorGroupDto(
                        rs.getString("key"),
                        rs.getInt("file_count"),
                        rs.getInt("author_count"),
                        rs.getInt("bus_factor"),
                        rs.getString("top_owner_name"),
                        rs.getDouble("top_owner_share"),
                        rs.getInt("total_churn")
                ),
                repoId,
                repoId
        );
    }

    public List<CouplingPairDto> findCouplingPairs(long repoId, double minConfidence) {
        return jdbc.query(
                """
                SELECT cp.file_a_id, fa.path AS file_a_path, fa.module AS file_a_module,
                       cp.file_b_id, fb.path AS file_b_path, fb.module AS file_b_module,
                       cp.co_changes, cp.support, cp.confidence, cp.has_import_link
                FROM coupling_pairs cp
                JOIN files fa ON fa.id = cp.file_a_id
                JOIN files fb ON fb.id = cp.file_b_id
                WHERE cp.repo_id = ? AND cp.confidence >= ?
                ORDER BY cp.confidence DESC, cp.co_changes DESC
                LIMIT 150
                """,
                (rs, rowNum) -> new CouplingPairDto(
                        rs.getLong("file_a_id"),
                        rs.getString("file_a_path"),
                        rs.getString("file_a_module"),
                        rs.getLong("file_b_id"),
                        rs.getString("file_b_path"),
                        rs.getString("file_b_module"),
                        rs.getInt("co_changes"),
                        rs.getDouble("support"),
                        rs.getDouble("confidence"),
                        rs.getBoolean("has_import_link")
                ),
                repoId,
                minConfidence
        );
    }

    public Optional<FileDetailDto> findFileDetail(long repoId, long fileId) {
        List<HotspotItemDto> metricsRows = jdbc.query(
                """
                SELECT f.id AS file_id, f.path, f.language, f.module, f.current_loc, f.complexity,
                       COALESCE(fm.churn, 0) AS churn,
                       COALESCE(fm.commit_count, 0) AS commit_count,
                       COALESCE(fm.hotspot_score, 0.0) AS hotspot_score,
                       COALESCE(fm.author_count, 0) AS author_count,
                       COALESCE(fm.bus_factor, 0) AS bus_factor,
                       COALESCE(a.name, 'Unassigned') AS top_owner_name,
                       COALESCE(fm.top_owner_share, 0.0) AS top_owner_share
                FROM files f
                LEFT JOIN file_metrics fm ON fm.file_id = f.id
                LEFT JOIN authors a ON a.id = fm.top_owner_id
                WHERE f.repo_id = ? AND f.id = ?
                """,
                (rs, rowNum) -> new HotspotItemDto(
                        rs.getLong("file_id"),
                        rs.getString("path"),
                        rs.getString("language"),
                        rs.getString("module"),
                        rs.getInt("current_loc"),
                        rs.getDouble("complexity"),
                        rs.getInt("churn"),
                        rs.getInt("commit_count"),
                        rs.getDouble("hotspot_score"),
                        rs.getInt("author_count"),
                        rs.getInt("bus_factor"),
                        rs.getString("top_owner_name"),
                        rs.getDouble("top_owner_share")
                ),
                repoId,
                fileId
        );
        if (metricsRows.isEmpty()) {
            return Optional.empty();
        }

        List<AuthorShareDto> authors = jdbc.query(
                """
                WITH counts AS (
                    SELECT a.id AS author_id, a.name, a.email,
                           COUNT(*) AS commit_count,
                           COALESCE(SUM(fc.lines_added + fc.lines_deleted), 0) AS lines_changed
                    FROM file_changes fc
                    JOIN commits c ON c.id = fc.commit_id
                    JOIN authors a ON a.id = c.author_id
                    WHERE fc.file_id = ?
                    GROUP BY a.id, a.name, a.email
                ),
                tot AS (SELECT COALESCE(SUM(commit_count), 1) AS total FROM counts)
                SELECT c.author_id, c.name, c.email, c.commit_count, c.lines_changed,
                       c.commit_count::double precision / tot.total AS share
                FROM counts c, tot
                ORDER BY c.commit_count DESC
                """,
                (rs, rowNum) -> new AuthorShareDto(
                        rs.getLong("author_id"),
                        rs.getString("name"),
                        rs.getString("email"),
                        rs.getInt("commit_count"),
                        rs.getInt("lines_changed"),
                        rs.getDouble("share")
                ),
                fileId
        );

        List<CommitSummaryDto> recentCommits = jdbc.query(
                """
                SELECT c.id, c.sha, a.name AS author_name, a.email AS author_email,
                       c.committed_at, c.message, c.is_bugfix,
                       fc.lines_added, fc.lines_deleted
                FROM file_changes fc
                JOIN commits c ON c.id = fc.commit_id
                JOIN authors a ON a.id = c.author_id
                WHERE fc.file_id = ?
                ORDER BY c.committed_at DESC
                LIMIT 30
                """,
                (rs, rowNum) -> new CommitSummaryDto(
                        rs.getLong("id"),
                        rs.getString("sha"),
                        rs.getString("author_name"),
                        rs.getString("author_email"),
                        toOffsetDateTime(rs.getTimestamp("committed_at")),
                        rs.getString("message"),
                        rs.getBoolean("is_bugfix"),
                        rs.getInt("lines_added"),
                        rs.getInt("lines_deleted"),
                        null
                ),
                fileId
        );

        List<CoupledFileRefDto> coupledFiles = jdbc.query(
                """
                SELECT CASE WHEN cp.file_a_id = ? THEN cp.file_b_id ELSE cp.file_a_id END AS other_id,
                       f.path, f.module, cp.co_changes, cp.support, cp.confidence, cp.has_import_link
                FROM coupling_pairs cp
                JOIN files f ON f.id = (CASE WHEN cp.file_a_id = ? THEN cp.file_b_id ELSE cp.file_a_id END)
                WHERE cp.repo_id = ? AND (cp.file_a_id = ? OR cp.file_b_id = ?)
                ORDER BY cp.confidence DESC, cp.co_changes DESC
                LIMIT 20
                """,
                (rs, rowNum) -> new CoupledFileRefDto(
                        rs.getLong("other_id"),
                        rs.getString("path"),
                        rs.getString("module"),
                        rs.getInt("co_changes"),
                        rs.getDouble("support"),
                        rs.getDouble("confidence"),
                        rs.getBoolean("has_import_link")
                ),
                fileId,
                fileId,
                repoId,
                fileId,
                fileId
        );

        return Optional.of(new FileDetailDto(metricsRows.get(0), authors, recentCommits, coupledFiles));
    }

    public record AuthorFileTouchRow(
            long authorId,
            String name,
            String email,
            String filePath,
            int commitCount,
            OffsetDateTime lastTouchedAt
    ) {}

    public List<AuthorFileTouchRow> findAuthorTouchesForFiles(long repoId, List<String> paths) {
        if (paths == null || paths.isEmpty()) {
            return List.of();
        }
        String placeholders = String.join(",", paths.stream().map(p -> "?").toList());
        Object[] params = new Object[paths.size() + 1];
        params[0] = repoId;
        for (int i = 0; i < paths.size(); i++) {
            params[i + 1] = paths.get(i);
        }
        String sql = """
                SELECT a.id AS author_id, a.name, a.email, f.path AS file_path,
                       COUNT(*) AS commit_count, MAX(c.committed_at) AS last_touched_at
                FROM file_changes fc
                JOIN files f ON f.id = fc.file_id
                JOIN commits c ON c.id = fc.commit_id
                JOIN authors a ON a.id = c.author_id
                WHERE f.repo_id = ? AND f.path IN (%s)
                GROUP BY a.id, a.name, a.email, f.path
                """.formatted(placeholders);
        return jdbc.query(
                sql,
                (rs, rowNum) -> new AuthorFileTouchRow(
                        rs.getLong("author_id"),
                        rs.getString("name"),
                        rs.getString("email"),
                        rs.getString("file_path"),
                        rs.getInt("commit_count"),
                        toOffsetDateTime(rs.getTimestamp("last_touched_at"))
                ),
                params
        );
    }

    public List<CommitSummaryDto> searchCommitsByVector(long repoId, String vectorLiteral, int limit) {
        return jdbc.query(
                """
                SELECT c.id, c.sha, a.name AS author_name, a.email AS author_email,
                       c.committed_at, c.message, c.is_bugfix,
                       COALESCE((SELECT SUM(fc.lines_added) FROM file_changes fc WHERE fc.commit_id = c.id), 0) AS lines_added,
                       COALESCE((SELECT SUM(fc.lines_deleted) FROM file_changes fc WHERE fc.commit_id = c.id), 0) AS lines_deleted,
                       (1.0 - (c.embedding <=> ?::vector)) AS similarity
                FROM commits c
                JOIN authors a ON a.id = c.author_id
                WHERE c.repo_id = ? AND c.embedding IS NOT NULL
                ORDER BY c.embedding <=> ?::vector
                LIMIT ?
                """,
                (rs, rowNum) -> new CommitSummaryDto(
                        rs.getLong("id"),
                        rs.getString("sha"),
                        rs.getString("author_name"),
                        rs.getString("author_email"),
                        toOffsetDateTime(rs.getTimestamp("committed_at")),
                        rs.getString("message"),
                        rs.getBoolean("is_bugfix"),
                        rs.getInt("lines_added"),
                        rs.getInt("lines_deleted"),
                        rs.getDouble("similarity")
                ),
                vectorLiteral,
                repoId,
                vectorLiteral,
                limit
        );
    }

    public List<CommitSummaryDto> searchCommitsLexical(long repoId, String query, int limit) {
        String pattern = "%" + query.trim() + "%";
        return jdbc.query(
                """
                SELECT c.id, c.sha, a.name AS author_name, a.email AS author_email,
                       c.committed_at, c.message, c.is_bugfix,
                       COALESCE((SELECT SUM(fc.lines_added) FROM file_changes fc WHERE fc.commit_id = c.id), 0) AS lines_added,
                       COALESCE((SELECT SUM(fc.lines_deleted) FROM file_changes fc WHERE fc.commit_id = c.id), 0) AS lines_deleted
                FROM commits c
                JOIN authors a ON a.id = c.author_id
                WHERE c.repo_id = ? AND c.message ILIKE ?
                ORDER BY c.committed_at DESC
                LIMIT ?
                """,
                (rs, rowNum) -> new CommitSummaryDto(
                        rs.getLong("id"),
                        rs.getString("sha"),
                        rs.getString("author_name"),
                        rs.getString("author_email"),
                        toOffsetDateTime(rs.getTimestamp("committed_at")),
                        rs.getString("message"),
                        rs.getBoolean("is_bugfix"),
                        rs.getInt("lines_added"),
                        rs.getInt("lines_deleted"),
                        0.65
                ),
                repoId,
                pattern,
                limit
        );
    }

    public Optional<JobStatusDto> findJob(long jobId) {
        List<JobStatusDto> rows = jdbc.query(
                """
                SELECT id, repo_id, type, status, progress, error, started_at, finished_at
                FROM jobs
                WHERE id = ?
                """,
                (rs, rowNum) -> new JobStatusDto(
                        rs.getLong("id"),
                        rs.getLong("repo_id"),
                        rs.getString("type"),
                        rs.getString("status"),
                        rs.getInt("progress"),
                        rs.getString("error"),
                        toOffsetDateTime(rs.getTimestamp("started_at")),
                        toOffsetDateTime(rs.getTimestamp("finished_at"))
                ),
                jobId
        );
        return rows.stream().findFirst();
    }
}
