from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from itertools import combinations
from typing import Iterable


@dataclass(frozen=True)
class CommitFiles:
    commit_id: int
    file_ids: tuple[int, ...]


@dataclass(frozen=True)
class CouplingPairResult:
    file_a_id: int
    file_b_id: int
    co_changes: int
    support: float
    confidence: float
    has_import_link: bool = False


def compute_coupling_pairs(
    commits: Iterable[CommitFiles],
    max_files_per_commit: int = 30,
    min_co_changes: int = 2,
    import_links: set[tuple[int, int]] | None = None,
) -> list[CouplingPairResult]:
    """
    Compute co-change coupling pairs with support and confidence.
    Ignores commits touching more than max_files_per_commit files (default 30).
    """
    links = import_links or set()
    normalized_links: set[tuple[int, int]] = {
        (min(a, b), max(a, b)) for (a, b) in links if a != b
    }

    valid_commits: list[list[int]] = []
    file_commit_counts: dict[int, int] = defaultdict(int)

    for commit in commits:
        unique_files = sorted(set(commit.file_ids))
        if len(unique_files) == 0 or len(unique_files) > max_files_per_commit:
            continue
        valid_commits.append(unique_files)
        for fid in unique_files:
            file_commit_counts[fid] += 1

    total_valid_commits = len(valid_commits)
    if total_valid_commits == 0:
        return []

    pair_counts: dict[tuple[int, int], int] = defaultdict(int)
    for unique_files in valid_commits:
        if len(unique_files) < 2:
            continue
        for a, b in combinations(unique_files, 2):
            pair_counts[(a, b)] += 1

    results: list[CouplingPairResult] = []
    for (a, b), co_changes in pair_counts.items():
        if co_changes < min_co_changes:
            continue
        denom = min(file_commit_counts[a], file_commit_counts[b])
        confidence = (co_changes / denom) if denom > 0 else 0.0
        support = co_changes / total_valid_commits
        results.append(
            CouplingPairResult(
                file_a_id=a,
                file_b_id=b,
                co_changes=co_changes,
                support=round(support, 6),
                confidence=round(min(1.0, confidence), 6),
                has_import_link=(a, b) in normalized_links,
            )
        )

    results.sort(key=lambda r: (-r.confidence, -r.co_changes, r.file_a_id, r.file_b_id))
    return results
