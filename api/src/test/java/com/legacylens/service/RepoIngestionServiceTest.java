package com.legacylens.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class RepoIngestionServiceTest {
    @Test
    void extractsRepositoryNameFromHttpsAndSshUrls() {
        assertThat(RepoIngestionService.extractRepoName("https://github.com/spring-projects/spring-boot.git"))
                .isEqualTo("spring-boot");
        assertThat(RepoIngestionService.extractRepoName("git@github.com:org/legacy-core.git"))
                .isEqualTo("legacy-core");
    }

    @Test
    void rejectsEmptyOrInvalidUrls() {
        assertThatThrownBy(() -> RepoIngestionService.normalizeRepoUrl("   "))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> RepoIngestionService.normalizeRepoUrl("ftp://invalid.example.com/repo"))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
