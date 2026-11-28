import unittest

from legacylens_worker.analyzers.coupling import CommitFiles, compute_coupling_pairs
from legacylens_worker.analyzers.import_detector import detect_import_links


class CouplingAnalyzerTests(unittest.TestCase):
    def test_ignores_commits_touching_more_than_30_files(self) -> None:
        mega_commit = CommitFiles(commit_id=1, file_ids=tuple(range(1, 35)))
        normal_1 = CommitFiles(commit_id=2, file_ids=(1, 2))
        normal_2 = CommitFiles(commit_id=3, file_ids=(1, 2))

        pairs = compute_coupling_pairs([mega_commit, normal_1, normal_2], max_files_per_commit=30)
        self.assertEqual(len(pairs), 1)
        self.assertEqual(pairs[0].file_a_id, 1)
        self.assertEqual(pairs[0].file_b_id, 2)
        self.assertEqual(pairs[0].co_changes, 2)
        self.assertAlmostEqual(pairs[0].support, 1.0, places=4)
        self.assertAlmostEqual(pairs[0].confidence, 1.0, places=4)

    def test_import_link_flag_and_confidence_calculation(self) -> None:
        commits = [
            CommitFiles(commit_id=1, file_ids=(1, 2)),
            CommitFiles(commit_id=2, file_ids=(1, 2, 3)),
            CommitFiles(commit_id=3, file_ids=(1, 3)),
            CommitFiles(commit_id=4, file_ids=(2, 4)),
        ]
        pairs = compute_coupling_pairs(
            commits,
            min_co_changes=2,
            import_links={(2, 1)},
        )
        pair_1_2 = next(p for p in pairs if p.file_a_id == 1 and p.file_b_id == 2)
        self.assertTrue(pair_1_2.has_import_link)
        self.assertEqual(pair_1_2.co_changes, 2)
        self.assertAlmostEqual(pair_1_2.support, 0.5, places=4)
        # file 1 count = 3, file 2 count = 3 -> min = 3 -> 2/3
        self.assertAlmostEqual(pair_1_2.confidence, 2 / 3, places=4)

    def test_static_import_detector_finds_relative_ts_and_python_imports(self) -> None:
        contents = {
            "src/auth/login.ts": "import { verifyToken } from './jwt';",
            "src/auth/jwt.ts": "export function verifyToken() { return true; }",
            "worker/app.py": "from worker.utils import helper",
            "worker/utils.py": "def helper(): pass",
        }
        path_to_id = {p: idx + 1 for idx, p in enumerate(sorted(contents.keys()))}
        links = detect_import_links(contents, path_to_id)
        self.assertIn((path_to_id["src/auth/jwt.ts"], path_to_id["src/auth/login.ts"]), links)
        self.assertIn((path_to_id["worker/app.py"], path_to_id["worker/utils.py"]), links)


if __name__ == "__main__":
    unittest.main()
