package com.legacylens.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.legacylens.dto.ApiDtos.CreateRepoResponse;
import com.legacylens.repository.LegacyLensRepository;
import java.net.URI;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

@Service
public class RepoIngestionService {
    private final LegacyLensRepository repository;
    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final String queueKey;

    public RepoIngestionService(
            LegacyLensRepository repository,
            StringRedisTemplate redisTemplate,
            ObjectMapper objectMapper,
            @Value("${legacylens.redis-queue-key:legacylens:jobs}") String queueKey
    ) {
        this.repository = repository;
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.queueKey = queueKey;
    }

    public CreateRepoResponse submitRepository(String rawUrl) {
        String normalizedUrl = normalizeRepoUrl(rawUrl);
        String name = extractRepoName(normalizedUrl);

        long repoId = repository.upsertRepository(normalizedUrl, name);
        long jobId = repository.createJob(repoId, "FULL_ANALYSIS");

        try {
            String payload = objectMapper.writeValueAsString(Map.of(
                    "jobId", jobId,
                    "repoId", repoId,
                    "url", normalizedUrl
            ));
            redisTemplate.opsForList().rightPush(queueKey, payload);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to enqueue analysis job in Redis", ex);
        }

        return new CreateRepoResponse(repoId, jobId, name, "QUEUED", normalizedUrl);
    }

    public static String normalizeRepoUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            throw new IllegalArgumentException("Repository URL must not be empty");
        }
        String trimmed = rawUrl.trim();
        if (!(trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("git@"))) {
            throw new IllegalArgumentException("Repository URL must start with https://, http://, or git@");
        }
        return trimmed;
    }

    public static String extractRepoName(String url) {
        try {
            String path = url.startsWith("git@")
                    ? url.substring(url.indexOf(':') + 1)
                    : URI.create(url).getPath();
            String cleaned = path.replaceAll("/+$", "").replaceAll("\\.git$", "");
            int idx = cleaned.lastIndexOf('/');
            return idx >= 0 && idx + 1 < cleaned.length() ? cleaned.substring(idx + 1) : cleaned;
        } catch (Exception ignored) {
            return "repository";
        }
    }
}
