package com.legacylens.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import java.time.OffsetDateTime;
import java.util.List;

public final class ApiDtos {
    private ApiDtos() {}

    public record CreateRepoRequest(@NotBlank String url) {}

    public record CreateRepoResponse(
            long repoId,
            long jobId,
            String name,
            String status,
            String url
    ) {}

    public record RepoSummaryDto(
            long id,
            String url,
            String name,
            String defaultBranch,
            String status,
            String lastAnalyzedSha,
            OffsetDateTime createdAt,
            long fileCount,
            long commitCount,
            long authorCount,
            long couplingCount,
            long criticalBusFactorFiles
    ) {}

    public record HotspotItemDto(
            long fileId,
            String path,
            String language,
            String module,
            int currentLoc,
            double complexity,
            int churn,
            int commitCount,
            double hotspotScore,
            int authorCount,
            int busFactor,
            String topOwnerName,
            double topOwnerShare
    ) {}

    public record BusFactorGroupDto(
            String key,
            int fileCount,
            int authorCount,
            int busFactor,
            String topOwnerName,
            double topOwnerShare,
            int totalChurn
    ) {}

    public record CouplingPairDto(
            long fileAId,
            String fileAPath,
            String fileAModule,
            long fileBId,
            String fileBPath,
            String fileBModule,
            int coChanges,
            double support,
            double confidence,
            boolean hasImportLink
    ) {}

    public record CommitSummaryDto(
            long id,
            String sha,
            String authorName,
            String authorEmail,
            OffsetDateTime committedAt,
            String message,
            boolean isBugfix,
            int linesAdded,
            int linesDeleted,
            Double similarity
    ) {}

    public record AuthorShareDto(
            long authorId,
            String name,
            String email,
            int commitCount,
            int linesChanged,
            double share
    ) {}

    public record CoupledFileRefDto(
            long fileId,
            String path,
            String module,
            int coChanges,
            double support,
            double confidence,
            boolean hasImportLink
    ) {}

    public record FileDetailDto(
            HotspotItemDto metrics,
            List<AuthorShareDto> authors,
            List<CommitSummaryDto> recentCommits,
            List<CoupledFileRefDto> coupledFiles
    ) {}

    public record ReviewerRequest(@NotEmpty List<String> files) {}

    public record ReviewerRecommendationDto(
            long authorId,
            String name,
            String email,
            double score,
            double ownershipShare,
            int touchedFilesCount,
            int totalCommitsOnSelection,
            OffsetDateTime lastTouchedAt,
            List<String> matchingFiles
    ) {}

    public record AskRequest(@NotBlank String question) {}

    public record AskResponse(
            String question,
            String answer,
            List<CommitSummaryDto> citedCommits
    ) {}

    public record JobStatusDto(
            long id,
            long repoId,
            String type,
            String status,
            int progress,
            String error,
            OffsetDateTime startedAt,
            OffsetDateTime finishedAt
    ) {}

    public record RepoExportSummaryDto(
            long totalFiles,
            long totalCommits,
            long totalAuthors,
            int totalCouplingPairs,
            long criticalBusFactorFiles,
            double averageHotspotScore,
            double maxComplexity,
            long hiddenTemporalCouplingCount
    ) {}

    public record RepoExportReportDto(
            String schemaVersion,
            OffsetDateTime exportedAt,
            RepoSummaryDto repository,
            RepoExportSummaryDto summary,
            List<HotspotItemDto> hotspots,
            List<BusFactorGroupDto> busFactorByModule,
            List<CouplingPairDto> couplingPairs
    ) {}
}
