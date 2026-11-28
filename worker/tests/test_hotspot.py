import unittest
from datetime import datetime, timedelta, timezone

from legacylens_worker.analyzers.hotspot import (
    FileChangeRecord,
    compute_hotspots,
    compute_recency_decay,
)


class HotspotAnalyzerTests(unittest.TestCase):
    def test_recency_decay_half_life(self) -> None:
        ref = datetime(2026, 6, 1, tzinfo=timezone.utc)
        self.assertAlmostEqual(compute_recency_decay(ref, ref, half_life_days=90.0), 1.0, places=6)
        ninety_days_ago = ref - timedelta(days=90)
        self.assertAlmostEqual(
            compute_recency_decay(ninety_days_ago, ref, half_life_days=90.0),
            0.5,
            places=5,
        )

    def test_hotspot_combines_recency_churn_and_complexity(self) -> None:
        ref = datetime(2026, 6, 1, tzinfo=timezone.utc)
        complexities = {1: 40.0, 2: 40.0, 3: 10.0}
        changes = [
            # File 1: recent heavy churn
            FileChangeRecord(file_id=1, lines_added=100, lines_deleted=50, committed_at=ref - timedelta(days=2)),
            # File 2: same raw churn, but 180 days old (decayed to 0.25x)
            FileChangeRecord(file_id=2, lines_added=100, lines_deleted=50, committed_at=ref - timedelta(days=180)),
            # File 3: recent churn but low complexity
            FileChangeRecord(file_id=3, lines_added=100, lines_deleted=50, committed_at=ref - timedelta(days=2)),
        ]
        results = compute_hotspots(complexities, changes, reference_time=ref, half_life_days=90.0)

        self.assertEqual(results[1].raw_churn, 150)
        self.assertGreater(results[1].hotspot_score, results[2].hotspot_score)
        self.assertGreater(results[1].hotspot_score, results[3].hotspot_score)
        self.assertAlmostEqual(results[1].hotspot_score, 1.0, places=4)
        self.assertAlmostEqual(results[2].hotspot_score, 0.25, places=2)

    def test_zero_churn_or_zero_complexity_produces_zero_hotspot(self) -> None:
        ref = datetime(2026, 6, 1, tzinfo=timezone.utc)
        results = compute_hotspots({1: 0.0, 2: 20.0}, [], reference_time=ref)
        self.assertEqual(results[1].hotspot_score, 0.0)
        self.assertEqual(results[2].hotspot_score, 0.0)


if __name__ == "__main__":
    unittest.main()
