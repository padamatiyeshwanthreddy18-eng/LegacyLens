package com.legacylens.controller;

import com.legacylens.dto.ApiDtos.JobStatusDto;
import com.legacylens.repository.LegacyLensRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/jobs")
public class JobController {
    private final LegacyLensRepository repository;

    public JobController(LegacyLensRepository repository) {
        this.repository = repository;
    }

    @GetMapping("/{id}")
    public JobStatusDto getJob(@PathVariable long id) {
        return repository.findJob(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
    }
}
