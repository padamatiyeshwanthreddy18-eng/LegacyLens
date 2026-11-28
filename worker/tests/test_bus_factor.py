import unittest

from legacylens_worker.analyzers.bus_factor import (
    AuthorTouch,
    compute_bus_factor_from_counts,
    compute_file_and_module_bus_factors,
)


class BusFactorAnalyzerTests(unittest.TestCase):
    def test_single_dominant_owner_has_bus_factor_one(self) -> None:
        metrics = compute_bus_factor_from_counts({10: 8, 11: 2})
        self.assertEqual(metrics.author_count, 2)
        self.assertEqual(metrics.bus_factor, 1)
        self.assertEqual(metrics.top_owner_id, 10)
        self.assertAlmostEqual(metrics.top_owner_share, 0.8, places=4)

    def test_balanced_ownership_increases_bus_factor(self) -> None:
        metrics = compute_bus_factor_from_counts({1: 3, 2: 3, 3: 3, 4: 1})
        self.assertEqual(metrics.author_count, 4)
        self.assertEqual(metrics.bus_factor, 2)  # 3+3 = 6 >= 50% of 10

    def test_module_aggregation_from_file_touches(self) -> None:
        touches = [
            AuthorTouch(file_id=1, module="src/auth", author_id=1, weight=4),
            AuthorTouch(file_id=2, module="src/auth", author_id=2, weight=4),
            AuthorTouch(file_id=3, module="src/auth", author_id=3, weight=2),
            AuthorTouch(file_id=4, module="src/billing", author_id=1, weight=9),
            AuthorTouch(file_id=4, module="src/billing", author_id=2, weight=1),
        ]
        file_bf, module_bf = compute_file_and_module_bus_factors(touches)
        self.assertEqual(module_bf["src/auth"].bus_factor, 2)
        self.assertEqual(module_bf["src/billing"].bus_factor, 1)
        self.assertEqual(file_bf[4].top_owner_id, 1)


if __name__ == "__main__":
    unittest.main()
