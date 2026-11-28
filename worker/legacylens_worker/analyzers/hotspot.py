from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Iterable


@dataclass(frozen=True)
class FileChangeRecord:
    file_id: int
    lines_added: int
    lines_deleted: int
    committed_at: datetime


@dataclass(frozen=True)
class HotspotResult:
    file_id: int
    raw_churn: int
    weighted_churn: float
    normalized_churn: float
    normalized_complexity: float
    hotspot_score: float


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_recency_decay(
    committed_at: datetime,
    reference_time: datetime,
    half_life_days: float = 90.0,
) -> float:
    """Compute exponential recency decay weight in (0, 1]."""
    if half_life_days <= 0:
        raise ValueError("half_life_days must be positive")
    delta_seconds = max(
        0.0,
        (_ensure_utc(reference_time) - _ensure_utc(committed_at)).total_seconds(),
    )
    delta_days = delta_seconds / 86400.0
    decay_lambda = math.log(2.0) / half_life_days
    return math.exp(-decay_lambda * delta_days)


def compute_hotspots(
    file_complexities: dict[int, float],
    changes: Iterable[FileChangeRecord],
    reference_time: datetime | None = None,
    half_life_days: float = 90.0,
) -> dict[int, HotspotResult]:
    """
    Compute hotspot_score = normalized_churn * normalized_complexity
    where churn is weighted by exponential recency decay.
    """
    ref = _ensure_utc(reference_time or datetime.now(timezone.utc))

    raw_churn: dict[int, int] = {fid: 0 for fid in file_complexities}
    weighted_churn: dict[int, float] = {fid: 0.0 for fid in file_complexities}

    for ch in changes:
        if ch.file_id not in file_complexities:
            continue
        delta = max(0, ch.lines_added) + max(0, ch.lines_deleted)
        weight = compute_recency_decay(ch.committed_at, ref, half_life_days)
        raw_churn[ch.file_id] += delta
        weighted_churn[ch.file_id] += delta * weight

    max_weighted_churn = max(weighted_churn.values(), default=0.0)
    max_complexity = max(
        (max(0.0, c) for c in file_complexities.values()),
        default=0.0,
    )

    results: dict[int, HotspotResult] = {}
    for fid, complexity in file_complexities.items():
        w_churn = weighted_churn.get(fid, 0.0)
        norm_churn = (w_churn / max_weighted_churn) if max_weighted_churn > 0 else 0.0
        norm_comp = (
            (max(0.0, complexity) / max_complexity) if max_complexity > 0 else 0.0
        )
        score = round(norm_churn * norm_comp, 6)
        results[fid] = HotspotResult(
            file_id=fid,
            raw_churn=raw_churn.get(fid, 0),
            weighted_churn=round(w_churn, 4),
            normalized_churn=round(norm_churn, 6),
            normalized_complexity=round(norm_comp, 6),
            hotspot_score=score,
        )

    return results
