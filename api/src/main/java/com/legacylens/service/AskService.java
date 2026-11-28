package com.legacylens.service;

import com.legacylens.dto.ApiDtos.AskResponse;
import com.legacylens.dto.ApiDtos.CommitSummaryDto;
import com.legacylens.repository.LegacyLensRepository;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

@Service
public class AskService {
    private final LegacyLensRepository repository;
    private final RestClient restClient;
    private final String embeddingUrl;

    public AskService(
            LegacyLensRepository repository,
            @Value("${legacylens.embedding-url:http://localhost:8001/embed}") String embeddingUrl
    ) {
        this.repository = repository;
        this.restClient = RestClient.create();
        this.embeddingUrl = embeddingUrl;
    }

    public AskResponse ask(long repoId, String question) {
        List<CommitSummaryDto> cited;
        try {
            String vectorLiteral = embedQuestion(question);
            cited = repository.searchCommitsByVector(repoId, vectorLiteral, 8);
            if (cited.isEmpty()) {
                cited = repository.searchCommitsLexical(repoId, question, 8);
            }
        } catch (Exception ignored) {
            cited = repository.searchCommitsLexical(repoId, question, 8);
        }

        String answer = synthesizeExtractiveAnswer(question, cited);
        return new AskResponse(question, answer, cited);
    }

    private String embedQuestion(String question) {
        Map<String, List<List<Double>>> response = restClient.post()
                .uri(embeddingUrl)
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("texts", List.of(question)))
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});

        if (response == null || !response.containsKey("embeddings") || response.get("embeddings").isEmpty()) {
            throw new IllegalStateException("Empty embedding response");
        }
        List<Double> vec = response.get("embeddings").get(0);
        return "[" + vec.stream().map(String::valueOf).collect(Collectors.joining(",")) + "]";
    }

    private static String synthesizeExtractiveAnswer(String question, List<CommitSummaryDto> commits) {
        if (commits.isEmpty()) {
            return "No matching commits were found in this repository for: \"" + question + "\".";
        }
        long bugfixes = commits.stream().filter(CommitSummaryDto::isBugfix).count();
        String topContributors = commits.stream()
                .map(CommitSummaryDto::authorName)
                .distinct()
                .limit(3)
                .collect(Collectors.joining(", "));
        CommitSummaryDto top = commits.get(0);
        return String.format(
                "Found %d relevant commits (%d bugfixes) primarily authored by %s. "
                        + "The closest match is commit %s (\"%s\"), which changed +%d/-%d lines.",
                commits.size(),
                bugfixes,
                topContributors,
                top.sha().substring(0, Math.min(7, top.sha().length())),
                top.message(),
                top.linesAdded(),
                top.linesDeleted()
        );
    }
}
