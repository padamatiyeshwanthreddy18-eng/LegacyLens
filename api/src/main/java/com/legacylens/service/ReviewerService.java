package com.legacylens.service;

import com.legacylens.dto.ApiDtos.ReviewerRecommendationDto;
import com.legacylens.repository.LegacyLensRepository;
import com.legacylens.repository.LegacyLensRepository.AuthorFileTouchRow;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.stereotype.Service;

@Service
public class ReviewerService {
    private final LegacyLensRepository repository;

    public ReviewerService(LegacyLensRepository repository) {
        this.repository = repository;
    }

    public List<ReviewerRecommendationDto> recommendReviewers(long repoId, List<String> files) {
        List<AuthorFileTouchRow> rows = repository.findAuthorTouchesForFiles(repoId, files);
        return rankReviewers(rows, files.size(), OffsetDateTime.now(ZoneOffset.UTC));
    }

    public static List<ReviewerRecommendationDto> rankReviewers(
            List<AuthorFileTouchRow> rows,
            int requestedFileCount,
            OffsetDateTime referenceTime
    ) {
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }

        int totalCommits = rows.stream().mapToInt(AuthorFileTouchRow::commitCount).sum();
        Map<Long, List<AuthorFileTouchRow>> byAuthor = new LinkedHashMap<>();
        for (AuthorFileTouchRow row : rows) {
            byAuthor.computeIfAbsent(row.authorId(), k -> new ArrayList<>()).add(row);
        }

        List<ReviewerRecommendationDto> recommendations = new ArrayList<>();
        for (var entry : byAuthor.entrySet()) {
            List<AuthorFileTouchRow> touches = entry.getValue();
            AuthorFileTouchRow sample = touches.get(0);

            int authorCommits = touches.stream().mapToInt(AuthorFileTouchRow::commitCount).sum();
            double ownershipShare = totalCommits > 0 ? (double) authorCommits / totalCommits : 0.0;

            Set<String> matchedFiles = new LinkedHashSet<>();
            OffsetDateTime latest = null;
            double recencyWeightedSum = 0.0;

            for (AuthorFileTouchRow t : touches) {
                matchedFiles.add(t.filePath());
                if (t.lastTouchedAt() != null && (latest == null || t.lastTouchedAt().isAfter(latest))) {
                    latest = t.lastTouchedAt();
                }
                long daysAgo = t.lastTouchedAt() == null
                        ? 180L
                        : Math.max(0L, Duration.between(t.lastTouchedAt(), referenceTime).toDays());
                double decay = Math.exp(-Math.log(2.0) / 90.0 * daysAgo);
                recencyWeightedSum += t.commitCount() * decay;
            }

            double coverage = requestedFileCount > 0
                    ? (double) matchedFiles.size() / requestedFileCount
                    : 0.0;
            double recencyScore = Math.min(1.0, recencyWeightedSum / Math.max(1.0, totalCommits));
            double score = Math.round((0.5 * ownershipShare + 0.3 * coverage + 0.2 * recencyScore) * 10000.0) / 10000.0;

            recommendations.add(new ReviewerRecommendationDto(
                    sample.authorId(),
                    sample.name(),
                    sample.email(),
                    score,
                    Math.round(ownershipShare * 10000.0) / 10000.0,
                    matchedFiles.size(),
                    authorCommits,
                    latest,
                    new ArrayList<>(matchedFiles)
            ));
        }

        recommendations.sort(Comparator.comparingDouble(ReviewerRecommendationDto::score).reversed()
                .thenComparingInt(ReviewerRecommendationDto::totalCommitsOnSelection).reversed());
        return recommendations;
    }
}
