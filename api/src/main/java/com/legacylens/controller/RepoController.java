package com.legacylens.controller;

import com.legacylens.dto.ApiDtos.*;
import com.legacylens.repository.LegacyLensRepository;
import com.legacylens.service.AskService;
import com.legacylens.service.RepoIngestionService;
import com.legacylens.service.ReviewerService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/repos")
public class RepoController {
    private final LegacyLensRepository repository;
    private final RepoIngestionService ingestionService;
    private final ReviewerService reviewerService;
    private final AskService askService;

    public RepoController(
            LegacyLensRepository repository,
            RepoIngestionService ingestionService,
            ReviewerService reviewerService,
            AskService askService
    ) {
        this.repository = repository;
        this.ingestionService = ingestionService;
        this.reviewerService = reviewerService;
        this.askService = askService;
    }

    @GetMapping
    public List<RepoSummaryDto> listRepos() {
        return repository.listRepos();
    }

    @PostMapping
    public ResponseEntity<?> createRepo(@Valid @RequestBody CreateRepoRequest request) {
        try {
            CreateRepoResponse response = ingestionService.submitRepository(request.url());
            return ResponseEntity.status(HttpStatus.ACCEPTED).body(response);
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @GetMapping("/{id}")
    public RepoSummaryDto getRepo(@PathVariable long id) {
        return repository.findRepoSummary(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Repository not found"));
    }

    @GetMapping("/{id}/hotspots")
    public List<HotspotItemDto> getHotspots(
            @PathVariable long id,
            @RequestParam(defaultValue = "50") int limit
    ) {
        ensureRepoExists(id);
        int bounded = Math.max(1, Math.min(limit, 500));
        return repository.findHotspots(id, bounded);
    }

    @GetMapping("/{id}/bus-factor")
    public List<?> getBusFactor(
            @PathVariable long id,
            @RequestParam(defaultValue = "module") String by
    ) {
        ensureRepoExists(id);
        if ("file".equalsIgnoreCase(by)) {
            return repository.findHotspots(id, 200);
        }
        return repository.findBusFactorByModule(id);
    }

    @GetMapping("/{id}/coupling")
    public List<CouplingPairDto> getCoupling(
            @PathVariable long id,
            @RequestParam(defaultValue = "0.6") double minConfidence
    ) {
        ensureRepoExists(id);
        double bounded = Math.max(0.0, Math.min(1.0, minConfidence));
        return repository.findCouplingPairs(id, bounded);
    }

    @GetMapping("/{id}/files/{fileId}")
    public FileDetailDto getFileDetail(
            @PathVariable long id,
            @PathVariable long fileId
    ) {
        return repository.findFileDetail(id, fileId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found"));
    }

    @PostMapping("/{id}/reviewers")
    public List<ReviewerRecommendationDto> recommendReviewers(
            @PathVariable long id,
            @Valid @RequestBody ReviewerRequest request
    ) {
        ensureRepoExists(id);
        return reviewerService.recommendReviewers(id, request.files());
    }

    @PostMapping("/{id}/ask")
    public AskResponse askHistory(
            @PathVariable long id,
            @Valid @RequestBody AskRequest request
    ) {
        ensureRepoExists(id);
        return askService.ask(id, request.question());
    }

    @GetMapping("/{id}/export")
    public ResponseEntity<RepoExportReportDto> exportRepoReport(@PathVariable long id) {
        RepoSummaryDto repo = repository.findRepoSummary(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Repository not found"));
        List<HotspotItemDto> hotspots = repository.findHotspots(id, 500);
        List<BusFactorGroupDto> busFactor = repository.findBusFactorByModule(id);
        List<CouplingPairDto> couplingPairs = repository.findCouplingPairs(id, 0.0);

        double avgHotspot = hotspots.isEmpty()
                ? 0.0
                : Math.round(hotspots.stream().mapToDouble(HotspotItemDto::hotspotScore).average().orElse(0.0) * 10000.0) / 10000.0;
        double maxComplexity = hotspots.stream().mapToDouble(HotspotItemDto::complexity).max().orElse(0.0);
        long hiddenTemporal = couplingPairs.stream().filter(p -> !p.hasImportLink()).count();

        var now = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC);
        var report = new RepoExportReportDto(
                "1.0",
                now,
                repo,
                new RepoExportSummaryDto(
                        repo.fileCount(),
                        repo.commitCount(),
                        repo.authorCount(),
                        couplingPairs.size(),
                        repo.criticalBusFactorFiles(),
                        avgHotspot,
                        maxComplexity,
                        hiddenTemporal
                ),
                hotspots,
                busFactor,
                couplingPairs
        );

        String safeName = repo.name().toLowerCase().replaceAll("[^a-z0-9._-]+", "-").replaceAll("^-+|-+$", "");
        String filename = (safeName.isBlank() ? "repository" : safeName) + "-analysis-" + now.toLocalDate() + ".json";

        return ResponseEntity.ok()
                .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .body(report);
    }

    private void ensureRepoExists(long id) {
        if (repository.findRepoSummary(id).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Repository not found");
        }
    }
}
