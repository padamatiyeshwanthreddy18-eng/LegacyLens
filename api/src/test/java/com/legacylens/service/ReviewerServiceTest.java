package com.legacylens.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.legacylens.dto.ApiDtos.ReviewerRecommendationDto;
import com.legacylens.repository.LegacyLensRepository.AuthorFileTouchRow;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;

class ReviewerServiceTest {
    @Test
    void ranksPrimaryRecentOwnerHighest() {
        OffsetDateTime now = OffsetDateTime.of(2026, 6, 1, 12, 0, 0, 0, ZoneOffset.UTC);
        List<AuthorFileTouchRow> rows = List.of(
                new AuthorFileTouchRow(1L, "Alice", "alice@example.com", "src/auth/jwt.ts", 12, now.minusDays(3)),
                new AuthorFileTouchRow(1L, "Alice", "alice@example.com", "src/auth/session.ts", 8, now.minusDays(5)),
                new AuthorFileTouchRow(2L, "Bob", "bob@example.com", "src/auth/jwt.ts", 4, now.minusDays(120))
        );

        List<ReviewerRecommendationDto> ranked = ReviewerService.rankReviewers(rows, 2, now);
        assertThat(ranked).hasSize(2);
        assertThat(ranked.get(0).name()).isEqualTo("Alice");
        assertThat(ranked.get(0).touchedFilesCount()).isEqualTo(2);
        assertThat(ranked.get(0).score()).isGreaterThan(ranked.get(1).score());
    }
}
