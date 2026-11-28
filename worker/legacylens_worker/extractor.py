from __future__ import annotations

import os
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Optional

_BUGFIX_RE = re.compile(
    r"\b(fix|fixed|fixes|bug|hotfix|patch|defect|regression|crash|issue|resolve[sd]?)\b",
    re.IGNORECASE,
)

_EXT_TO_LANG = {
    ".py": "Python",
    ".java": "Java",
    ".kt": "Kotlin",
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".go": "Go",
    ".rs": "Rust",
    ".cpp": "C++",
    ".cc": "C++",
    ".c": "C",
    ".cs": "C#",
    ".rb": "Ruby",
    ".php": "PHP",
    ".sql": "SQL",
}


def is_bugfix_message(message: str) -> bool:
    return bool(_BUGFIX_RE.search(message or ""))


def infer_language(path: str) -> str:
    _, ext = os.path.splitext(path.lower())
    return _EXT_TO_LANG.get(ext, "Other")


def infer_module(path: str) -> str:
    parts = [p for p in path.replace("\\", "/").split("/") if p]
    if len(parts) <= 1:
        return "root"
    if parts[0] in {"src", "app", "packages", "services", "modules"} and len(parts) >= 3:
        return f"{parts[0]}/{parts[1]}"
    return parts[0]


@dataclass(frozen=True)
class ExtractedChange:
    path: str
    change_type: str
    lines_added: int
    lines_deleted: int


@dataclass(frozen=True)
class ExtractedCommit:
    sha: str
    author_name: str
    author_email: str
    committed_at: datetime
    message: str
    is_bugfix: bool
    changes: list[ExtractedChange]


@dataclass(frozen=True)
class FileStaticMetrics:
    path: str
    language: str
    module: str
    current_loc: int
    complexity: float
    content: str


def extract_git_history(repo_path: str) -> list[ExtractedCommit]:
    """Traverse Git commits and per-file modifications using PyDriller."""
    from pydriller import Repository

    commits: list[ExtractedCommit] = []
    for commit in Repository(repo_path).traverse_commits():
        changes: list[ExtractedChange] = []
        for mod in commit.modified_files:
            rel_path = (mod.new_path or mod.old_path or "").replace("\\", "/")
            if not rel_path:
                continue
            changes.append(
                ExtractedChange(
                    path=rel_path,
                    change_type=mod.change_type.name if mod.change_type else "MODIFY",
                    lines_added=mod.added_lines or 0,
                    lines_deleted=mod.deleted_lines or 0,
                )
            )
        commits.append(
            ExtractedCommit(
                sha=commit.hash,
                author_name=commit.author.name or "Unknown",
                author_email=(commit.author.email or "unknown@example.com").lower(),
                committed_at=commit.committer_date,
                message=(commit.msg or "").strip(),
                is_bugfix=is_bugfix_message(commit.msg or ""),
                changes=changes,
            )
        )
    return commits


def analyze_workspace_complexity(repo_path: str) -> dict[str, FileStaticMetrics]:
    """Compute LOC and average/total cyclomatic complexity for current HEAD files with lizard."""
    import lizard

    metrics: dict[str, FileStaticMetrics] = {}
    for root, dirs, files in os.walk(repo_path):
        dirs[:] = [
            d
            for d in dirs
            if d not in {".git", "node_modules", "target", "build", "dist", ".venv", "__pycache__"}
        ]
        for fname in files:
            full_path = os.path.join(root, fname)
            rel_path = os.path.relpath(full_path, repo_path).replace("\\", "/")
            lang = infer_language(rel_path)
            if lang == "Other":
                continue
            try:
                with open(full_path, "r", encoding="utf-8", errors="ignore") as fh:
                    content = fh.read()
                analysis = lizard.analyze_file.analyze_source_code(rel_path, content)
                nloc = int(getattr(analysis, "nloc", 0) or len(content.splitlines()))
                ccn = float(getattr(analysis, "CCN", 0.0) or 0.0)
                if ccn == 0.0 and analysis.function_list:
                    ccn = float(sum(fn.cyclomatic_complexity for fn in analysis.function_list))
                metrics[rel_path] = FileStaticMetrics(
                    path=rel_path,
                    language=lang,
                    module=infer_module(rel_path),
                    current_loc=max(1, nloc),
                    complexity=round(max(1.0, ccn), 2),
                    content=content,
                )
            except OSError:
                continue
    return metrics
