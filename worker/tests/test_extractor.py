import unittest

from legacylens_worker.extractor import infer_language, infer_module, is_bugfix_message


class ExtractorHelperTests(unittest.TestCase):
    def test_bugfix_detection(self) -> None:
        self.assertTrue(is_bugfix_message("fix: handle expired JWT token"))
        self.assertTrue(is_bugfix_message("Hotfix for payment timeout regression"))
        self.assertFalse(is_bugfix_message("feat: add dark theme toggle"))

    def test_module_and_language_inference(self) -> None:
        self.assertEqual(infer_language("src/auth/token_service.py"), "Python")
        self.assertEqual(infer_language("api/Main.java"), "Java")
        self.assertEqual(infer_module("src/auth/jwt.ts"), "src/auth")
        self.assertEqual(infer_module("README.md"), "root")


if __name__ == "__main__":
    unittest.main()
