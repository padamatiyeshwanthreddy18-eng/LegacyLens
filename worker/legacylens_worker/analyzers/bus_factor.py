from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Iterable


@dataclass(frozen=True)
class AuthorTouch:
    file_id: int
    module: str
    author_id: int
    weight: int = 1


@dataclass(frozen=True)
class OwnershipMetrics:
    author_count: int
    bus_factor: int
    top_owner_id: int | None
    top_owner_share: float


def compute_bus_factor_from_counts(
    author_counts: dict[int, int],
    threshold: float = 0.5,
) -> OwnershipMetrics:
    """
    Compute bus factor as the minimum number of top contributors whose
    cumulative contribution reaches >= threshold (default 50%).
    """
    filtered = {aid: cnt for aid, cnt in author_counts.items() if cnt > 0}
    if not filtered:
        return OwnershipMetrics(
            author_count=0,
            bus_factor=0,
            top_owner_id=None,
            top_owner_share=0.0,
        )

    total = sum(filtered.values())
    ranked = sorted(filtered.items(), key=lambda kv: (-kv[1], kv[0]))

    cumulative = 0
    bus_factor = 0
    for _, count in ranked:
        cumulative += count
        bus_factor += 1
        if (cumulative / total) >= threshold:
            break

    top_owner_id, top_count = ranked[0]
    return OwnershipMetrics(
        author_count=len(filtered),
        bus_factor=bus_factor,
        top_owner_id=top_owner_id,
        top_owner_share=round(top_count / total, 4),
    )


def compute_file_and_module_bus_factors(
    touches: Iterable[AuthorTouch],
    threshold: float = 0.5,
) -> tuple[dict[int, OwnershipMetrics], dict[str, OwnershipMetrics]]:
    """Compute ownership and bus-factor metrics per file and per module."""
    file_author_counts: dict[int, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    module_author_counts: dict[str, dict[int, int]] = defaultdict(
        lambda: defaultdict(int)
    )

    for touch in touches:
        w = max(1, touch.weight)
        file_author_counts[touch.file_id][touch.author_id] += w
        module_author_counts[touch.module][touch.author_id] += w

    file_metrics = {
        fid: compute_bus_factor_from_counts(counts, threshold=threshold)
        for fid, counts in file_author_counts.items()
    }
    module_metrics = {
        mod: compute_bus_factor_from_counts(counts, threshold=threshold)
        for mod, counts in module_author_counts.items()
    }
    return file_metrics, module_metrics
